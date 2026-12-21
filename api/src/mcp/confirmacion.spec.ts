import { CLIENT_CAPABILITIES_META_KEY, CLIENT_INFO_META_KEY } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import {
  canonico,
  CLAVE_CONFIRMACION,
  Confirmaciones,
  esCodex,
  modoDeConfirmacion,
  puedePreguntar,
  VIGENCIA_CONFIRMACION_MS,
} from './confirmacion.js';

const CLAVE = 'ab'.repeat(32);
const USUARIO = 'usuario-1';

function ctx(opciones: { elicitation?: unknown; respuestas?: Record<string, unknown>; estado?: string } = {}) {
  return {
    mcpReq: {
      envelope:
        opciones.elicitation === undefined ? undefined : { [CLIENT_CAPABILITIES_META_KEY]: { elicitation: opciones.elicitation } },
      inputResponses: opciones.respuestas,
      requestState: (() => opciones.estado) as never,
    },
  } as never;
}

const aceptar = (confirmar: unknown = true) => ({ [CLAVE_CONFIRMACION]: { action: 'accept', content: { confirmar } } });

describe('canonico', () => {
  it('firma igual aunque las claves lleguen en otro orden, y sin los undefined', () => {
    expect(canonico({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: undefined } })).toBe(canonico({ a: { d: [1, { x: 1, y: 2 }] }, b: 1 }));
    expect(canonico({ a: 1 })).not.toBe(canonico({ a: '1' }));
  });
});

describe('puedePreguntar', () => {
  it('sólo si la app declaró elicitation de formulario en el pedido', () => {
    expect(puedePreguntar(ctx())).toBe(false);
    expect(puedePreguntar(ctx({ elicitation: {} }))).toBe(true);
    expect(puedePreguntar(ctx({ elicitation: { form: {} } }))).toBe(true);
    expect(puedePreguntar(ctx({ elicitation: { url: {} } }))).toBe(false);
    expect(puedePreguntar(ctx({ elicitation: 'si' }))).toBe(false);
  });
});

describe('Confirmaciones', () => {
  it('la firma vale para la misma cuenta, herramienta y argumentos, y vence', () => {
    let ahora = 1_000_000;
    const confirmaciones = new Confirmaciones(CLAVE, () => ahora);
    const estado = confirmaciones.firmar(USUARIO, 'crear_producto', { codigo: 'A', precio: 10 });
    expect(confirmaciones.valida(estado, USUARIO, 'crear_producto', { precio: 10, codigo: 'A' })).toBe(true);
    expect(confirmaciones.valida(estado, USUARIO, 'crear_producto', { codigo: 'A', precio: 1 })).toBe(false);
    expect(confirmaciones.valida(estado, 'otro', 'crear_producto', { codigo: 'A', precio: 10 })).toBe(false);
    expect(confirmaciones.valida(estado, USUARIO, 'eliminar_producto', { codigo: 'A', precio: 10 })).toBe(false);
    expect(confirmaciones.valida(`${estado.slice(0, -1)}x`, USUARIO, 'crear_producto', { codigo: 'A', precio: 10 })).toBe(false);
    expect(new Confirmaciones('cd'.repeat(32), () => ahora).valida(estado, USUARIO, 'crear_producto', { codigo: 'A', precio: 10 })).toBe(
      false,
    );
    ahora += VIGENCIA_CONFIRMACION_MS + 1;
    expect(confirmaciones.valida(estado, USUARIO, 'crear_producto', { codigo: 'A', precio: 10 })).toBe(false);
  });

  it('sin respuesta pregunta si la app puede, y si no, no deja hacer nada', () => {
    const confirmaciones = new Confirmaciones(CLAVE);
    expect(confirmaciones.revisar(ctx(), USUARIO, 'crear_producto', {})).toBe('sin_soporte');
    expect(confirmaciones.revisar(ctx({ elicitation: {} }), USUARIO, 'crear_producto', {})).toBe('preguntar');
  });

  it('una confirmación aceptada con su firma pasa una sola vez', () => {
    const confirmaciones = new Confirmaciones(CLAVE);
    const args = { id: 'p1' };
    const estado = confirmaciones.firmar(USUARIO, 'eliminar_producto', args);
    const reintento = ctx({ elicitation: {}, respuestas: aceptar(), estado });
    expect(confirmaciones.revisar(reintento, USUARIO, 'eliminar_producto', args)).toBe('confirmada');
    expect(confirmaciones.revisar(reintento, USUARIO, 'eliminar_producto', args)).toBe('preguntar');
  });

  it('decir que no, o no marcar la casilla, no hace nada', () => {
    const confirmaciones = new Confirmaciones(CLAVE);
    const estado = confirmaciones.firmar(USUARIO, 'eliminar_producto', {});
    const rechazos = [
      { [CLAVE_CONFIRMACION]: { action: 'decline' } },
      { [CLAVE_CONFIRMACION]: { action: 'cancel' } },
      aceptar(false),
      aceptar('true'),
    ];
    for (const respuestas of rechazos) {
      expect(confirmaciones.revisar(ctx({ elicitation: {}, respuestas, estado }), USUARIO, 'eliminar_producto', {})).toBe('rechazada');
    }
  });

  it('una aceptación sin firma, con otra firma o de otros argumentos vuelve a preguntar', () => {
    const confirmaciones = new Confirmaciones(CLAVE);
    const estado = confirmaciones.firmar(USUARIO, 'editar_producto', { id: 'p1', precio: 10 });
    for (const [estadoRecibido, args] of [
      [undefined, { id: 'p1', precio: 10 }],
      ['123.abc', { id: 'p1', precio: 10 }],
      [estado, { id: 'p1', precio: 1 }],
    ] as const) {
      const reintento = ctx({ elicitation: {}, respuestas: aceptar(), estado: estadoRecibido });
      expect(confirmaciones.revisar(reintento, USUARIO, 'editar_producto', args)).toBe('preguntar');
    }
    // Y sin poder preguntar, ni siquiera eso.
    expect(confirmaciones.revisar(ctx({ respuestas: aceptar() }), USUARIO, 'editar_producto', {})).toBe('sin_soporte');
  });

  it('el pedido lleva el mensaje para el usuario y la firma de los argumentos', () => {
    const confirmaciones = new Confirmaciones(CLAVE);
    const pedido = confirmaciones.pedido(USUARIO, 'crear_producto', { codigo: 'A' }, '¿Crear el producto?') as unknown as {
      inputRequests: Record<string, { method: string; params: { message: string; requestedSchema: unknown } }>;
      requestState: string;
    };
    expect(pedido.inputRequests[CLAVE_CONFIRMACION].method).toBe('elicitation/create');
    expect(pedido.inputRequests[CLAVE_CONFIRMACION].params.message).toBe('Trato: ¿Crear el producto?');
    expect(confirmaciones.valida(pedido.requestState, USUARIO, 'crear_producto', { codigo: 'A' })).toBe(true);
  });
});

describe('esCodex y modoDeConfirmacion', () => {
  it('reconoce los nombres con que se presenta Codex, sin confundir otros', () => {
    for (const nombre of ['codex-mcp-client', 'Codex', 'codex-cli/0.179.0', 'OpenAI Codex']) {
      expect(esCodex({ clientInfo: nombre }), nombre).toBe(true);
    }
    for (const nombre of ['ChatGPT', 'Claude', 'claude-ai', 'openai-mcp', 'codexia', 'mycodex', null, undefined]) {
      expect(esCodex({ clientInfo: nombre, nombreOAuth: nombre, userAgent: nombre }), String(nombre)).toBe(false);
    }
  });

  it('nativo sólo si la app declara elicitation y no es Codex; si no, link', () => {
    const conInfo = (name: string, elicitation?: unknown) =>
      ({
        mcpReq: {
          envelope: {
            [CLIENT_INFO_META_KEY]: { name, version: '1' },
            ...(elicitation === undefined ? {} : { [CLIENT_CAPABILITIES_META_KEY]: { elicitation } }),
          },
        },
      }) as never;
    expect(modoDeConfirmacion(conInfo('claude-ai', {}), 'Claude')).toBe('nativo');
    expect(modoDeConfirmacion(conInfo('claude-ai'), 'Claude')).toBe('enlace');
    expect(modoDeConfirmacion(conInfo('codex-mcp-client', {}), 'Mi app')).toBe('enlace');
    expect(modoDeConfirmacion(conInfo('cualquiera', {}), 'Codex')).toBe('enlace');
    expect(modoDeConfirmacion(ctx(), null)).toBe('enlace');
  });
});
