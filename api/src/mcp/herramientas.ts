import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { formatearMonto, LARGOS, MONEDAS, PLAZO_ENTREGA_MAX_DIAS, PRECIO_MAX_PESOS, STOCK_MAX } from '../comercio/catalogo.rules.js';
import type { CondicionesPagoService } from '../comercio/condiciones-pago.service.js';
import type { CuotasPromocionesService } from '../comercio/cuotas-promociones.service.js';
import type { DescuentosService } from '../comercio/descuentos.service.js';
import type { ImagenesService } from '../comercio/imagenes.service.js';
import type { ProductosService } from '../comercio/productos.service.js';
import { GuardarProductoDto, type ProductoPublico } from '../comercio/productos.types.js';
import type { PromocionesService } from '../comercio/promociones.service.js';
import type { Aprobaciones } from './aprobaciones.service.js';
import { modoDeConfirmacion, type Confirmaciones } from './confirmacion.js';
import {
  aCentavos,
  capturar,
  citar,
  conPermiso,
  dtoValido,
  error,
  mensajeDeError,
  ok,
  type Permiso,
} from './herramientas-comunes.js';
import { registrarFotos } from './herramientas-fotos.js';
import { cuotasParaIA, descuentoParaIA, registrarPromociones } from './herramientas-promociones.js';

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
  return { ...desdeBase, ...cambios };
}

/** "“Taza” (TZ-1) a $ 4.500,50, 3 unidades": lo que se le muestra al dueño antes de crear. */
function describirAlta(entrada: ProductoEntrada): string {
  let existencias = `${entrada.stock} unidades`;
  if (entrada.stock === null) existencias = 'a demanda';
  else if (entrada.stock === undefined) existencias = 'sin stock cargado';
  return `${citar(entrada.nombre)} (${entrada.codigo}) a ${formatearMonto(aCentavos(entrada.precio), entrada.moneda ?? 'ARS')}, ${existencias}`;
}

/** Los cambios de una edición, dichos para el dueño: "precio: $ 100 → $ 120". */
function describirCambios(actual: ProductoPublico, cambios: Partial<ProductoEntrada>): string {
  const moneda = cambios.moneda ?? actual.moneda;
  const partes: string[] = [];
  const valor = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? 'nada' : String(v));
  if (cambios.nombre !== undefined) partes.push(`nombre: ${citar(cambios.nombre)}`);
  if (cambios.codigo !== undefined) partes.push(`código: ${actual.codigo} → ${cambios.codigo}`);
  if (cambios.precio !== undefined) {
    partes.push(`precio: ${formatearMonto(actual.precioCentavos, actual.moneda)} → ${formatearMonto(aCentavos(cambios.precio), moneda)}`);
  }
  if (cambios.moneda !== undefined) partes.push(`moneda: ${actual.moneda} → ${cambios.moneda}`);
  if (cambios.stock !== undefined) {
    partes.push(`stock: ${actual.stock ?? 'a demanda'} → ${cambios.stock ?? 'a demanda'}`);
  }
  if (cambios.categoria !== undefined) partes.push(`categoría: ${valor(actual.categoria)} → ${valor(cambios.categoria)}`);
  if (cambios.descripcion !== undefined) partes.push('descripción nueva');
  if (cambios.plazo_entrega_dias !== undefined) partes.push(`plazo de entrega: ${valor(cambios.plazo_entrega_dias)} días`);
  if (cambios.stock_minimo !== undefined) partes.push(`stock mínimo: ${valor(cambios.stock_minimo)}`);
  if (cambios.disponible !== undefined) partes.push(cambios.disponible ? 'se vuelve a vender' : 'queda pausado');
  return partes.length > 0 ? partes.join('; ') : 'sin cambios';
}

export type DependenciasHerramientas = {
  productos: ProductosService;
  imagenes: ImagenesService;
  descuentos: DescuentosService;
  cuotas: CuotasPromocionesService;
  promociones: PromocionesService;
  condiciones: CondicionesPagoService;
  confirmaciones: Confirmaciones;
  aprobaciones: Aprobaciones;
  /** Baja una foto de una URL pública por la descarga segura de la importación (SSRF, tamaño, tipo). */
  descargarFoto: (url: string) => Promise<Buffer>;
};

const INSTRUCCIONES =
  'Herramientas para administrar el catálogo de una tienda en Trato, el asistente de ventas por WhatsApp: productos, ' +
  'fotos, promociones, descuentos y cuotas. Los precios y montos van en unidades de la moneda (no centavos). ' +
  'Todo lo que crea, cambia o borra le pide confirmación al usuario desde Trato antes de hacerse: si el usuario no ' +
  'confirma, no se hace nada. Si una herramienta devuelve estado "confirmacion_pendiente", pasale el link al usuario y ' +
  'volvé a llamarla con los mismos argumentos cuando te diga que confirmó. Lo que cambies lo usa el asistente desde el ' +
  'próximo mensaje de un cliente.';

/** De quién es el pedido: sale del token de acceso ya verificado, nunca de lo que manda la app. */
export type AccesoMcp = {
  userId: string;
  conexionId: string;
  scopes: readonly string[];
  /** `client_name` que registró la app por OAuth: una de las señales para elegir cómo confirmar. */
  nombreCliente: string | null;
};

/**
 * El servidor MCP de una cuenta: se arma por request con el usuario ya
 * verificado, así ninguna herramienta puede tocar otra cuenta.
 */
export function construirServidor(deps: DependenciasHerramientas, acceso: AccesoMcp): McpServer {
  const servidor = new McpServer({ name: 'trato', title: 'Trato', version: '1.2.0' }, { instructions: INSTRUCCIONES });
  if (!acceso.scopes.includes('catalogo')) return servidor;
  const { userId, conexionId } = acceso;
  const { productos, confirmaciones, aprobaciones } = deps;
  const permiso = (ctx: Permiso['ctx']): Permiso => ({
    confirmaciones,
    aprobaciones,
    userId,
    conexionId,
    ctx,
    modo: modoDeConfirmacion(ctx, acceso.nombreCliente),
  });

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
        'Carga un producto nuevo. Con stock es por unidades; con stock null es a demanda y necesita plazo_entrega_dias. ' +
        'Le pide confirmación al usuario antes de crearlo.',
      inputSchema: esquemaProducto,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (entrada, ctx) =>
      capturar(async () => {
        const dto = await dtoValido(GuardarProductoDto, aDto(entrada));
        if (typeof dto === 'string') return error(dto);
        return conPermiso(
          permiso(ctx),
          'crear_producto',
          entrada,
          () => `¿Crear el producto ${describirAlta(entrada)}?`,
          async () => ok(productoParaIA(await productos.crear(userId, dto))),
        );
      }),
  );

  servidor.registerTool(
    'crear_productos',
    {
      title: 'Crear varios productos',
      description:
        `Carga hasta ${MAX_PRODUCTOS_POR_LOTE} productos de una vez, con una sola confirmación del usuario. ` +
        'Devuelve qué se creó y qué falló, uno por uno.',
      inputSchema: z.object({ productos: z.array(esquemaProducto).min(1).max(MAX_PRODUCTOS_POR_LOTE) }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (entrada, ctx) =>
      capturar(async () => {
        const lote = entrada.productos;
        const mensaje = () => {
          const muestra = lote.slice(0, 5).map(describirAlta).join('; ');
          const resto = lote.length > 5 ? ` y ${lote.length - 5} más` : '';
          return `¿Crear ${lote.length} producto${lote.length === 1 ? '' : 's'}? ${muestra}${resto}.`;
        };
        return conPermiso(permiso(ctx), 'crear_productos', entrada, mensaje, async () => {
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
        });
      }),
  );

  servidor.registerTool(
    'editar_producto',
    {
      title: 'Editar un producto',
      description:
        'Cambia sólo los campos que se manden; el resto queda como está. Le pide confirmación al usuario mostrándole los cambios.',
      inputSchema: esquemaProducto.partial().extend({ id: z.string().min(1).max(64) }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada, ctx) =>
      capturar(async () => {
        const { id, ...cambios } = entrada;
        const actual = await productos.obtener(userId, id);
        if (!actual.activo) return error('Ese producto está dado de baja.');
        const dto = await dtoValido(GuardarProductoDto, aDto(cambios, actual));
        if (typeof dto === 'string') return error(dto);
        return conPermiso(
          permiso(ctx),
          'editar_producto',
          entrada,
          () => `¿Cambiar ${citar(actual.nombre)} (${actual.codigo})? ${describirCambios(actual, cambios)}.`,
          async () => ok(productoParaIA(await productos.actualizar(userId, id, dto))),
        );
      }),
  );

  servidor.registerTool(
    'eliminar_producto',
    {
      title: 'Dar de baja un producto',
      description:
        'Da de baja un producto: deja de venderse y se borran sus fotos. Las ventas que lo nombran no cambian. ' +
        'Le pide confirmación al usuario antes.',
      inputSchema: z.object({ id: z.string().min(1).max(64) }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada, ctx) =>
      capturar(async () => {
        const actual = await productos.obtener(userId, entrada.id);
        if (!actual.activo) return error('Ese producto ya está dado de baja.');
        return conPermiso(
          permiso(ctx),
          'eliminar_producto',
          entrada,
          () => {
            const fotos = actual.imagenes.length;
            let borra = ` y se borran sus ${fotos} fotos`;
            if (fotos === 0) borra = '';
            else if (fotos === 1) borra = ' y se borra su foto';
            return `¿Dar de baja ${citar(actual.nombre)} (${actual.codigo})? Deja de venderse${borra}. No se puede deshacer desde acá.`;
          },
          async () => {
            await productos.eliminar(userId, entrada.id);
            return ok({ eliminado: true, id: entrada.id, nombre: actual.nombre });
          },
        );
      }),
  );

  registrarFotos(servidor, deps, userId, permiso);
  registrarPromociones(servidor, deps, userId, permiso);
  return servidor;
}
