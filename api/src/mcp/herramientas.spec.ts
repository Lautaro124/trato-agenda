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
const ACCESO: AccesoMcp = { userId: USUARIO, conexionId: CONEXION, scopes: ['catalogo'], asistentes: ['ventas', 'soporte'] };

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

const ZONA = {
  id: 'z1',
  nombre: 'CABA',
  activa: true,
  estado: 'tarifa',
  domicilio: true,
  sucursal: false,
  tarifaDomicilioCentavos: 350_000,
  tarifaSucursalCentavos: null,
  gratisDesdeCentavos: null,
  preparacionDias: 1,
  transporteDesdeDias: 1,
  transporteHastaDias: 3,
  diasDespacho: ['lun', 'mie'],
  instrucciones: null,
  coberturas: [{ nivel: 'provincia', provinciaId: '02', localidadId: null, cp: null, etiqueta: 'CABA' }],
};
const CONFIG_ENVIOS = { activo: true, pais: 'AR', moneda: 'ARS', sinTarifa: 'derivar', haceEnvios: true, retiroEnLocal: false, fechaCatalogo: '' };

const TELA = {
  id: 'q1',
  texto: '¿Qué tela?',
  tipo: 'opciones',
  obligatoria: true,
  alcance: 'global',
  productos: [],
  imagenId: null,
  ayuda: null,
  dependeDe: null,
  opciones: [
    { id: 'lino', texto: 'Lino', imagenId: 'img-lino', soloSi: [] },
    { id: 'pana', texto: 'Pana', imagenId: null, soloSi: [] },
  ],
  otra: null,
};
const COLOR = {
  ...TELA,
  id: 'q2',
  texto: '¿Qué color?',
  dependeDe: { preguntaId: 'q1', siRespuestas: [] },
  opciones: [{ id: 'verde', texto: 'Verde', imagenId: null, soloSi: ['lino'] }],
};

const REGLA = {
  id: 'r1',
  nombre: 'Mascotas',
  activa: true,
  disparador: { tipo: 'consulta', necesidad: 'Tiene mascotas', ejemplos: [] },
  alcance: 'global',
  productos: [],
  accion: { tipo: 'responder', texto: 'Te conviene la pana.' },
  requisito: null,
  retomarPedido: true,
  excepciones: [],
};

const TIPO = {
  id: 'fallas',
  nombre: 'Llegó dañado',
  ambitos: ['productos'],
  casos: [{ dice: 'No prende', responde: 'Probá otro enchufe.' }],
  datos: ['pedido', 'foto'],
  otros: ['Número de serie'],
  alCompletar: 'pasar',
};

function panel(activos: string[], porDefecto = 'ventas', respuestas: string[] = []) {
  return {
    asistentes: ['ventas', 'soporte', 'agenda'].map((id) => ({
      id,
      activo: activos.includes(id),
      falta: null,
      respuestas: id === 'soporte' ? respuestas : [],
    })),
    porDefecto,
  };
}

const ANUNCIO = {
  id: 'a1',
  sourceId: '120200000000',
  sourceType: 'ad',
  sourceUrl: null,
  titulo: 'Tazas',
  cuerpo: null,
  tieneMiniatura: false,
  asociacion: 'manual',
  producto: { id: 'p1', nombre: 'Taza de cerámica', activo: true },
  chats: 0,
  ultimoChatAt: null,
};

const AGENTE = {
  tipoAsistente: 'ventas',
  nombreTitular: 'Mates',
  nombreBot: 'Nina',
  mensajes: { saludo: { modo: 'propio', texto: 'Hola' } },
  local: { tieneLocal: true, direccion: 'Mitre 100', horarios: [], retiroEnLocal: true, contacto: { instagram: 'mates', email: 'hola@mates.test' } },
};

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
  const envios = {
    configuracion: vi.fn(async () => CONFIG_ENVIOS),
    guardarConfiguracion: vi.fn(async () => CONFIG_ENVIOS),
    listarZonas: vi.fn(async () => [ZONA]),
    conflictos: vi.fn(async () => []),
    guardarZona: vi.fn(async () => ({ zona: ZONA, conflictos: [] as unknown[] })),
    cambiarActiva: vi.fn(async () => ({ zona: ZONA, conflictos: [] })),
    eliminarZona: vi.fn(async () => undefined),
    ubicaciones: vi.fn(() => []),
  };
  const preguntas = {
    obtener: vi.fn(async () => [TELA, COLOR]),
    guardar: vi.fn(async (_userId: string, lista: unknown) => lista),
    etiquetas: vi.fn(async () => [{ id: 'e1', nombre: 'Mayorista', descripcion: null }]),
  };
  const soporte = {
    tipos: vi.fn(async () => [TIPO]),
    guardarTipos: vi.fn(async (_userId: string, tipos: unknown) => tipos),
  };
  const asistentes = {
    panel: vi.fn(async () => panel(['ventas', 'soporte'])),
    guardar: vi.fn(async (_userId: string, activos: string[], porDefecto: string | null) => panel(activos, porDefecto ?? 'ventas')),
  };
  const agentes = {
    findByUserId: vi.fn(async (): Promise<unknown> => AGENTE),
    actualizarPerfil: vi.fn(async () => AGENTE),
    actualizarMensajes: vi.fn(async () => AGENTE),
  };
  const recomendaciones = {
    obtener: vi.fn(async () => ({ recomendaciones: [REGLA], propiedades: [], sinCoincidencia: 'catalogo' })),
    guardar: vi.fn(async (_userId: string, configuracion: unknown) => configuracion),
  };
  const anuncios = {
    listar: vi.fn(async () => [ANUNCIO]),
    crear: vi.fn(async () => ANUNCIO),
    asociar: vi.fn(async () => ANUNCIO),
    eliminar: vi.fn(async () => undefined),
  };
  const descargarFoto = vi.fn(async () => Buffer.from('foto'));
  const deps = {
    productos,
    imagenes,
    descuentos,
    cuotas,
    promociones,
    condiciones,
    envios,
    preguntas,
    recomendaciones,
    anuncios,
    soporte,
    asistentes,
    agentes,
    descargarFoto,
  } as unknown as DependenciasHerramientas;
  return {
    deps,
    productos,
    imagenes,
    descuentos,
    cuotas,
    promociones,
    condiciones,
    envios,
    preguntas,
    recomendaciones,
    anuncios,
    soporte,
    asistentes,
    agentes,
    descargarFoto,
  };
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

  it('una suscripción se crea con su frecuencia, y pasar una de pago único le saca el stock pero no la moneda', async () => {
    const { deps, productos } = dependencias();
    const llamar = cliente(deps);
    await llamar('tools/call', {
      name: 'crear_producto',
      arguments: { codigo: 'CLUB', nombre: 'Club del mate', precio: 9000, suscripcion: { frecuencia: 'mensual', dias_prueba: 7 } },
    });
    expect(productos.crear).toHaveBeenCalledWith(
      USUARIO,
      expect.objectContaining({ precioCentavos: 900_000, suscripcion: { frecuencia: 'mensual', cobros: null, diasPrueba: 7 } }),
    );
    productos.obtener.mockResolvedValue({ ...PRODUCTO, moneda: 'USD', stockMinimo: 1 as never });
    await llamar('tools/call', { name: 'editar_producto', arguments: { id: 'p1', suscripcion: { frecuencia: 'anual' } } });
    expect(productos.actualizar).toHaveBeenCalledWith(
      USUARIO,
      'p1',
      expect.objectContaining({ stock: null, stockMinimo: null, moneda: 'USD', suscripcion: { frecuencia: 'anual', cobros: null, diasPrueba: null } }),
    );
    const invalida = await llamar('tools/call', { name: 'editar_producto', arguments: { id: 'p1', suscripcion: { frecuencia: 'diaria' } } });
    expect(invalida.result?.isError ?? invalida.error).toBeTruthy();
    expect(productos.actualizar).toHaveBeenCalledTimes(1);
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

describe('envíos, preguntas, recomendaciones y anuncios', () => {
  it('una zona se edita sobre la guardada y los montos pasan a centavos', async () => {
    const { deps, envios } = dependencias();
    await cliente(deps)('tools/call', { name: 'editar_zona_envio', arguments: { id: 'z1', gratis_desde: 50_000.5 } });
    expect(envios.guardarZona).toHaveBeenCalledWith(
      USUARIO,
      'z1',
      expect.objectContaining({
        nombre: 'CABA',
        tarifaDomicilioCentavos: 350_000,
        gratisDesdeCentavos: 5_000_050,
        coberturas: [{ nivel: 'provincia', provinciaId: '02', localidadId: null, cp: null }],
      }),
    );
  });

  it('una zona que choca con otra avisa que quedó pausada', async () => {
    const { deps, envios } = dependencias();
    envios.guardarZona.mockResolvedValueOnce({
      zona: { ...ZONA, activa: false },
      conflictos: [{ clave: 'x', lugar: 'CABA', modalidad: 'domicilio', zonas: [{ id: 'z2', nombre: 'Capital' }] }],
    });
    const respuesta = await cliente(deps)('tools/call', { name: 'editar_zona_envio', arguments: { id: 'z1', activa: true } });
    expect(JSON.parse(respuesta.result!.content![0].text)).toMatchObject({ zona: { activa: false }, conflictos: [{ lugar: 'CABA' }] });
  });

  it('una zona de otra cuenta no se toca', async () => {
    const { deps, envios } = dependencias();
    const respuesta = await cliente(deps)('tools/call', { name: 'eliminar_zona_envio', arguments: { id: 'ajena' } });
    expect(respuesta.result?.isError).toBe(true);
    expect(envios.eliminarZona).not.toHaveBeenCalled();
  });

  it('editar una pregunta conserva el id y la imagen de las opciones que se mandan con id', async () => {
    const { deps, preguntas } = dependencias();
    await cliente(deps)('tools/call', {
      name: 'editar_pregunta',
      arguments: { id: 'q1', opciones: [{ id: 'lino', texto: 'Lino natural' }, { texto: 'Gabardina' }] },
    });
    const [, lista] = preguntas.guardar.mock.calls[0] as [string, Array<{ id: string; opciones: Array<Record<string, unknown>> }>];
    expect(lista.map((p) => p.id)).toEqual(['q1', 'q2']);
    expect(lista[0].opciones[0]).toMatchObject({ id: 'lino', texto: 'Lino natural', imagenId: 'img-lino' });
    expect(lista[0].opciones[1]).toMatchObject({ texto: 'Gabardina', imagenId: null });
    expect(lista[0].opciones[1].id).toEqual(expect.any(String));
  });

  it('editar una pregunta conserva el momento y lo que pasa con cada opción, y puede cambiarlos', async () => {
    const reaccion = { respuesta: null, accion: { tipo: 'etiqueta', etiquetaId: 'e1' } };
    const { deps, preguntas } = dependencias();
    preguntas.obtener.mockResolvedValue([
      { ...TELA, momento: 'producto', opciones: [
        { ...TELA.opciones[0], reaccion },
        { ...TELA.opciones[1], reaccion: { respuesta: { tipo: 'asistente', intencion: 'Contarle', imagenId: 'img-r' }, accion: { tipo: 'seguir' } } },
      ] },
    ] as never);
    await cliente(deps)('tools/call', {
      name: 'editar_pregunta',
      arguments: {
        id: 'q1',
        opciones: [
          { id: 'lino', texto: 'Lino fino' },
          { id: 'pana', texto: 'Pana', al_contestar: { texto_fijo: 'Es la más suave.', despues: { tipo: 'productos', categoria: 'Sillones' } } },
        ],
      },
    });
    const [, lista] = preguntas.guardar.mock.calls[0] as unknown as [string, Array<Record<string, unknown>>];
    expect(lista[0]).toMatchObject({
      momento: 'producto',
      opciones: [
        { texto: 'Lino fino', reaccion },
        { reaccion: { respuesta: { tipo: 'fija', texto: 'Es la más suave.', imagenId: 'img-r' }, accion: { tipo: 'productos', categoria: 'Sillones' } } },
      ],
    });
  });

  it('una pregunta nueva va en la posición pedida', async () => {
    const { deps, preguntas } = dependencias();
    await cliente(deps)('tools/call', { name: 'crear_pregunta', arguments: { texto: '¿Talle?', tipo: 'texto', posicion: 1 } });
    const [, lista] = preguntas.guardar.mock.calls[0] as [string, Array<{ texto: string }>];
    expect(lista.map((p) => p.texto)).toEqual(['¿Talle?', '¿Qué tela?', '¿Qué color?']);
  });

  it('no se borra una pregunta de la que depende otra', async () => {
    const { deps, preguntas } = dependencias();
    const respuesta = await cliente(deps)('tools/call', { name: 'eliminar_pregunta', arguments: { id: 'q1' } });
    expect(respuesta.result?.isError).toBe(true);
    expect(respuesta.result?.content?.[0].text).toContain('¿Qué color?');
    expect(preguntas.guardar).not.toHaveBeenCalled();
  });

  it('una recomendación se guarda en el formato de la API, junto con las demás', async () => {
    const { deps, recomendaciones } = dependencias();
    await cliente(deps)('tools/call', {
      name: 'crear_recomendacion',
      arguments: {
        nombre: 'Tela para mascotas',
        disparador: { tipo: 'pregunta', pregunta_id: 'q1', necesidad: 'Tiene mascotas' },
        alcance: 'global',
        accion: { tipo: 'recomendar', opciones: { pregunta_id: 'q1', opcion_ids: ['pana'] } },
        requisito: { dato: 'Qué mascota', pregunta: '¿Perro o gato?' },
      },
    });
    const [, configuracion] = recomendaciones.guardar.mock.calls[0] as [string, { recomendaciones: Array<Record<string, unknown>> }];
    expect(configuracion.recomendaciones).toHaveLength(2);
    expect(configuracion.recomendaciones[1]).toMatchObject({
      activa: true,
      disparador: { tipo: 'pregunta', preguntaId: 'q1', necesidad: 'Tiene mascotas', ejemplos: [] },
      accion: { tipo: 'recomendar', productos: [], opciones: { preguntaId: 'q1', opcionIds: ['pana'] }, criterio: null },
      requisito: { dato: 'Qué mascota', pregunta: '¿Perro o gato?', siNoCumple: 'explicar' },
      retomarPedido: true,
    });
  });

  it('las propiedades vacías se borran sin tocar las de otros elementos', async () => {
    const { deps, recomendaciones } = dependencias();
    recomendaciones.obtener.mockResolvedValueOnce({
      recomendaciones: [REGLA],
      propiedades: [
        { elemento: { tipo: 'producto', productoId: 'p1' }, propiedades: [{ nombre: 'Material', valor: 'Cerámica' }] },
        { elemento: { tipo: 'producto', productoId: 'p2' }, propiedades: [{ nombre: 'Material', valor: 'Vidrio' }] },
      ],
      sinCoincidencia: 'catalogo',
    } as never);
    await cliente(deps)('tools/call', {
      name: 'guardar_propiedades',
      arguments: { elemento: { tipo: 'producto', producto_id: 'p1' }, propiedades: [] },
    });
    const [, configuracion] = recomendaciones.guardar.mock.calls[0] as [string, { propiedades: unknown[] }];
    expect(configuracion.propiedades).toEqual([
      { elemento: { tipo: 'producto', productoId: 'p2' }, propiedades: [{ nombre: 'Material', valor: 'Vidrio' }] },
    ]);
  });

  it('un anuncio se carga con su producto', async () => {
    const { deps, anuncios } = dependencias();
    await cliente(deps)('tools/call', {
      name: 'crear_anuncio',
      arguments: { anuncio: 'https://www.facebook.com/ads/library/?id=120200000001', producto_id: 'p1', nombre: 'Tazas' },
    });
    expect(anuncios.crear).toHaveBeenCalledWith(USUARIO, 'https://www.facebook.com/ads/library/?id=120200000001', 'p1', 'Tazas');
  });
});

/** El JSON que devolvió una herramienta. */
function datosDe(respuesta: Respuesta): Record<string, unknown> {
  return JSON.parse(respuesta.result!.content![0].text) as Record<string, unknown>;
}

describe('soporte', () => {
  it('ver_soporte muestra la configuración y avisa si ninguna respuesta lo elige', async () => {
    const { deps, asistentes } = dependencias();
    const llamar = cliente(deps);
    const visto = datosDe(await llamar('tools/call', { name: 'ver_soporte', arguments: {} }));
    expect(visto).toMatchObject({
      prendido: true,
      atiende_por_defecto: 'ventas',
      tipos_de_ticket: [{ id: 'fallas', otros_datos: ['Número de serie'], al_completar: 'pasar' }],
    });
    expect(visto.avisos).toHaveLength(1);
    asistentes.panel.mockResolvedValue(panel(['ventas', 'soporte'], 'ventas', ['Tengo un problema']));
    expect(datosDe(await llamar('tools/call', { name: 'ver_soporte', arguments: {} })).avisos).toEqual([]);
  });

  it('prender y apagar Soporte no toca a los demás', async () => {
    const { deps, asistentes } = dependencias();
    const llamar = cliente(deps);
    asistentes.panel.mockResolvedValue(panel(['ventas', 'agenda']));
    await llamar('tools/call', { name: 'configurar_soporte', arguments: { prendido: true, por_defecto: true } });
    expect(asistentes.guardar).toHaveBeenLastCalledWith(USUARIO, ['ventas', 'soporte', 'agenda'], 'soporte');
    asistentes.panel.mockResolvedValue(panel(['ventas', 'soporte', 'agenda'], 'agenda'));
    await llamar('tools/call', { name: 'configurar_soporte', arguments: { prendido: false } });
    expect(asistentes.guardar).toHaveBeenLastCalledWith(USUARIO, ['ventas', 'agenda'], 'agenda');
  });

  it('apagado no puede atender por defecto', async () => {
    const { deps, asistentes } = dependencias();
    asistentes.panel.mockResolvedValue(panel(['ventas']));
    const respuesta = await cliente(deps)('tools/call', { name: 'configurar_soporte', arguments: { por_defecto: true } });
    expect(respuesta.result?.isError).toBe(true);
    expect(asistentes.guardar).not.toHaveBeenCalled();
  });

  it('editar un tipo de ticket cambia sólo lo que se manda', async () => {
    const { deps, soporte } = dependencias();
    await cliente(deps)('tools/call', { name: 'editar_tipo_ticket', arguments: { id: 'fallas', datos: ['quePaso'] } });
    expect(soporte.guardarTipos).toHaveBeenCalledWith(USUARIO, [{ ...TIPO, datos: ['quePaso'] }]);
  });

  it('el primer tipo se puede cargar antes de prender Soporte', async () => {
    const { deps, soporte, asistentes } = dependencias();
    soporte.tipos.mockResolvedValue([]);
    asistentes.panel.mockResolvedValue(panel(['ventas']));
    await cliente(deps)('tools/call', {
      name: 'crear_tipo_ticket',
      arguments: { nombre: 'No llegó', ambitos: ['productos'], datos: ['pedido'] },
    });
    expect(soporte.guardarTipos).toHaveBeenCalledWith(USUARIO, [expect.objectContaining({ nombre: 'No llegó' })]);
  });

  it('las herramientas dependen de los asistentes prendidos', async () => {
    const { deps } = dependencias();
    const nombres = async (asistentes: AccesoMcp['asistentes']) =>
      ((await cliente(deps, { ...ACCESO, asistentes })('tools/list', {})).result?.tools ?? []).map((t) => t.name);
    const solo = await nombres(['soporte']);
    expect(solo).toEqual(expect.arrayContaining(['ver_soporte', 'editar_perfil_comercial', 'editar_saludo']));
    expect(solo).not.toContain('ver_preguntas');
    const conAgenda = await nombres(['soporte', 'agenda']);
    expect(conAgenda).toContain('crear_pregunta');
    expect(conAgenda).not.toContain('crear_producto');
    expect(await nombres(['ventas'])).toEqual(expect.arrayContaining(['ver_soporte', 'crear_pregunta', 'crear_producto']));
  });
});

describe('perfil comercial y saludo', () => {
  const editar = (args: Record<string, unknown>) => ({ name: 'editar_perfil_comercial', arguments: args });

  it('cambia sólo lo que se manda y conserva el resto del local y del contacto', async () => {
    const { deps, agentes } = dependencias();
    const respuesta = await cliente(deps)('tools/call', editar({ nombre_negocio: 'Mates del Sur', instagram: null, web: 'https://mates.example.com' }));
    expect(respuesta.result?.isError, respuesta.result?.content?.[0].text).toBeFalsy();
    expect(agentes.actualizarPerfil).toHaveBeenCalledWith(USUARIO, {
      nombreTitular: 'Mates del Sur',
      nombreBot: undefined,
      local: expect.objectContaining({
        tieneLocal: true,
        direccion: 'Mitre 100',
        retiroEnLocal: true,
        contacto: { web: 'https://mates.example.com', email: 'hola@mates.test' },
      }),
    });
  });

  it('cambiar sólo el nombre no toca el local', async () => {
    const { deps, agentes } = dependencias();
    await cliente(deps)('tools/call', editar({ nombre_asistente: 'Tati' }));
    expect(agentes.actualizarPerfil).toHaveBeenCalledWith(USUARIO, { nombreTitular: undefined, nombreBot: 'Tati', local: undefined });
  });

  it('sin saber si tiene local, o con datos del otro asistente, no guarda', async () => {
    const { deps, agentes } = dependencias();
    const llamar = cliente(deps);
    const textoDe = async (args: Record<string, unknown>) => (await llamar('tools/call', editar(args))).result?.content?.[0].text;
    expect(await textoDe({})).toMatch(/qué cambiar/);
    expect(await textoDe({ lugar: 'casa' })).toMatch(/no se usa/);
    agentes.findByUserId.mockResolvedValue({ ...AGENTE, local: null });
    expect(await textoDe({ telefono: '11 5555 5555' })).toMatch(/tiene_local/);
    agentes.findByUserId.mockResolvedValue({ ...AGENTE, tipoAsistente: 'agenda', local: null });
    expect(await textoDe({ web: 'https://mates.example.com' })).toMatch(/Calendario/);
    agentes.findByUserId.mockResolvedValue({ ...AGENTE, local: { tieneLocal: false } });
    expect(await textoDe({ direccion: 'Mitre 200' })).toMatch(/tiene_local/);
    expect(agentes.actualizarPerfil).not.toHaveBeenCalled();
  });

  it('el saludo se guarda propio, y null lo deja en automático sin perder el texto', async () => {
    const { deps, agentes } = dependencias();
    const llamar = cliente(deps);
    await llamar('tools/call', { name: 'editar_saludo', arguments: { texto: 'Hola, soy {asistente}' } });
    expect(agentes.actualizarMensajes).toHaveBeenLastCalledWith(USUARIO, { saludo: { modo: 'propio', texto: 'Hola, soy {asistente}' } });
    await llamar('tools/call', { name: 'editar_saludo', arguments: { texto: null } });
    expect(agentes.actualizarMensajes).toHaveBeenLastCalledWith(USUARIO, { saludo: { modo: 'auto', texto: 'Hola' } });
  });
});

describe('preguntas que eligen asistente', () => {
  const FILTRO = {
    ...TELA,
    momento: 'inicio',
    opciones: [
      {
        ...TELA.opciones[0],
        reaccion: { respuesta: { tipo: 'fija', texto: 'Contame.', imagenId: null }, accion: { tipo: 'asistente', asistente: 'soporte' } },
      },
    ],
  };
  const editar = (al_contestar: unknown) => ({
    name: 'editar_pregunta',
    arguments: { id: 'q1', opciones: [{ id: 'lino', texto: 'Tengo un problema', al_contestar }] },
  });
  type Guardada = Array<{ opciones: Array<{ reaccion: unknown }> }>;

  it('cambiar sólo el texto o sólo lo que pasa después conserva lo otro', async () => {
    const { deps, preguntas } = dependencias();
    preguntas.obtener.mockResolvedValue([FILTRO] as never);
    const llamar = cliente(deps);
    const reaccion = () => (preguntas.guardar.mock.lastCall as unknown as [string, Guardada])[1][0].opciones[0].reaccion;
    await llamar('tools/call', editar({ texto_fijo: 'Te ayudo.' }));
    expect(reaccion()).toMatchObject({ respuesta: { texto: 'Te ayudo.' }, accion: { tipo: 'asistente', asistente: 'soporte' } });
    await llamar('tools/call', editar({ despues: { tipo: 'derivar' } }));
    expect(reaccion()).toMatchObject({ respuesta: { texto: 'Contame.' }, accion: { tipo: 'derivar' } });
    await llamar('tools/call', editar({ texto_fijo: null }));
    expect(reaccion()).toEqual({ respuesta: null, accion: { tipo: 'asistente', asistente: 'soporte' } });
  });

  it('sin decir qué asistente, o en una de texto, no se guarda', async () => {
    const { deps, preguntas } = dependencias();
    const llamar = cliente(deps);
    const sinAsistente = await llamar('tools/call', editar({ despues: { tipo: 'asistente' } }));
    expect(sinAsistente.result?.isError).toBe(true);
    const deTexto = await llamar('tools/call', {
      name: 'crear_pregunta',
      arguments: { texto: '¿Qué pasó?', tipo: 'texto', al_contestar: { despues: { tipo: 'asistente', asistente: 'soporte' } } },
    });
    expect(deTexto.result?.isError).toBe(true);
    expect(preguntas.guardar).not.toHaveBeenCalled();
  });

  it('avisa si el asistente elegido está apagado', async () => {
    const { deps, asistentes } = dependencias();
    asistentes.panel.mockResolvedValue(panel(['ventas']));
    const respuesta = await cliente(deps)('tools/call', editar({ despues: { tipo: 'asistente', asistente: 'soporte' } }));
    expect(datosDe(respuesta).avisos).toEqual([expect.stringContaining('Soporte está apagado')]);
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
    { nombre: 'configurar_envios', args: { activo: false }, efecto: d.envios.guardarConfiguracion },
    {
      nombre: 'crear_zona_envio',
      args: {
        nombre: 'GBA',
        estado: 'tarifa',
        domicilio: true,
        sucursal: false,
        tarifa_domicilio: 4000,
        coberturas: [{ nivel: 'provincia', provincia_id: '06' }],
      },
      efecto: d.envios.guardarZona,
    },
    { nombre: 'editar_zona_envio', args: { id: 'z1', tarifa_domicilio: 3800 }, efecto: d.envios.guardarZona },
    { nombre: 'activar_zona_envio', args: { id: 'z1', activa: false }, efecto: d.envios.cambiarActiva },
    { nombre: 'eliminar_zona_envio', args: { id: 'z1' }, efecto: d.envios.eliminarZona },
    {
      nombre: 'crear_pregunta',
      args: { texto: '¿Querés dedicatoria?', tipo: 'texto', ayuda: 'Hasta 20 palabras' },
      efecto: d.preguntas.guardar,
    },
    { nombre: 'editar_pregunta', args: { id: 'q1', obligatoria: false }, efecto: d.preguntas.guardar },
    { nombre: 'eliminar_pregunta', args: { id: 'q2' }, efecto: d.preguntas.guardar },
    {
      nombre: 'crear_recomendacion',
      args: {
        nombre: 'Regalo',
        disparador: { tipo: 'consulta', necesidad: 'Busca un regalo' },
        alcance: 'global',
        accion: { tipo: 'recomendar', productos: ['p1'] },
      },
      efecto: d.recomendaciones.guardar,
    },
    { nombre: 'editar_recomendacion', args: { id: 'r1', activa: false }, efecto: d.recomendaciones.guardar },
    { nombre: 'eliminar_recomendacion', args: { id: 'r1' }, efecto: d.recomendaciones.guardar },
    {
      nombre: 'guardar_propiedades',
      args: { elemento: { tipo: 'producto', producto_id: 'p1' }, propiedades: [{ nombre: 'Material', valor: 'Cerámica' }] },
      efecto: d.recomendaciones.guardar,
    },
    { nombre: 'configurar_recomendaciones', args: { sin_coincidencia: 'derivar' }, efecto: d.recomendaciones.guardar },
    { nombre: 'crear_anuncio', args: { anuncio: '120200000001', producto_id: 'p1' }, efecto: d.anuncios.crear },
    { nombre: 'editar_anuncio', args: { id: 'a1', producto_id: null }, efecto: d.anuncios.asociar },
    { nombre: 'editar_perfil_comercial', args: { nombre_asistente: 'Tati' }, efecto: d.agentes.actualizarPerfil },
    { nombre: 'editar_saludo', args: { texto: 'Hola' }, efecto: d.agentes.actualizarMensajes },
    { nombre: 'configurar_soporte', args: { prendido: true }, efecto: d.asistentes.guardar },
    { nombre: 'crear_tipo_ticket', args: { nombre: 'No llegó', ambitos: ['productos'], datos: ['pedido'] }, efecto: d.soporte.guardarTipos },
    { nombre: 'editar_tipo_ticket', args: { id: 'fallas', al_completar: 'avisar' }, efecto: d.soporte.guardarTipos },
    { nombre: 'eliminar_tipo_ticket', args: { id: 'fallas' }, efecto: d.soporte.guardarTipos },
    { nombre: 'eliminar_anuncio', args: { id: 'a1' }, efecto: d.anuncios.eliminar },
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
