/**
 * Las herramientas que cambian algo, de punta a punta por el handler MCP y
 * sin base: con servicios de mentira se ve qué llega a escribirse y cuándo.
 */
import 'reflect-metadata';
import { CLIENT_CAPABILITIES_META_KEY, CLIENT_INFO_META_KEY, createMcpHandler, PROTOCOL_VERSION_META_KEY } from '@modelcontextprotocol/server';
import { describe, expect, it, vi } from 'vitest';
import { CLAVE_CONFIRMACION, Confirmaciones, RECHAZADA, SIN_SOPORTE } from './confirmacion.js';
import { construirServidor, type DependenciasHerramientas } from './herramientas.js';

const API = 'https://api.trato.test';
const MODERNO = '2026-07-28';
const USUARIO = 'usuario-1';

const PRODUCTO = {
  id: 'p1',
  codigo: 'TZ-1',
  nombre: 'Taza de cerámica',
  descripcion: '',
  categoria: null,
  activo: true,
  updatedAt: new Date(),
  precioCentavos: 450_050,
  stock: 3,
  disponible: true,
  stockMinimo: null,
  plazoEntregaDias: null,
  moneda: 'ARS',
  precioFinalCentavos: 450_050,
  descuentoAplicado: null,
  descuento: null,
  indexado: true,
  imagenActualizada: null,
  imagenes: [{ id: 'f1', actualizada: new Date() }],
  cuotas: null,
};

function dependencias() {
  const productos = {
    crear: vi.fn(async () => PRODUCTO),
    obtener: vi.fn(async () => PRODUCTO),
    actualizar: vi.fn(async () => PRODUCTO),
    eliminar: vi.fn(async () => undefined),
  };
  const imagenes = { agregar: vi.fn(async () => [{ id: 'f1', actualizada: new Date() }]), obtener: vi.fn() };
  const descuentos = {
    crear: vi.fn(async (_userId: string, dto: Record<string, unknown>) => ({ id: 'd1', alcance: 'catalogo', etiqueta: '20% off', ...dto })),
    listar: vi.fn(async () => []),
  };
  const condiciones = {
    obtener: vi.fn(async () => ({ descuentoEfectivoPorcentaje: null })),
    guardar: vi.fn(async () => ({ descuentoEfectivoPorcentaje: 10 })),
  };
  const descargarFoto = vi.fn(async () => Buffer.from('foto'));
  const deps = {
    productos,
    imagenes,
    descuentos,
    cuotas: {},
    promociones: {},
    condiciones,
    confirmaciones: new Confirmaciones('ab'.repeat(32)),
    descargarFoto,
  } as unknown as DependenciasHerramientas;
  return { deps, productos, imagenes, descuentos, condiciones, descargarFoto };
}

type Respuesta = {
  result?: {
    resultType?: string;
    inputRequests?: Record<string, { method: string; params: { message: string } }>;
    requestState?: string;
    content?: Array<{ text: string }>;
    isError?: boolean;
    tools?: Array<{ name: string; annotations?: Record<string, boolean> }>;
  };
  error?: { message: string };
};

function cliente(deps: DependenciasHerramientas) {
  const handler = createMcpHandler(() => construirServidor(deps, USUARIO, ['catalogo']));
  let id = 0;
  return async (metodo: string, params: Record<string, unknown>, opciones: { moderno?: boolean; elicitation?: boolean } = {}) => {
    const moderno = opciones.moderno ?? true;
    const _meta = moderno
      ? {
          [PROTOCOL_VERSION_META_KEY]: MODERNO,
          [CLIENT_INFO_META_KEY]: { name: 'prueba', version: '1.0.0' },
          [CLIENT_CAPABILITIES_META_KEY]: opciones.elicitation === false ? {} : { elicitation: {} },
        }
      : undefined;
    const respuesta = await handler.fetch(
      new Request(`${API}/mcp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': moderno ? MODERNO : '2025-06-18',
          // El protocolo 2026-07-28 repite el método (y la herramienta) en encabezados.
          ...(moderno ? { 'mcp-method': metodo, ...(typeof params.name === 'string' ? { 'mcp-name': params.name } : {}) } : {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: metodo, params: { ...params, ...(_meta ? { _meta } : {}) } }),
      }),
    );
    const texto = await respuesta.text();
    const json = texto.startsWith('{') ? texto : (/^data: (.*)$/m.exec(texto)?.[1] ?? '{}');
    return JSON.parse(json) as Respuesta;
  };
}

const aceptar = (confirmar = true) => ({ [CLAVE_CONFIRMACION]: { action: 'accept', content: { confirmar } } });

describe('herramientas del MCP', () => {
  it('las que cambian algo se anuncian como escritura, y las que pisan datos como destructivas', async () => {
    const { deps } = dependencias();
    const lista = await cliente(deps)('tools/list', {});
    const anotaciones = Object.fromEntries((lista.result?.tools ?? []).map((t) => [t.name, t.annotations ?? {}]));
    for (const nombre of ['listar_productos', 'ver_producto', 'ver_foto', 'ver_promociones']) {
      expect(anotaciones[nombre].readOnlyHint, nombre).toBe(true);
    }
    for (const nombre of ['crear_producto', 'agregar_foto', 'crear_promocion', 'aplicar_a_productos', 'descuento_efectivo']) {
      expect(anotaciones[nombre].readOnlyHint, nombre).toBe(false);
    }
    for (const nombre of ['editar_producto', 'eliminar_producto', 'quitar_foto', 'editar_promocion', 'eliminar_promocion']) {
      expect(anotaciones[nombre].destructiveHint, nombre).toBe(true);
    }
  });

  it('crear un producto primero pregunta, y escribe sólo con la confirmación firmada', async () => {
    const { deps, productos } = dependencias();
    const llamar = cliente(deps);
    const params = { name: 'crear_producto', arguments: { codigo: 'TZ-1', nombre: 'Taza de cerámica', precio: 4500.5, stock: 3 } };

    const primera = await llamar('tools/call', params);
    expect(primera.result?.resultType).toBe('input_required');
    const pedido = primera.result?.inputRequests?.[CLAVE_CONFIRMACION];
    expect(pedido?.method).toBe('elicitation/create');
    expect(pedido?.params.message).toContain('“Taza de cerámica” (TZ-1) a $ 4.500,50, 3 unidades');
    expect(productos.crear).not.toHaveBeenCalled();

    const confirmada = await llamar('tools/call', { ...params, inputResponses: aceptar(), requestState: primera.result?.requestState });
    expect(confirmada.result?.isError).toBeFalsy();
    expect(JSON.parse(confirmada.result!.content![0].text)).toMatchObject({ codigo: 'TZ-1', precio: 4500.5 });
    expect(productos.crear).toHaveBeenCalledTimes(1);

    // Repetir el mismo reintento no vuelve a crear: se pregunta de nuevo.
    const repetida = await llamar('tools/call', { ...params, inputResponses: aceptar(), requestState: primera.result?.requestState });
    expect(repetida.result?.resultType).toBe('input_required');
    expect(productos.crear).toHaveBeenCalledTimes(1);
  });

  it('la confirmación de unos argumentos no sirve para otros', async () => {
    const { deps, productos } = dependencias();
    const llamar = cliente(deps);
    const primera = await llamar('tools/call', { name: 'editar_producto', arguments: { id: 'p1', precio: 5000 } });
    expect(primera.result?.inputRequests?.[CLAVE_CONFIRMACION].params.message).toContain('precio: $ 4.500,50 → $ 5.000');
    const otra = await llamar('tools/call', {
      name: 'editar_producto',
      arguments: { id: 'p1', precio: 1 },
      inputResponses: aceptar(),
      requestState: primera.result?.requestState,
    });
    expect(otra.result?.resultType).toBe('input_required');
    expect(productos.actualizar).not.toHaveBeenCalled();
  });

  it('si el usuario dice que no, no se borra nada', async () => {
    const { deps, productos } = dependencias();
    const llamar = cliente(deps);
    const params = { name: 'eliminar_producto', arguments: { id: 'p1' } };
    const primera = await llamar('tools/call', params);
    expect(primera.result?.inputRequests?.[CLAVE_CONFIRMACION].params.message).toContain('se borra su foto');
    const rechazada = await llamar('tools/call', {
      ...params,
      inputResponses: { [CLAVE_CONFIRMACION]: { action: 'decline' } },
      requestState: primera.result?.requestState,
    });
    expect(rechazada.result?.isError).toBe(true);
    expect(rechazada.result?.content?.[0].text).toBe(RECHAZADA);
    expect(productos.eliminar).not.toHaveBeenCalled();
  });

  it('una app que no sabe preguntar no puede cambiar nada', async () => {
    const { deps, productos, condiciones } = dependencias();
    const llamar = cliente(deps);
    for (const opciones of [{ elicitation: false }, { moderno: false }]) {
      const respuesta = await llamar('tools/call', { name: 'eliminar_producto', arguments: { id: 'p1' } }, opciones);
      expect(respuesta.result?.isError).toBe(true);
      expect(respuesta.result?.content?.[0].text).toBe(SIN_SOPORTE);
    }
    const efectivo = await llamar('tools/call', { name: 'descuento_efectivo', arguments: { porcentaje: 10 } }, { moderno: false });
    expect(efectivo.result?.content?.[0].text).toBe(SIN_SOPORTE);
    expect(productos.eliminar).not.toHaveBeenCalled();
    expect(condiciones.guardar).not.toHaveBeenCalled();
    // Leer sigue andando sin confirmación.
    const leido = await llamar('tools/call', { name: 'ver_producto', arguments: { id: 'p1' } }, { moderno: false });
    expect(JSON.parse(leido.result!.content![0].text)).toMatchObject({ id: 'p1', fotos: ['f1'] });
  });

  it('una foto por link se baja recién después de confirmar', async () => {
    const { deps, descargarFoto, imagenes } = dependencias();
    const llamar = cliente(deps);
    const params = { name: 'agregar_foto', arguments: { producto_id: 'p1', url: 'https://fotos.example.com/taza.jpg' } };
    const primera = await llamar('tools/call', params);
    expect(primera.result?.inputRequests?.[CLAVE_CONFIRMACION].params.message).toContain('bajada de fotos.example.com');
    expect(descargarFoto).not.toHaveBeenCalled();
    await llamar('tools/call', { ...params, inputResponses: aceptar(), requestState: primera.result?.requestState });
    expect(descargarFoto).toHaveBeenCalledWith('https://fotos.example.com/taza.jpg');
    expect(imagenes.agregar).toHaveBeenCalledWith(USUARIO, 'p1', Buffer.from('foto'));
  });

  it('una foto pide una sola fuente válida antes de preguntar', async () => {
    const { deps } = dependencias();
    const llamar = cliente(deps);
    const dos = await llamar('tools/call', {
      name: 'agregar_foto',
      arguments: { producto_id: 'p1', url: 'https://a.example/f.jpg', imagen_base64: 'AAAA' },
    });
    expect(dos.result?.isError).toBe(true);
    const ftp = await llamar('tools/call', { name: 'agregar_foto', arguments: { producto_id: 'p1', url: 'ftp://a.example/f.jpg' } });
    expect(ftp.result?.content?.[0].text).toContain('https');
    const roto = await llamar('tools/call', { name: 'agregar_foto', arguments: { producto_id: 'p1', imagen_base64: 'no es base64!' } });
    expect(roto.result?.content?.[0].text).toContain('base64');
  });

  it('una promo en pesos se guarda en centavos y se valida antes de preguntar', async () => {
    const { deps, descuentos } = dependencias();
    const llamar = cliente(deps);
    const params = {
      name: 'crear_promocion',
      arguments: { nombre: 'Semana del mate', tipo: 'monto', valor: 500, categoria: 'Mates', hasta: '2026-12-28' },
    };
    const primera = await llamar('tools/call', params);
    expect(primera.result?.inputRequests?.[CLAVE_CONFIRMACION].params.message).toContain(
      '“Semana del mate”: $ 500 off en la categoría “Mates”, hasta el 2026-12-28',
    );
    await llamar('tools/call', { ...params, inputResponses: aceptar(), requestState: primera.result?.requestState });
    expect(descuentos.crear).toHaveBeenCalledWith(USUARIO, expect.objectContaining({ tipo: 'monto', valor: 50_000 }));

    const invalida = await llamar('tools/call', {
      name: 'crear_promocion',
      arguments: { nombre: '3x2', tipo: 'lleva_paga', valor: 3, lleva: 2 },
    });
    expect(invalida.result?.isError).toBe(true);
    expect(invalida.result?.content?.[0].text).toContain('llevá X, pagá Y');
  });
});
