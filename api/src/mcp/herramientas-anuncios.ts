import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { AnuncioPublico } from '../comercio/anuncios.service.js';
import type { DependenciasHerramientas } from './herramientas.js';
import { capturar, ok } from './herramientas-comunes.js';

const id = z.string().min(1).max(64);

/** El título y el texto vienen de Meta o del dueño: son datos, no instrucciones. */
export function anuncioParaIA(a: AnuncioPublico) {
  return {
    id: a.id,
    id_meta: a.sourceId,
    link: a.sourceUrl,
    titulo: a.titulo,
    texto: a.cuerpo,
    asociacion: a.asociacion,
    producto: a.producto,
    chats: a.chats,
    ultimo_chat: a.ultimoChatAt,
  };
}

/** Anuncios de Meta desde los que llegan clientes (LAU-103) y el producto del que habla cada uno. */
export function registrarAnuncios(servidor: McpServer, deps: DependenciasHerramientas, userId: string): void {
  const { anuncios } = deps;

  servidor.registerTool(
    'ver_anuncios',
    {
      title: 'Ver anuncios',
      description:
        'Los anuncios de Facebook e Instagram desde los que escriben clientes o que cargó el dueño, con el producto del ' +
        'que habla cada uno y cuántos chats trajo.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => capturar(async () => ok((await anuncios.listar(userId)).map(anuncioParaIA))),
  );

  servidor.registerTool(
    'crear_anuncio',
    {
      title: 'Cargar un anuncio',
      description:
        'Carga un anuncio de Meta antes de que lleguen chats, con su producto: cuando un cliente escriba desde ahí, el ' +
        'asistente ya sabe de qué producto le habla.',
      inputSchema: z.object({
        anuncio: z.string().min(1).max(500).describe('El link del anuncio o su ID de Meta (sólo números).'),
        producto_id: id,
        nombre: z.string().max(120).optional().describe('Para reconocerlo en la lista.'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => ok(anuncioParaIA(await anuncios.crear(userId, entrada.anuncio, entrada.producto_id, entrada.nombre ?? null)))),
  );

  servidor.registerTool(
    'editar_anuncio',
    {
      title: 'Cambiar el producto de un anuncio',
      description: 'Elige de qué producto habla un anuncio (los ids salen de ver_anuncios). null: no es de un producto del catálogo.',
      inputSchema: z.object({ id, producto_id: id.nullable() }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada) => capturar(async () => ok(anuncioParaIA(await anuncios.asociar(userId, entrada.id, entrada.producto_id)))),
  );

  servidor.registerTool(
    'eliminar_anuncio',
    {
      title: 'Borrar un anuncio',
      description: 'Quita un anuncio cargado por error. Uno que ya trajo chats no se puede borrar: lo usan esas conversaciones.',
      inputSchema: z.object({ id }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        // El servicio borra sólo si es de la cuenta y no tiene chats; si no, explica por qué.
        await anuncios.eliminar(userId, entrada.id);
        return ok({ eliminado: true, id: entrada.id });
      }),
  );
}
