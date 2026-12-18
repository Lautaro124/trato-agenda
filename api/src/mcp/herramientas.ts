import { HttpException } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/server';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { z } from 'zod';
import { LARGOS, MONEDAS, PLAZO_ENTREGA_MAX_DIAS, PRECIO_MAX_PESOS, STOCK_MAX } from '../comercio/catalogo.rules.js';
import type { ProductosService } from '../comercio/productos.service.js';
import { GuardarProductoDto, type ProductoPublico } from '../comercio/productos.types.js';

/** Cuántos productos acepta una sola llamada a `crear_productos`. */
export const MAX_PRODUCTOS_POR_LOTE = 50;

type Resultado = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };

/** Lo que ve la IA de un producto: precios en unidades de la moneda, sin ids de fotos. */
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
    descuento_aplicado: p.descuentoAplicado !== null,
    stock: p.stock,
    a_demanda: p.stock === null,
    plazo_entrega_dias: p.plazoEntregaDias,
    stock_minimo: p.stockMinimo,
    disponible: p.disponible,
    fotos: p.imagenes.length,
  };
}

function ok(datos: unknown): Resultado {
  return { content: [{ type: 'text', text: JSON.stringify(datos) }] };
}

function error(mensaje: string): Resultado {
  return { content: [{ type: 'text', text: mensaje }], isError: true };
}

/**
 * Los errores de negocio de los servicios (HttpException con mensajes en
 * español, pensados para el dueño) vuelven a la IA como resultado con error:
 * así se los puede explicar. Cualquier otro error sube y lo maneja el SDK.
 */
export function mensajeDeError(e: unknown): string | null {
  if (!(e instanceof HttpException)) return null;
  const respuesta = e.getResponse();
  if (typeof respuesta === 'string') return respuesta;
  const mensaje = (respuesta as { message?: unknown }).message;
  if (Array.isArray(mensaje)) return mensaje.join('. ');
  return typeof mensaje === 'string' ? mensaje : e.message;
}

async function capturar(accion: () => Promise<Resultado>): Promise<Resultado> {
  try {
    return await accion();
  } catch (e) {
    const mensaje = mensajeDeError(e);
    if (mensaje === null) throw e;
    return error(mensaje);
  }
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
  if (entrada.precio !== undefined) cambios.precioCentavos = Math.round(entrada.precio * 100);
  if (entrada.stock !== undefined) cambios.stock = entrada.stock;
  if (entrada.plazo_entrega_dias !== undefined) cambios.plazoEntregaDias = entrada.plazo_entrega_dias;
  if (entrada.stock_minimo !== undefined) cambios.stockMinimo = entrada.stock_minimo;
  if (entrada.disponible !== undefined) cambios.disponible = entrada.disponible;
  return { ...desdeBase, ...cambios };
}

async function dtoValido(datos: Record<string, unknown>): Promise<GuardarProductoDto | string> {
  const dto = plainToInstance(GuardarProductoDto, datos);
  const errores = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
  if (errores.length === 0) return dto;
  return errores.flatMap((e) => Object.values(e.constraints ?? {})).join('. ');
}

export type DependenciasHerramientas = { productos: ProductosService };

/**
 * El servidor MCP de una cuenta: se arma por request con el usuario ya
 * verificado, así ninguna herramienta puede tocar otra cuenta.
 */
export function construirServidor(deps: DependenciasHerramientas, userId: string, scopes: readonly string[]): McpServer {
  const servidor = new McpServer(
    { name: 'trato', title: 'Trato', version: '1.0.0' },
    {
      instructions:
        'Herramientas para administrar el catálogo de una tienda en Trato, el asistente de ventas por WhatsApp. ' +
        'Los precios van en unidades de la moneda (no centavos). Antes de borrar o de cambiar muchos productos, ' +
        'confirmá con el usuario. Lo que cambies lo usa el asistente desde el próximo mensaje de un cliente.',
    },
  );
  if (!scopes.includes('catalogo')) return servidor;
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
      description: 'Devuelve un producto por su id.',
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
        'Carga un producto nuevo. Con stock es por unidades; con stock null es a demanda y necesita plazo_entrega_dias.',
      inputSchema: esquemaProducto,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        const dto = await dtoValido(aDto(entrada));
        if (typeof dto === 'string') return error(dto);
        return ok(productoParaIA(await productos.crear(userId, dto)));
      }),
  );

  servidor.registerTool(
    'crear_productos',
    {
      title: 'Crear varios productos',
      description: `Carga hasta ${MAX_PRODUCTOS_POR_LOTE} productos de una vez. Devuelve qué se creó y qué falló, uno por uno.`,
      inputSchema: z.object({ productos: z.array(esquemaProducto).min(1).max(MAX_PRODUCTOS_POR_LOTE) }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    ({ productos: lote }) =>
      capturar(async () => {
        const resultados: Array<{ codigo: string; creado: boolean; id?: string; error?: string }> = [];
        // Uno por uno: cada alta reindexa la búsqueda y un error no frena al resto.
        for (const entrada of lote) {
          const dto = await dtoValido(aDto(entrada));
          if (typeof dto === 'string') {
            resultados.push({ codigo: entrada.codigo, creado: false, error: dto });
            continue;
          }
          try {
            const creado = await productos.crear(userId, dto);
            resultados.push({ codigo: entrada.codigo, creado: true, id: creado.id });
          } catch (e) {
            const mensaje = mensajeDeError(e);
            if (mensaje === null) throw e;
            resultados.push({ codigo: entrada.codigo, creado: false, error: mensaje });
          }
        }
        return ok({ creados: resultados.filter((r) => r.creado).length, resultados });
      }),
  );

  servidor.registerTool(
    'editar_producto',
    {
      title: 'Editar un producto',
      description: 'Cambia sólo los campos que se manden; el resto queda como está.',
      inputSchema: esquemaProducto.partial().extend({ id: z.string().min(1).max(64) }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ id, ...cambios }) =>
      capturar(async () => {
        const actual = await productos.obtener(userId, id);
        if (!actual.activo) return error('Ese producto está dado de baja.');
        const dto = await dtoValido(aDto(cambios, actual));
        if (typeof dto === 'string') return error(dto);
        return ok(productoParaIA(await productos.actualizar(userId, id, dto)));
      }),
  );

  servidor.registerTool(
    'eliminar_producto',
    {
      title: 'Eliminar un producto',
      description:
        'Da de baja un producto: deja de venderse y se borran sus fotos. Las ventas que lo nombran no cambian. Confirmalo con el usuario antes.',
      inputSchema: z.object({ id: z.string().min(1).max(64) }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ id }) =>
      capturar(async () => {
        const actual = await productos.obtener(userId, id);
        await productos.eliminar(userId, id);
        return ok({ eliminado: true, id, nombre: actual.nombre });
      }),
  );

  return servidor;
}
