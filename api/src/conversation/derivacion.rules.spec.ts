import { AIMessage, HumanMessage } from '@langchain/core/messages';
import { describe, expect, it } from 'vitest';
import type { Asistente } from '../agents/asistentes.rules.js';
import { leerPreguntas, normalizarPreguntas, respuestasFiltro } from '../comercio/preguntas-pedido.rules.js';
import {
  armarEquipo,
  asignacionVigente,
  bloqueEquipo,
  conFiltro,
  conTextoFijo,
  filtrosResueltos,
  pedidoDeDerivacion,
  respuestaExacta,
  respuestaSegunJev,
} from './derivacion.rules.js';

const opcion = (id: string, texto: string, asistente: Asistente, respuesta: unknown = null) => ({
  id,
  texto,
  imagenId: null,
  soloSi: [],
  reaccion: { respuesta, accion: { tipo: 'asistente', asistente } },
});

const PREGUNTA = {
  id: 'p1',
  texto: '¿En qué te ayudo?',
  tipo: 'opciones',
  momento: 'inicio',
  obligatoria: false,
  alcance: 'global',
  productos: [],
  imagenId: null,
  ayuda: null,
  dependeDe: null,
  opciones: [
    opcion('o1', 'Quiero comprar', 'ventas'),
    opcion('o2', 'Tengo un problema', 'soporte', { tipo: 'fija', texto: 'Uh, lo vemos.', imagenId: null }),
  ],
  otra: null,
  reaccion: null,
};

const FILTROS = respuestasFiltro(leerPreguntas([PREGUNTA]));
const LISTOS: Asistente[] = ['ventas', 'soporte'];
const AHORA = new Date('2026-12-24T12:00:00Z');
const hace = (horas: number) => new Date(AHORA.getTime() - horas * 60 * 60_000);
const SIN_TICKETS = { abiertos: 0, ultimoResueltoAt: null };

const armar = (cambio: Partial<Parameters<typeof armarEquipo>[0]> = {}) =>
  armarEquipo({ listos: LISTOS, vigente: null, porDefecto: 'ventas', elegida: null, filtros: FILTROS, guardado: null, ...cambio });

describe('preguntas filtro', () => {
  it('salen de las opciones que pasan la charla a un asistente', () => {
    expect(FILTROS.map(({ opcion: { id }, asistente }) => [id, asistente])).toEqual([
      ['o1', 'ventas'],
      ['o2', 'soporte'],
    ]);
  });

  it('una pregunta de algunos productos no puede elegir asistente', () => {
    expect(normalizarPreguntas([{ ...PREGUNTA, alcance: 'producto', productos: ['x'] }], new Set(['x']))).toHaveProperty('error');
  });
});

describe('asignacionVigente', () => {
  it('dura un día sin actividad', () => {
    expect(asignacionVigente({ asistente: 'soporte', asistenteAt: hace(23) }, LISTOS, SIN_TICKETS, AHORA)).toBe('soporte');
    expect(asignacionVigente({ asistente: 'soporte', asistenteAt: hace(25) }, LISTOS, SIN_TICKETS, AHORA)).toBeNull();
  });

  it('soporte sigue mientras haya un ticket abierto y suelta el chat al resolverlo', () => {
    const chat = { asistente: 'soporte', asistenteAt: hace(72) };
    expect(asignacionVigente(chat, LISTOS, { abiertos: 1, ultimoResueltoAt: null }, AHORA)).toBe('soporte');
    expect(
      asignacionVigente({ asistente: 'soporte', asistenteAt: hace(3) }, LISTOS, { abiertos: 0, ultimoResueltoAt: hace(1) }, AHORA),
    ).toBeNull();
  });

  it('uno apagado no sigue', () => {
    expect(asignacionVigente({ asistente: 'agenda', asistenteAt: hace(1) }, LISTOS, SIN_TICKETS, AHORA)).toBeNull();
  });
});

describe('a quién va', () => {
  it('la opción contestada tal cual, sólo si se la acababan de preguntar', () => {
    expect(respuestaExacta(FILTROS, 'tengo un problema!', '¡Hola! ¿En qué te ayudo?')?.asistente).toBe('soporte');
    expect(respuestaExacta(FILTROS, 'tengo un problema', '¿Algo más?')).toBeNull();
    expect(respuestaExacta(FILTROS, 'tengo un problema', null)).toBeNull();
  });

  it('Jev necesita estar seguro, y más para sacarle el chat a otro', () => {
    expect(respuestaSegunJev(FILTROS, { f0: 0.1, f1: 0.65, none: 0.25 }, null)?.asistente).toBe('soporte');
    expect(respuestaSegunJev(FILTROS, { f0: 0.1, f1: 0.65, none: 0.25 }, 'ventas')).toBeNull();
    expect(respuestaSegunJev(FILTROS, { f0: 0.1, f1: 0.8, none: 0.1 }, 'ventas')?.asistente).toBe('soporte');
    expect(respuestaSegunJev([], {}, null)).toBeNull();
  });

  it('lo que escribió el dueño le llega a Jev citado y los datos del cliente, tapados', () => {
    const pedido = pedidoDeDerivacion(FILTROS, [new HumanMessage('soy ana@mail.com, no me anda')], null);
    expect(pedido?.opciones.f1).toContain('"Tengo un problema"');
    expect(pedido?.estado).not.toContain('ana@mail.com');
    expect(pedidoDeDerivacion([], [new HumanMessage('hola')], null)).toBeNull();
  });
});

describe('armarEquipo', () => {
  it('sin nada claro atiende el de por defecto y puede preguntar', () => {
    const equipo = armar({ porDefecto: 'soporte' });
    expect(equipo).toMatchObject({ actual: 'soporte', filtro: null, reaccion: null });
    expect(bloqueEquipo(equipo)).toContain('"¿En qué te ayudo?"');
  });

  it('una elección nueva trae la respuesta fija del dueño una sola vez', () => {
    const elegida = FILTROS[1];
    const nueva = armar({ elegida });
    expect(nueva.reaccion?.textoFijo).toBe('Uh, lo vemos.');
    expect(conTextoFijo(new AIMessage('¿Qué pasó?'), nueva).content).toBe('Uh, lo vemos.\n\n¿Qué pasó?');
    expect(conTextoFijo(new AIMessage('Uh, lo vemos. ¿Qué pasó?'), nueva).content).toBe('Uh, lo vemos. ¿Qué pasó?');
    const conTool = new AIMessage({ content: '', tool_calls: [{ id: '1', name: 'x', args: {} }] });
    expect(conTextoFijo(conTool, nueva)).toBe(conTool);

    // Venía por defecto: es la primera vez que contesta. Si ya había contestado, no se repite.
    expect(armar({ elegida, vigente: 'soporte' }).reaccion).not.toBeNull();
    expect(armar({ elegida, vigente: 'soporte', guardado: { preguntaId: 'p1', opcionId: 'o2' } }).reaccion).toBeNull();
  });

  it('recuerda la respuesta que lo eligió y no la vuelve a exigir en el pedido', () => {
    const equipo = armar({ vigente: 'ventas', guardado: { preguntaId: 'p1', opcionId: 'o1' } });
    expect([...filtrosResueltos(equipo)]).toEqual(['p1']);
    expect(conFiltro([], equipo)).toEqual([{ preguntaId: 'p1', respuesta: 'Quiero comprar' }]);
    expect(conFiltro([], undefined)).toEqual([]);
  });

  it('con un solo asistente no agrega nada al prompt', () => {
    expect(bloqueEquipo(undefined)).toBe('');
  });
});
