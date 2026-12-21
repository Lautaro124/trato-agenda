/**
 * Las herramientas que cambian algo, de punta a punta por el handler MCP y
 * sin base: con servicios de mentira se ve qué llega a escribirse y cuándo.
 * El servidor no pide confirmación: la app de IA decide si preguntarle al
 * usuario según el nombre y las anotaciones (readOnly/destructive) de cada una.
 */
import 'reflect-metadata';
import { CLIENT_CAPABILITIES_META_KEY, CLIENT_INFO_META_KEY, createMcpHandler, PROTOCOL_VERSION_META_KEY } from '@modelcontextprotocol/server';
import { describe, expect, it, vi } from 'vitest';
import { construirServidor, type AccesoMcp, type DependenciasHerramientas } from './herramientas.js';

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

const CONEXION = 'conexion-1';
const ACCESO: AccesoMcp = { userId: USUARIO, conexionId: CONEXION, scopes: ['catalogo'] };

const PROMO = {
  id: 'd1',
  alcance: 'catalogo',
  nombre: 'Semana del mate',
  categoria: null,
  tipo: 'porcentaje',
  valor: 20,
  lleva: null,
  activo: true,
  desde: null,
  hasta: null,
  etiqueta: '20% off',
};
const PLAN = { id: 'c1', categoria: null, recargoPorcentaje: 0, planes: [3, 6], activo: true };

function dependencias() {
  const productos = {
    crear: vi.fn(async () => PRODUCTO),
    obtener: vi.fn(async () => PRODUCTO),
    actualizar: vi.fn(async () => PRODUCTO),
    eliminar: vi.fn(async () => undefined),
  };
  const fotos = async () => [{ id: 'f1', actualizada: new Date() }];
  const imagenes = {
    agregar: vi.fn(fotos),
    reemplazar: vi.fn(fotos),
    hacerPrincipal: vi.fn(fotos),
    quitar: vi.fn(fotos),
    obtener: vi.fn(),
  };
  const descuentos = {
    crear: vi.fn(async (_userId: string, dto: Record<string, unknown>) => ({ ...PROMO, ...dto })),
    actualizar: vi.fn(async () => PROMO),
    activar: vi.fn(async () => PROMO),
    eliminar: vi.fn(async () => undefined),
    listar: vi.fn(async () => [PROMO]),
  };
  const cuotas = {
    crear: vi.fn(async () => PLAN),
    actualizar: vi.fn(async () => PLAN),
    activar: vi.fn(async () => PLAN),
    eliminar: vi.fn(async () => undefined),
    listar: vi.fn(async () => [PLAN]),
  };
  const promociones = { aplicarAProductos: vi.fn(async () => ({ actualizados: 1 })) };
  const condiciones = {
    obtener: vi.fn(async () => ({ descuentoEfectivoPorcentaje: null })),
    guardar: vi.fn(async () => ({ descuentoEfectivoPorcentaje: 10 })),
  };
  const descargarFoto = vi.fn(async () => Buffer.from('foto'));
  const deps = {
    productos,
    imagenes,
    descuentos,
    cuotas,
    promociones,
    condiciones,
    descargarFoto,
  } as unknown as DependenciasHerramientas;
  return { deps, productos, imagenes, descuentos, cuotas, promociones, condiciones, descargarFoto };
}

type Respuesta = {
  result?: {
    resultType?: string;
    content?: Array<{ text: string }>;
    isError?: boolean;
    tools?: Array<{ name: string; annotations?: Record<string, boolean> }>;
  };
  error?: { message: string };
};

type OpcionesPedido = { moderno?: boolean; elicitation?: boolean; clientInfo?: string };

function cliente(deps: DependenciasHerramientas, acceso: AccesoMcp = ACCESO) {
  const handler = createMcpHandler(() => construirServidor(deps, acceso));
  let id = 0;
  return async (metodo: string, params: Record<string, unknown>, opciones: OpcionesPedido = {}) => {
    const moderno = opciones.moderno ?? true;
    const _meta = moderno
      ? {
          [PROTOCOL_VERSION_META_KEY]: MODERNO,
          [CLIENT_INFO_META_KEY]: { name: opciones.clientInfo ?? 'prueba', version: '1.0.0' },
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

  it('crear un producto escribe en el momento, sin pedir confirmación', async () => {
    const { deps, productos } = dependencias();
    const respuesta = await cliente(deps)('tools/call', {
      name: 'crear_producto',
      arguments: { codigo: 'TZ-1', nombre: 'Taza de cerámica', precio: 4500.5, stock: 3 },
    });
    expect(respuesta.result?.resultType).not.toBe('input_required');
    expect(respuesta.result?.isError).toBeFalsy();
    expect(JSON.parse(respuesta.result!.content![0].text)).toMatchObject({ codigo: 'TZ-1', precio: 4500.5 });
    expect(productos.crear).toHaveBeenCalledTimes(1);
    expect(productos.crear).toHaveBeenCalledWith(USUARIO, expect.objectContaining({ precioCentavos: 450_050 }));
  });

  it('un producto dado de baja no se edita', async () => {
    const { deps, productos } = dependencias();
    productos.obtener.mockResolvedValueOnce({ ...PRODUCTO, activo: false });
    const respuesta = await cliente(deps)('tools/call', { name: 'editar_producto', arguments: { id: 'p1', precio: 5000 } });
    expect(respuesta.result?.isError).toBe(true);
    expect(productos.actualizar).not.toHaveBeenCalled();
  });

  it('una foto por link se baja con la descarga segura y se guarda', async () => {
    const { deps, descargarFoto, imagenes } = dependencias();
    await cliente(deps)('tools/call', { name: 'agregar_foto', arguments: { producto_id: 'p1', url: 'https://fotos.example.com/taza.jpg' } });
    expect(descargarFoto).toHaveBeenCalledWith('https://fotos.example.com/taza.jpg');
    expect(imagenes.agregar).toHaveBeenCalledWith(USUARIO, 'p1', Buffer.from('foto'));
  });

  it('una foto pide una sola fuente válida antes de bajar nada', async () => {
    const { deps, descargarFoto, imagenes } = dependencias();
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
    const otraFoto = await llamar('tools/call', { name: 'quitar_foto', arguments: { producto_id: 'p1', foto_id: 'f9' } });
    expect(otraFoto.result?.content?.[0].text).toContain('no existe');
    expect(descargarFoto).not.toHaveBeenCalled();
    expect(imagenes.agregar).not.toHaveBeenCalled();
    expect(imagenes.quitar).not.toHaveBeenCalled();
  });

  it('una promo en pesos se guarda en centavos y se valida antes de escribir', async () => {
    const { deps, descuentos } = dependencias();
    const llamar = cliente(deps);
    await llamar('tools/call', {
      name: 'crear_promocion',
      arguments: { nombre: 'Semana del mate', tipo: 'monto', valor: 500, categoria: 'Mates', hasta: '2026-12-28' },
    });
    expect(descuentos.crear).toHaveBeenCalledWith(USUARIO, expect.objectContaining({ tipo: 'monto', valor: 50_000 }));

    descuentos.crear.mockClear();
    const invalida = await llamar('tools/call', {
      name: 'crear_promocion',
      arguments: { nombre: '3x2', tipo: 'lleva_paga', valor: 3, lleva: 2 },
    });
    expect(invalida.result?.isError).toBe(true);
    expect(invalida.result?.content?.[0].text).toContain('llevá X, pagá Y');
    expect(descuentos.crear).not.toHaveBeenCalled();
  });
});

/** Cada herramienta que cambia algo, con argumentos válidos y el efecto que tiene que producir. */
function escrituras(d: ReturnType<typeof dependencias>) {
  return [
    { nombre: 'crear_producto', args: { codigo: 'N-1', nombre: 'Mate', precio: 100, stock: 1 }, efecto: d.productos.crear },
    { nombre: 'crear_productos', args: { productos: [{ codigo: 'N-2', nombre: 'Bombilla', precio: 50 }] }, efecto: d.productos.crear },
    { nombre: 'editar_producto', args: { id: 'p1', precio: 5000 }, efecto: d.productos.actualizar },
    { nombre: 'eliminar_producto', args: { id: 'p1' }, efecto: d.productos.eliminar },
    { nombre: 'agregar_foto', args: { producto_id: 'p1', url: 'https://fotos.example.com/a.jpg' }, efecto: d.imagenes.agregar },
    { nombre: 'reemplazar_foto', args: { producto_id: 'p1', foto_id: 'f1', imagen_base64: 'AAAA' }, efecto: d.imagenes.reemplazar },
    { nombre: 'elegir_foto_principal', args: { producto_id: 'p1', foto_id: 'f1' }, efecto: d.imagenes.hacerPrincipal },
    { nombre: 'quitar_foto', args: { producto_id: 'p1', foto_id: 'f1' }, efecto: d.imagenes.quitar },
    { nombre: 'crear_promocion', args: { nombre: 'Promo', tipo: 'porcentaje', valor: 10 }, efecto: d.descuentos.crear },
    { nombre: 'editar_promocion', args: { id: 'd1', valor: 15 }, efecto: d.descuentos.actualizar },
    { nombre: 'activar_promocion', args: { id: 'd1', activo: false }, efecto: d.descuentos.activar },
    { nombre: 'eliminar_promocion', args: { id: 'd1' }, efecto: d.descuentos.eliminar },
    { nombre: 'crear_plan_cuotas', args: { recargo_porcentaje: 0, planes: [3] }, efecto: d.cuotas.crear },
    { nombre: 'editar_plan_cuotas', args: { id: 'c1', planes: [3, 6, 12] }, efecto: d.cuotas.actualizar },
    { nombre: 'activar_plan_cuotas', args: { id: 'c1', activo: false }, efecto: d.cuotas.activar },
    { nombre: 'eliminar_plan_cuotas', args: { id: 'c1' }, efecto: d.cuotas.eliminar },
    {
      nombre: 'aplicar_a_productos',
      args: { producto_ids: ['p1'], descuento: { tipo: 'porcentaje', valor: 10 } },
      efecto: d.promociones.aplicarAProductos,
    },
    { nombre: 'descuento_efectivo', args: { porcentaje: 10 }, efecto: d.condiciones.guardar },
  ];
}

describe('herramientas de escritura', () => {
  it('todas hacen el cambio en una sola llamada, sepa o no preguntar la app', async () => {
    const casos: OpcionesPedido[] = [{}, { elicitation: false }, { moderno: false }, { clientInfo: 'codex-mcp-client' }];
    for (const opciones of casos) {
      const d = dependencias();
      const llamar = cliente(d.deps);
      const lista = await llamar('tools/list', {}, opciones);
      const deEscritura = (lista.result?.tools ?? []).filter((t) => t.annotations?.readOnlyHint === false).map((t) => t.name);
      const cubiertas = escrituras(d);
      expect(cubiertas.map((c) => c.nombre).sort()).toEqual([...deEscritura].sort());

      for (const { nombre, args, efecto } of cubiertas) {
        const caso = `${nombre} ${JSON.stringify(opciones)}`;
        efecto.mockClear();
        const hecho = await llamar('tools/call', { name: nombre, arguments: args }, opciones);
        expect(hecho.result?.resultType, caso).not.toBe('input_required');
        expect(hecho.result?.isError, `${caso}: ${hecho.result?.content?.[0].text}`).toBeFalsy();
        expect(efecto, caso).toHaveBeenCalledTimes(1);
      }
    }
  });

  it('cada una declara si pisa o borra datos, para que la app decida si pedir permiso', async () => {
    const { deps } = dependencias();
    const lista = await cliente(deps)('tools/list', {});
    for (const herramienta of lista.result?.tools ?? []) {
      if (herramienta.annotations?.readOnlyHint !== false) continue;
      expect(typeof herramienta.annotations.destructiveHint, herramienta.name).toBe('boolean');
    }
  });
});
