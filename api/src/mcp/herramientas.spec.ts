/**
 * Las herramientas que cambian algo, de punta a punta por el handler MCP y
 * sin base: con servicios de mentira se ve qué llega a escribirse y cuándo.
 */
import 'reflect-metadata';
import { CLIENT_CAPABILITIES_META_KEY, CLIENT_INFO_META_KEY, createMcpHandler, PROTOCOL_VERSION_META_KEY } from '@modelcontextprotocol/server';
import { describe, expect, it, vi } from 'vitest';
import { hashDeArgumentos, type Aprobaciones, type PedidoDeAprobacion, type RevisionDeEnlace } from './aprobaciones.service.js';
import { CLAVE_CONFIRMACION, Confirmaciones, RECHAZADA } from './confirmacion.js';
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

/**
 * Las aprobaciones por link, en memoria, con las mismas reglas que
 * AprobacionesService: atadas a conexión + herramienta + argumentos, y de un
 * solo uso. `aprobar` hace de dueño tocando "Confirmar" en la web.
 */
class AprobacionesEnMemoria implements Aprobaciones {
  readonly filas = new Map<string, { estado: 'pendiente' | 'aprobada' | 'rechazada' | 'usada'; mensaje: string }>();
  private clave(p: Pick<PedidoDeAprobacion, 'conexionId' | 'herramienta' | 'args'>) {
    return `${p.conexionId}:${hashDeArgumentos(p.herramienta, p.args)}`;
  }
  async revisar(pedido: PedidoDeAprobacion): Promise<RevisionDeEnlace> {
    const clave = this.clave(pedido);
    const fila = this.filas.get(clave);
    if (fila?.estado === 'aprobada') {
      fila.estado = 'usada';
      return { estado: 'confirmada' };
    }
    if (fila?.estado === 'rechazada') {
      fila.estado = 'usada';
      return { estado: 'rechazada' };
    }
    if (fila?.estado !== 'pendiente') this.filas.set(clave, { estado: 'pendiente', mensaje: await pedido.mensaje() });
    return { estado: 'pendiente', url: `https://trato.test/confirmar/${encodeURIComponent(clave)}`, expiraAt: new Date(Date.now() + 600_000) };
  }
  responder(herramienta: string, args: unknown, estado: 'aprobada' | 'rechazada', conexionId = CONEXION) {
    const fila = this.filas.get(this.clave({ conexionId, herramienta, args }));
    if (fila?.estado !== 'pendiente') throw new Error('no hay una aprobación pendiente para eso');
    fila.estado = estado;
  }
  mensaje(herramienta: string, args: unknown): string | undefined {
    return this.filas.get(this.clave({ conexionId: CONEXION, herramienta, args }))?.mensaje;
  }
}

const CONEXION = 'conexion-1';
const ACCESO: AccesoMcp = { userId: USUARIO, conexionId: CONEXION, scopes: ['catalogo'], nombreCliente: 'Claude' };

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
  const aprobaciones = new AprobacionesEnMemoria();
  const deps = {
    productos,
    imagenes,
    descuentos,
    cuotas,
    promociones,
    condiciones,
    confirmaciones: new Confirmaciones('ab'.repeat(32)),
    aprobaciones,
    descargarFoto,
  } as unknown as DependenciasHerramientas;
  return { deps, productos, imagenes, descuentos, cuotas, promociones, condiciones, descargarFoto, aprobaciones };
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

type OpcionesPedido = { moderno?: boolean; elicitation?: boolean; clientInfo?: string; userAgent?: string };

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
          ...(opciones.userAgent ? { 'user-agent': opciones.userAgent } : {}),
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

  it('una app que no sabe preguntar recibe un link de Trato, y sin aprobarlo no cambia nada', async () => {
    const { deps, productos, aprobaciones } = dependencias();
    const llamar = cliente(deps);
    const params = { name: 'eliminar_producto', arguments: { id: 'p1' } };
    for (const opciones of [{ elicitation: false }, { moderno: false }]) {
      const respuesta = await llamar('tools/call', params, opciones);
      expect(respuesta.result?.isError).toBeFalsy();
      expect(JSON.parse(respuesta.result!.content![0].text)).toMatchObject({
        estado: 'confirmacion_pendiente',
        cambio_hecho: false,
        link: expect.stringContaining('https://trato.test/confirmar/'),
      });
    }
    expect(aprobaciones.mensaje('eliminar_producto', { id: 'p1' })).toContain('Dar de baja “Taza de cerámica” (TZ-1)');
    expect(productos.eliminar).not.toHaveBeenCalled();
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

/** Cada herramienta que cambia algo, con argumentos válidos y lo que no tiene que pasar sin confirmación. */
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

describe('Codex y las apps sin confirmación nativa', () => {
  it('reconoce a Codex por clientInfo, por User-Agent o por el nombre que registró por OAuth, y le pide el link', async () => {
    const casos: Array<{ acceso?: AccesoMcp; opciones: OpcionesPedido }> = [
      { opciones: { clientInfo: 'codex-mcp-client' } },
      { opciones: { userAgent: 'codex-mcp-client/0.179.0-alpha.5' } },
      { acceso: { ...ACCESO, nombreCliente: 'Codex' }, opciones: {} },
      { acceso: { ...ACCESO, nombreCliente: 'codex' }, opciones: { moderno: false } },
    ];
    for (const caso of casos) {
      const { deps, productos } = dependencias();
      // Aunque declare elicitation (las opciones modernas la declaran por defecto), Codex va por el link.
      const respuesta = await cliente(deps, caso.acceso)('tools/call', { name: 'eliminar_producto', arguments: { id: 'p1' } }, caso.opciones);
      expect(respuesta.result?.resultType, JSON.stringify(caso)).not.toBe('input_required');
      expect(JSON.parse(respuesta.result!.content![0].text).estado, JSON.stringify(caso)).toBe('confirmacion_pendiente');
      expect(productos.eliminar).not.toHaveBeenCalled();
    }
  });

  it('ChatGPT y Claude con elicitation siguen con el formulario nativo', async () => {
    for (const nombreCliente of ['ChatGPT', 'Claude']) {
      const { deps, aprobaciones } = dependencias();
      const respuesta = await cliente(deps, { ...ACCESO, nombreCliente })(
        'tools/call',
        { name: 'eliminar_producto', arguments: { id: 'p1' } },
        { clientInfo: nombreCliente === 'ChatGPT' ? 'openai-mcp' : 'claude-ai' },
      );
      expect(respuesta.result?.resultType).toBe('input_required');
      expect(aprobaciones.filas.size).toBe(0);
    }
  });

  it('con el link aprobado, el reintento con los mismos argumentos hace el cambio una sola vez', async () => {
    const { deps, productos, aprobaciones } = dependencias();
    const llamar = cliente(deps, { ...ACCESO, nombreCliente: 'Codex' });
    const params = { name: 'editar_producto', arguments: { id: 'p1', precio: 5000 } };
    await llamar('tools/call', params);
    expect(aprobaciones.mensaje('editar_producto', params.arguments)).toContain('precio: $ 4.500,50 → $ 5.000');

    // Otros argumentos no aprovechan esa aprobación.
    aprobaciones.responder('editar_producto', params.arguments, 'aprobada');
    const otros = await llamar('tools/call', { name: 'editar_producto', arguments: { id: 'p1', precio: 1 } });
    expect(JSON.parse(otros.result!.content![0].text).estado).toBe('confirmacion_pendiente');
    expect(productos.actualizar).not.toHaveBeenCalled();

    const hecho = await llamar('tools/call', params);
    expect(JSON.parse(hecho.result!.content![0].text)).toMatchObject({ id: 'p1' });
    expect(productos.actualizar).toHaveBeenCalledTimes(1);

    // Repetirlo pide otra confirmación.
    const repetido = await llamar('tools/call', params);
    expect(JSON.parse(repetido.result!.content![0].text).estado).toBe('confirmacion_pendiente');
    expect(productos.actualizar).toHaveBeenCalledTimes(1);
  });

  it('si el dueño rechaza el link, no se hace nada', async () => {
    const { deps, productos, aprobaciones } = dependencias();
    const llamar = cliente(deps, { ...ACCESO, nombreCliente: 'Codex' });
    const params = { name: 'eliminar_producto', arguments: { id: 'p1' } };
    await llamar('tools/call', params);
    aprobaciones.responder('eliminar_producto', params.arguments, 'rechazada');
    const respuesta = await llamar('tools/call', params);
    expect(respuesta.result?.isError).toBe(true);
    expect(respuesta.result?.content?.[0].text).toBe(RECHAZADA);
    expect(productos.eliminar).not.toHaveBeenCalled();
  });

  it('todas las herramientas de escritura esperan el link, y lo cumplen una vez aprobado', async () => {
    const d = dependencias();
    const llamar = cliente(d.deps, { ...ACCESO, nombreCliente: 'Codex' });
    const lista = await llamar('tools/list', {});
    const deEscritura = (lista.result?.tools ?? []).filter((t) => t.annotations?.readOnlyHint === false).map((t) => t.name);
    const cubiertas = escrituras(d);
    expect(cubiertas.map((c) => c.nombre).sort()).toEqual([...deEscritura].sort());

    for (const { nombre, args, efecto } of cubiertas) {
      efecto.mockClear();
      const pendiente = await llamar('tools/call', { name: nombre, arguments: args });
      expect(pendiente.result?.isError, `${nombre}: ${pendiente.result?.content?.[0].text}`).toBeFalsy();
      expect(JSON.parse(pendiente.result!.content![0].text).estado, nombre).toBe('confirmacion_pendiente');
      expect(efecto, nombre).not.toHaveBeenCalled();

      d.aprobaciones.responder(nombre, args, 'aprobada');
      const hecho = await llamar('tools/call', { name: nombre, arguments: args });
      expect(hecho.result?.isError, `${nombre}: ${hecho.result?.content?.[0].text}`).toBeFalsy();
      expect(efecto, nombre).toHaveBeenCalled();
    }
  });
});
