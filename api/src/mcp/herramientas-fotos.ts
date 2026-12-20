import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { MAX_BYTES_SUBIDA, MAX_IMAGENES_POR_PRODUCTO } from '../comercio/imagenes.rules.js';
import type { FotoDeProducto } from '../comercio/imagenes.service.js';
import type { ProductoPublico } from '../comercio/productos.types.js';
import type { DependenciasHerramientas } from './herramientas.js';
import { capturar, citar, conPermiso, error, ErrorParaIA, ok, type Permiso } from './herramientas-comunes.js';

/**
 * Largo máximo del base64 de una foto (unos 65 KB de imagen). `/mcp` usa el
 * límite de cuerpo JSON por defecto (100 KB), que se aplica antes de verificar
 * el token: no se agranda para no abrirle a cualquiera cuerpos de megas. Las
 * fotos más grandes entran por `url`.
 */
export const LARGO_MAX_BASE64 = 90_000;

const PREFIJO_DATA = /^data:image\/(?:jpeg|jpg|png|webp);base64,/i;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

const id = z.string().min(1).max(64);

const origen = {
  url: z
    .string()
    .max(2000)
    .optional()
    .describe('Link público (https) a la foto: JPEG, PNG o WebP de hasta 2 MB. Se baja recién después de que el usuario confirme.'),
  imagen_base64: z
    .string()
    .max(LARGO_MAX_BASE64)
    .optional()
    .describe('La foto en base64 (JPEG, PNG o WebP, hasta unos 65 KB); para fotos más grandes usá url. Mandá url o imagen_base64, no las dos.'),
};

type Origen = { url?: string; imagen_base64?: string };

/** Revisa que venga una sola fuente y la describe para el dueño, sin bajar ni decodificar nada todavía. */
function revisarOrigen(entrada: Origen): { descripcion: string } | { error: string } {
  const { url, imagen_base64: base64 } = entrada;
  if ((url === undefined) === (base64 === undefined)) return { error: 'Mandá la foto por url o por imagen_base64 (una de las dos).' };
  if (url !== undefined) {
    let host: string;
    try {
      const parseada = new URL(url);
      if (parseada.protocol !== 'https:' && parseada.protocol !== 'http:') return { error: 'El link de la foto tiene que ser https.' };
      host = parseada.hostname;
    } catch {
      return { error: 'El link de la foto no es válido.' };
    }
    return { descripcion: `bajada de ${host}` };
  }
  const limpio = (base64 as string).replace(PREFIJO_DATA, '').replace(/\s+/g, '');
  if (!BASE64.test(limpio)) return { error: 'imagen_base64 no es base64 válido.' };
  const kb = Math.max(1, Math.round((limpio.length * 3) / 4 / 1024));
  return { descripcion: `que mandó la app de IA (${kb} KB)` };
}

/** Los bytes de la foto, recién después de la confirmación. La validación de la imagen la hace ImagenesService. */
async function bytesDe(entrada: Origen, deps: DependenciasHerramientas): Promise<Buffer> {
  if (entrada.url !== undefined) return deps.descargarFoto(entrada.url);
  const bytes = Buffer.from((entrada.imagen_base64 as string).replace(PREFIJO_DATA, '').replace(/\s+/g, ''), 'base64');
  if (bytes.length === 0) throw new ErrorParaIA('La foto vino vacía.');
  if (bytes.length > MAX_BYTES_SUBIDA) throw new ErrorParaIA('La foto pesa más de 2 MB.');
  return bytes;
}

function fotosParaIA(productoId: string, fotos: FotoDeProducto[]) {
  return { producto_id: productoId, fotos: fotos.map((foto, indice) => ({ id: foto.id, principal: indice === 0 })) };
}

/** El lugar de una foto, dicho para el dueño: "la principal", "la foto 2". */
function lugarDe(producto: ProductoPublico, fotoId: string): string | null {
  const indice = producto.imagenes.findIndex((foto) => foto.id === fotoId);
  if (indice === -1) return null;
  return indice === 0 ? 'la foto principal' : `la foto ${indice + 1}`;
}

/** Fotos de los productos: ver, agregar, reemplazar, elegir la principal y quitar. */
export function registrarFotos(
  servidor: McpServer,
  deps: DependenciasHerramientas,
  userId: string,
  permiso: (ctx: Permiso['ctx']) => Permiso,
): void {
  const { productos, imagenes } = deps;

  /** Un producto activo de la cuenta; los servicios vuelven a chequearlo al escribir. */
  async function productoActivo(productoId: string): Promise<ProductoPublico> {
    const producto = await productos.obtener(userId, productoId);
    if (!producto.activo) throw new ErrorParaIA('Ese producto está dado de baja.');
    return producto;
  }

  servidor.registerTool(
    'ver_foto',
    {
      title: 'Ver una foto de un producto',
      description: 'Devuelve una foto de un producto (la principal si no se manda foto_id). Los ids salen de ver_producto.',
      inputSchema: z.object({ producto_id: id, foto_id: id.optional() }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ producto_id: productoId, foto_id: fotoId }) =>
      capturar(async () => {
        const datos = await imagenes.obtener(userId, productoId, fotoId);
        return { content: [{ type: 'image' as const, data: datos.toString('base64'), mimeType: 'image/jpeg' }] };
      }),
  );

  servidor.registerTool(
    'agregar_foto',
    {
      title: 'Agregar una foto a un producto',
      description:
        `Suma una foto al final (si el producto no tenía, queda como la principal). Hasta ${MAX_IMAGENES_POR_PRODUCTO} por ` +
        'producto y 100 por cuenta. Se re-codifica como JPEG sin metadatos. Le pide confirmación al usuario antes.',
      inputSchema: z.object({ producto_id: id, ...origen }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    (entrada, ctx) =>
      capturar(async () => {
        const revision = revisarOrigen(entrada);
        if ('error' in revision) return error(revision.error);
        const producto = await productoActivo(entrada.producto_id);
        if (producto.imagenes.length >= MAX_IMAGENES_POR_PRODUCTO) {
          return error(`${producto.nombre} ya tiene ${MAX_IMAGENES_POR_PRODUCTO} fotos: quitá una antes de agregar otra.`);
        }
        return conPermiso(
          permiso(ctx),
          'agregar_foto',
          entrada,
          () => `¿Agregarle a ${citar(producto.nombre)} una foto ${revision.descripcion}? El asistente se la puede mandar a tus clientes.`,
          async () => ok(fotosParaIA(producto.id, await imagenes.agregar(userId, producto.id, await bytesDe(entrada, deps)))),
        );
      }),
  );

  servidor.registerTool(
    'reemplazar_foto',
    {
      title: 'Reemplazar una foto de un producto',
      description: 'Cambia una foto por otra sin moverla de lugar. Le pide confirmación al usuario antes.',
      inputSchema: z.object({ producto_id: id, foto_id: id, ...origen }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    (entrada, ctx) =>
      capturar(async () => {
        const revision = revisarOrigen(entrada);
        if ('error' in revision) return error(revision.error);
        const producto = await productoActivo(entrada.producto_id);
        const lugar = lugarDe(producto, entrada.foto_id);
        if (!lugar) return error('Esa foto no existe en ese producto.');
        return conPermiso(
          permiso(ctx),
          'reemplazar_foto',
          entrada,
          () => `¿Reemplazar ${lugar} de ${citar(producto.nombre)} por una foto ${revision.descripcion}? La anterior se borra.`,
          async () =>
            ok(fotosParaIA(producto.id, await imagenes.reemplazar(userId, producto.id, entrada.foto_id, await bytesDe(entrada, deps)))),
        );
      }),
  );

  servidor.registerTool(
    'elegir_foto_principal',
    {
      title: 'Elegir la foto principal',
      description: 'Pasa una foto al primer lugar: es la que el asistente manda primero. Le pide confirmación al usuario antes.',
      inputSchema: z.object({ producto_id: id, foto_id: id }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (entrada, ctx) =>
      capturar(async () => {
        const producto = await productoActivo(entrada.producto_id);
        const lugar = lugarDe(producto, entrada.foto_id);
        if (!lugar) return error('Esa foto no existe en ese producto.');
        return conPermiso(
          permiso(ctx),
          'elegir_foto_principal',
          entrada,
          () => `¿Usar ${lugar} de ${citar(producto.nombre)} como foto principal?`,
          async () => ok(fotosParaIA(producto.id, await imagenes.hacerPrincipal(userId, producto.id, entrada.foto_id))),
        );
      }),
  );

  servidor.registerTool(
    'quitar_foto',
    {
      title: 'Quitar una foto de un producto',
      description: 'Borra una foto; si era la principal, la siguiente pasa a serlo. Le pide confirmación al usuario antes.',
      inputSchema: z.object({ producto_id: id, foto_id: id }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada, ctx) =>
      capturar(async () => {
        const producto = await productoActivo(entrada.producto_id);
        const lugar = lugarDe(producto, entrada.foto_id);
        if (!lugar) return error('Esa foto no existe en ese producto.');
        return conPermiso(
          permiso(ctx),
          'quitar_foto',
          entrada,
          () => `¿Borrar ${lugar} de ${citar(producto.nombre)}? No se puede deshacer.`,
          async () => ok(fotosParaIA(producto.id, await imagenes.quitar(userId, producto.id, entrada.foto_id))),
        );
      }),
  );
}
