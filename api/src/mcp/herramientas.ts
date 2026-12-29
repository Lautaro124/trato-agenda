import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { AgentsService } from '../agents/agents.service.js';
import type { Asistente } from '../agents/asistentes.rules.js';
import type { AsistentesService } from '../agents/asistentes.service.js';
import { LARGOS, MONEDAS, PLAZO_ENTREGA_MAX_DIAS, PRECIO_MAX_PESOS, STOCK_MAX } from '../comercio/catalogo.rules.js';
import type { CondicionesPagoService } from '../comercio/condiciones-pago.service.js';
import type { CuotasPromocionesService } from '../comercio/cuotas-promociones.service.js';
import type { DescuentosService } from '../comercio/descuentos.service.js';
import type { ImagenesService } from '../comercio/imagenes.service.js';
import type { ProductosService } from '../comercio/productos.service.js';
import { GuardarProductoDto, type ProductoPublico } from '../comercio/productos.types.js';
import type { PromocionesService } from '../comercio/promociones.service.js';
import type { AnunciosService } from '../comercio/anuncios.service.js';
import type { PreguntasService } from '../comercio/preguntas.service.js';
import type { RecomendacionesService } from '../comercio/recomendaciones.service.js';
import type { EnviosService } from '../envios/envios.service.js';
import type { SoporteService } from '../soporte/soporte.service.js';
import { aCentavos, capturar, dtoValido, error, mensajeDeError, ok } from './herramientas-comunes.js';
import { COBROS_MAX, DIAS_PRUEBA_MAX, FRECUENCIAS_SUSCRIPCION } from '../comercio/suscripcion-producto.rules.js';
import { registrarAnuncios } from './herramientas-anuncios.js';
import { registrarAsistente } from './herramientas-asistente.js';
import { registrarEnvios } from './herramientas-envios.js';
import { registrarFotos } from './herramientas-fotos.js';
import { registrarPreguntas } from './herramientas-preguntas.js';
import { cuotasParaIA, descuentoParaIA, registrarPromociones } from './herramientas-promociones.js';
import { registrarRecomendaciones } from './herramientas-recomendaciones.js';
import { registrarSoporte } from './herramientas-soporte.js';

export { mensajeDeError } from './herramientas-comunes.js';

/** Cuántos productos acepta una sola llamada a `crear_productos`. */
export const MAX_PRODUCTOS_POR_LOTE = 50;

/** Lo que ve la IA de un producto: precios en unidades de la moneda. */
export function productoParaIA(p: ProductoPublico) {
  return {
    id: p.id,
    codigo: p.codigo,
    nombre: p.nombre,
    descripcion: p.descripcion || null,
    categoria: p.categoria,
    moneda: p.moneda,
    precio: p.precioCentavos / 100,
    precio_final: p.precioFinalCentavos / 100,
    descuento_aplicado: p.descuentoAplicado?.etiqueta ?? null,
    descuento_propio: p.descuento ? descuentoParaIA(p.descuento) : null,
    cuotas: cuotasParaIA(p.cuotas),
    stock: p.stock,
    a_demanda: p.stock === null,
    plazo_entrega_dias: p.plazoEntregaDias,
    stock_minimo: p.stockMinimo,
    disponible: p.disponible,
    suscripcion: p.suscripcion && {
      frecuencia: p.suscripcion.frecuencia,
      cobros: p.suscripcion.cobros,
      dias_prueba: p.suscripcion.diasPrueba,
    },
    fotos: p.imagenes.map((foto) => foto.id),
  };
}

const precio = z
  .number()
  .finite()
  .min(0)
  .max(PRECIO_MAX_PESOS)
  .describe('Precio de lista en unidades de la moneda (por ejemplo 18900 o 18900.50), no en centavos.');

const camposProducto = {
  codigo: z.string().min(1).max(LARGOS.codigo).describe('Código o SKU, único en la cuenta.'),
  nombre: z.string().min(2).max(LARGOS.nombre),
  descripcion: z.string().max(LARGOS.descripcion).optional(),
  categoria: z.string().max(LARGOS.categoria).nullable().optional().describe('null la quita.'),
  moneda: z.enum(MONEDAS).optional().describe('ARS por defecto. USD se cobra a mano.'),
  precio,
  stock: z
    .number()
    .int()
    .min(0)
    .max(STOCK_MAX)
    .nullable()
    .optional()
    .describe('Unidades disponibles. null = a demanda (sin control de cantidad, requiere plazo_entrega_dias).'),
  plazo_entrega_dias: z.number().int().min(1).max(PLAZO_ENTREGA_MAX_DIAS).nullable().optional(),
  stock_minimo: z.number().int().min(0).max(STOCK_MAX).nullable().optional().describe('Por debajo se avisa al dueño.'),
  disponible: z.boolean().optional().describe('false lo pausa sin borrarlo.'),
  suscripcion: z
    .object({
      frecuencia: z.enum(FRECUENCIAS_SUSCRIPCION).describe('Cada cuánto se cobra, por ejemplo mensual.'),
      cobros: z.number().int().min(1).max(COBROS_MAX).nullable().optional().describe('Cuántos cobros se hacen. null = hasta que el cliente cancele.'),
      dias_prueba: z.number().int().min(1).max(DIAS_PRUEBA_MAX).nullable().optional().describe('Días gratis antes del primer cobro. null = ninguno.'),
    })
    .nullable()
    .optional()
    .describe(
      'Sólo en cuentas que venden servicios: una tienda de productos no puede crear suscripciones. ' +
        'Para un producto que se cobra por suscripción: precio es el de cada cobro. Sólo en pesos, sin stock, plazo de entrega, ' +
        'cuotas ni descuento, y con Mercado Pago conectado. El asistente lo muestra con su precio y le manda al cliente el ' +
        'link de Mercado Pago para contratarlo. Un cambio de precio no toca a los que ya lo contrataron. null = pago único. Reemplaza la suscripción entera.',
    ),
};

const esquemaProducto = z.object(camposProducto);
type ProductoEntrada = z.infer<typeof esquemaProducto>;

/** De lo que manda la IA al DTO de la API, para pasar por las mismas validaciones que la web. */
export function aDto(entrada: Partial<ProductoEntrada>, base?: ProductoPublico): Record<string, unknown> {
  const desdeBase = base
    ? {
        codigo: base.codigo,
        nombre: base.nombre,
        ...(base.descripcion ? { descripcion: base.descripcion } : {}),
        categoria: base.categoria,
        moneda: base.moneda,
        precioCentavos: base.precioCentavos,
        stock: base.stock,
        disponible: base.disponible,
        plazoEntregaDias: base.plazoEntregaDias,
        stockMinimo: base.stockMinimo,
      }
    : {};
  const cambios: Record<string, unknown> = {};
  if (entrada.codigo !== undefined) cambios.codigo = entrada.codigo;
  if (entrada.nombre !== undefined) cambios.nombre = entrada.nombre;
  if (entrada.descripcion !== undefined) cambios.descripcion = entrada.descripcion;
  if (entrada.categoria !== undefined) cambios.categoria = entrada.categoria;
  if (entrada.moneda !== undefined) cambios.moneda = entrada.moneda;
  if (entrada.precio !== undefined) cambios.precioCentavos = aCentavos(entrada.precio);
  if (entrada.stock !== undefined) cambios.stock = entrada.stock;
  if (entrada.plazo_entrega_dias !== undefined) cambios.plazoEntregaDias = entrada.plazo_entrega_dias;
  if (entrada.stock_minimo !== undefined) cambios.stockMinimo = entrada.stock_minimo;
  if (entrada.disponible !== undefined) cambios.disponible = entrada.disponible;
  if (entrada.suscripcion !== undefined) {
    cambios.suscripcion = entrada.suscripcion && {
      frecuencia: entrada.suscripcion.frecuencia,
      cobros: entrada.suscripcion.cobros ?? null,
      diasPrueba: entrada.suscripcion.dias_prueba ?? null,
    };
  }
  // Al pasar uno de pago único a suscripción, el stock que tenía no aplica. La moneda no se toca: en dólares se rechaza.
  const sinStock = base && entrada.suscripcion ? { stock: null, stockMinimo: null, plazoEntregaDias: null } : {};
  return { ...desdeBase, ...sinStock, ...cambios };
}

export type DependenciasHerramientas = {
  productos: ProductosService;
  imagenes: ImagenesService;
  descuentos: DescuentosService;
  cuotas: CuotasPromocionesService;
  promociones: PromocionesService;
  condiciones: CondicionesPagoService;
  envios: EnviosService;
  preguntas: PreguntasService;
  recomendaciones: RecomendacionesService;
  anuncios: AnunciosService;
  soporte: SoporteService;
  asistentes: AsistentesService;
  agentes: AgentsService;
  /** Baja una foto de una URL pública por la descarga segura de la importación (SSRF, tamaño, tipo). */
  descargarFoto: (url: string) => Promise<Buffer>;
};

const INSTRUCCIONES =
  'Herramientas para administrar una cuenta de Trato, los asistentes que atienden por WhatsApp. Ventas: productos, fotos, ' +
  'promociones, descuentos, cuotas, envíos, recomendaciones y anuncios. Perfil comercial: nombres, ' +
  'local, contacto y saludo. Soporte: prenderlo y sus tipos de ticket. ' +
  'Preguntas: lo que se le pregunta al cliente y qué asistente lo atiende según lo que conteste. ' +
  'Los precios y montos van en unidades de la moneda (no centavos). ' +
  'Las herramientas que crean, cambian o borran se hacen en el momento: lo que cambies lo usa el asistente desde el ' +
  'próximo mensaje de un cliente.';

/** De quién es el pedido: sale del token de acceso ya verificado, nunca de lo que manda la app. */
export type AccesoMcp = {
  userId: string;
  conexionId: string;
  scopes: readonly string[];
  /** Los prendidos: sin Ventas no se ofrecen las herramientas del catálogo. */
  asistentes: readonly Asistente[];
};

/**
 * El servidor MCP de una cuenta: se arma por request con el usuario ya
 * verificado, así ninguna herramienta puede tocar otra cuenta.
 */
export function construirServidor(deps: DependenciasHerramientas, acceso: AccesoMcp): McpServer {
  const servidor = new McpServer({ name: 'trato', title: 'Trato', version: '1.6.0' }, { instructions: INSTRUCCIONES });
  if (!acceso.scopes.includes('catalogo')) return servidor;
  const { userId, asistentes } = acceso;
  const vende = asistentes.includes('ventas');
  registrarAsistente(servidor, deps, userId);
  registrarSoporte(servidor, deps, userId);
  // Como en la web: las preguntas son de quien vende o de quien tiene que elegir entre varios asistentes.
  if (vende || asistentes.length > 1) registrarPreguntas(servidor, deps, userId);
  if (vende) registrarCatalogo(servidor, deps, userId);
  return servidor;
}

function registrarCatalogo(servidor: McpServer, deps: DependenciasHerramientas, userId: string): void {
  const { productos } = deps;

  servidor.registerTool(
    'listar_productos',
    {
      title: 'Listar productos',
      description: 'Lista los productos activos del catálogo, de a 50 por página. Se puede filtrar por texto o categoría.',
      inputSchema: z.object({
        busqueda: z.string().max(100).optional().describe('Texto a buscar en nombre, código o descripción.'),
        categoria: z.string().max(LARGOS.categoria).optional(),
        pagina: z.number().int().min(1).max(10_000).optional(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ busqueda, categoria, pagina }) =>
      capturar(async () => {
        const listado = await productos.listar(userId, { q: busqueda, categoria, pagina });
        return ok({
          total: listado.total,
          pagina: listado.pagina,
          por_pagina: listado.porPagina,
          productos: listado.productos.map(productoParaIA),
        });
      }),
  );

  servidor.registerTool(
    'ver_producto',
    {
      title: 'Ver un producto',
      description: 'Devuelve un producto por su id, con sus fotos (ids, la principal primero), descuento propio y cuotas.',
      inputSchema: z.object({ id: z.string().min(1).max(64) }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ id }) => capturar(async () => ok(productoParaIA(await productos.obtener(userId, id)))),
  );

  servidor.registerTool(
    'listar_categorias',
    {
      title: 'Listar categorías',
      description: 'Las categorías del catálogo con cuántos productos tiene cada una.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => capturar(async () => ok(await productos.categorias(userId))),
  );

  servidor.registerTool(
    'crear_producto',
    {
      title: 'Crear un producto',
      description:
        'Carga un producto nuevo. Con stock es por unidades; con stock null es a demanda y necesita plazo_entrega_dias; ' +
        'con suscripcion se cobra cada cierto tiempo (sólo en cuentas de servicios).',
      inputSchema: esquemaProducto,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        const dto = await dtoValido(GuardarProductoDto, aDto(entrada));
        if (typeof dto === 'string') return error(dto);
        return ok(productoParaIA(await productos.crear(userId, dto)));
      }),
  );

  servidor.registerTool(
    'crear_productos',
    {
      title: 'Crear varios productos',
      description:
        `Carga hasta ${MAX_PRODUCTOS_POR_LOTE} productos de una vez. ` +
        'Devuelve qué se creó y qué falló, uno por uno.',
      inputSchema: z.object({ productos: z.array(esquemaProducto).min(1).max(MAX_PRODUCTOS_POR_LOTE) }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        const lote = entrada.productos;
        const resultados: Array<{ codigo: string; creado: boolean; id?: string; error?: string }> = [];
        // Uno por uno: cada alta reindexa la búsqueda y un error no frena al resto.
        for (const item of lote) {
          const dto = await dtoValido(GuardarProductoDto, aDto(item));
          if (typeof dto === 'string') {
            resultados.push({ codigo: item.codigo, creado: false, error: dto });
            continue;
          }
          try {
            const creado = await productos.crear(userId, dto);
            resultados.push({ codigo: item.codigo, creado: true, id: creado.id });
          } catch (e) {
            const mensajeError = mensajeDeError(e);
            if (mensajeError === null) throw e;
            resultados.push({ codigo: item.codigo, creado: false, error: mensajeError });
          }
        }
        return ok({ creados: resultados.filter((r) => r.creado).length, resultados });
      }),
  );

  servidor.registerTool(
    'editar_producto',
    {
      title: 'Editar un producto',
      description:
        'Cambia sólo los campos que se manden; el resto queda como está. Si el producto es una suscripción, precio es el ' +
        'de cada cobro y no admite stock, dólares, cuotas ni descuento. Pasar uno de pago único a suscripción le borra el ' +
        'stock, las cuotas y el descuento.',
      inputSchema: esquemaProducto.partial().extend({ id: z.string().min(1).max(64) }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        const { id, ...cambios } = entrada;
        const actual = await productos.obtener(userId, id);
        if (!actual.activo) return error('Ese producto está dado de baja.');
        const dto = await dtoValido(GuardarProductoDto, aDto(cambios, actual));
        if (typeof dto === 'string') return error(dto);
        return ok(productoParaIA(await productos.actualizar(userId, id, dto)));
      }),
  );

  servidor.registerTool(
    'eliminar_producto',
    {
      title: 'Dar de baja un producto',
      description:
        'Da de baja un producto: deja de venderse y se borran sus fotos. Las ventas que lo nombran no cambian.',
      inputSchema: z.object({ id: z.string().min(1).max(64) }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        const actual = await productos.obtener(userId, entrada.id);
        if (!actual.activo) return error('Ese producto ya está dado de baja.');
        await productos.eliminar(userId, entrada.id);
        return ok({ eliminado: true, id: entrada.id, nombre: actual.nombre });
      }),
  );

  registrarFotos(servidor, deps, userId);
  registrarPromociones(servidor, deps, userId);
  registrarEnvios(servidor, deps, userId);
  registrarRecomendaciones(servidor, deps, userId);
  registrarAnuncios(servidor, deps, userId);
}
