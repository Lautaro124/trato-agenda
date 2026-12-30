import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Asistente } from '../agents/asistentes.rules.js';
import { tomarChat } from '../chats/atencion.js';
import { normalizarTexto } from './catalogo.rules.js';
import { ImagenInvalidaError, MAX_IMAGENES_POR_MENSAJE, procesarImagen, type ImagenProcesada } from './imagenes.rules.js';
import {
  imagenesDePregunta,
  imagenesUsadas,
  leerPreguntas,
  normalizarPreguntas,
  productosUsados,
  usadoEnReacciones,
  type ImagenDePregunta,
  type PreguntaPedido,
} from './preguntas-pedido.rules.js';

/** Tope de imágenes de preguntas y opciones por cuenta (aparte de las fotos de productos). */
export const MAX_IMAGENES_PREGUNTAS = 120;

/**
 * Una imagen subida y todavía sin guardar en la configuración se conserva un
 * día: alcanza para terminar de editar y no deja basura para siempre.
 */
const GRACIA_IMAGEN_SIN_USO_MS = 24 * 60 * 60 * 1000;

export type ImagenesParaEnviar = { imagenes: ImagenDePregunta[] } | { error: string };

/**
 * Las preguntas del pedido de la cuenta (LAU-100) y sus imágenes. Todo
 * scopeado al usuario: los productos y las imágenes que nombra una pregunta
 * tienen que ser suyos.
 */
@Injectable()
export class PreguntasService {
  constructor(private readonly prisma: PrismaService) {}

  async obtener(userId: string): Promise<PreguntaPedido[]> {
    const fila = await this.prisma.configuracionPreguntas.findUnique({ where: { userId }, select: { preguntas: true } });
    return leerPreguntas(fila?.preguntas);
  }

  /** Las etiquetas de chat que puede poner una respuesta. */
  etiquetas(userId: string): Promise<Array<{ id: string; nombre: string; descripcion: string | null }>> {
    return this.prisma.etiquetaChat.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, nombre: true, descripcion: true },
    });
  }

  /**
   * Reemplaza todas las preguntas. Valida la forma (normalizarPreguntas), que
   * los productos y categorías sean del catálogo de la cuenta y que las
   * imágenes y etiquetas sean suyas; después borra las imágenes que ya no usa ninguna pregunta.
   */
  async guardar(userId: string, entrada: unknown, ahora: Date = new Date()): Promise<PreguntaPedido[]> {
    const resultado = normalizarPreguntas(entrada);
    if ('error' in resultado) throw new UnprocessableEntityException(resultado.error);
    const { preguntas } = resultado;

    const productos = productosUsados(preguntas);
    if (productos.length > 0) {
      // Uno dado de baja que ya estaba en las preguntas no traba el guardado
      // (si no, ninguna se podría editar ni borrar); sí se rechaza agregarlo de nuevo.
      const yaEstaban = new Set(productosUsados(await this.obtener(userId)));
      const propios = await this.prisma.producto.findMany({ where: { userId, id: { in: productos } }, select: { id: true, activo: true } });
      const validos = propios.filter((producto) => producto.activo || yaEstaban.has(producto.id));
      if (validos.length !== productos.length) {
        throw new UnprocessableEntityException('Alguno de los productos elegidos ya no está en el catálogo. Revisá las preguntas.');
      }
    }
    const imagenes = imagenesUsadas(preguntas);
    if (imagenes.length > 0) {
      const propias = await this.prisma.imagenPregunta.count({ where: { userId, id: { in: imagenes } } });
      if (propias !== imagenes.length) {
        throw new UnprocessableEntityException('Alguna imagen ya no está. Volvé a subirla.');
      }
    }
    await this.verificarReacciones(userId, preguntas);

    await this.prisma.$transaction([
      this.prisma.configuracionPreguntas.upsert({
        where: { userId },
        create: { userId, preguntas: preguntas as unknown as Prisma.InputJsonValue },
        update: { preguntas: preguntas as unknown as Prisma.InputJsonValue },
      }),
      this.prisma.imagenPregunta.deleteMany({
        where: { userId, id: { notIn: imagenes }, createdAt: { lt: new Date(ahora.getTime() - GRACIA_IMAGEN_SIN_USO_MS) } },
      }),
    ]);
    return preguntas;
  }

  private async verificarReacciones(userId: string, preguntas: PreguntaPedido[]): Promise<void> {
    const { etiquetas, categorias } = usadoEnReacciones(preguntas);
    if (etiquetas.length > 0) {
      const propias = await this.prisma.etiquetaChat.count({ where: { userId, id: { in: etiquetas } } });
      if (propias !== etiquetas.length) {
        throw new UnprocessableEntityException('Una de las etiquetas que ponen las preguntas ya no existe. Elegí otra.');
      }
    }
    if (categorias.length > 0) {
      const filas = await this.prisma.producto.findMany({
        where: { userId, activo: true, categoria: { not: null } },
        distinct: ['categoria'],
        select: { categoria: true },
      });
      const propias = new Set(filas.map((fila) => normalizarTexto(fila.categoria ?? '')));
      const falta = categorias.find((categoria) => !propias.has(normalizarTexto(categoria)));
      if (falta) throw new UnprocessableEntityException(`Ya no hay productos en la categoría «${falta}». Elegí otra en la pregunta que la muestra.`);
    }
  }

  /** Una respuesta le pasa la charla a una persona. false si ya la atendía una. */
  pasarAPersona(userId: string, conversationId: string): Promise<boolean> {
    return tomarChat(this.prisma, userId, conversationId, new Date());
  }

  /** Una respuesta elige qué asistente sigue el chat (conversation/derivacion.rules.ts). */
  async pasarAAsistente(
    userId: string,
    conversationId: string,
    asistente: Asistente,
    filtro: { preguntaId: string; opcionId: string } | null,
  ): Promise<void> {
    await this.prisma.conversation.updateMany({
      where: { id: conversationId, userId },
      data: { asistente, asistenteAt: new Date(), ...(filtro ? { filtroElegido: filtro } : {}) },
    });
  }

  /**
   * Una respuesta le pone una etiqueta al chat, sin tocar las que tenía. La
   * etiqueta pudo borrarse después de guardar la pregunta: ahí no hace nada.
   */
  async etiquetarChat(userId: string, conversationId: string, etiquetaId: string): Promise<boolean> {
    const etiqueta = await this.prisma.etiquetaChat.findFirst({ where: { id: etiquetaId, userId }, select: { id: true } });
    if (!etiqueta) return false;
    // Tocar el chat (que tiene que ser de la cuenta) hace que la lista de Chats se entere.
    const { count } = await this.prisma.conversation.updateMany({
      where: { id: conversationId, userId },
      data: { updatedAt: new Date() },
    });
    if (count === 0) return false;
    await this.prisma.etiquetaDeChat.createMany({ data: [{ conversationId, etiquetaId }], skipDuplicates: true });
    return true;
  }

  /** Sube una imagen para una pregunta u opción; queda sin usar hasta que se guarden las preguntas. */
  async subirImagen(userId: string, archivo: Buffer, ahora: Date = new Date()): Promise<{ id: string }> {
    const imagen = await procesar(archivo);
    return this.prisma.$transaction(async (tx) => {
      // Dos subidas a la vez de la misma cuenta no pasan juntas el tope.
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
      const config = await tx.configuracionPreguntas.findUnique({ where: { userId }, select: { preguntas: true } });
      const usadas = imagenesUsadas(leerPreguntas(config?.preguntas));
      // Las que no usa nadie y ya pasaron la gracia no cuentan: se borran acá mismo.
      await tx.imagenPregunta.deleteMany({
        where: { userId, id: { notIn: usadas }, createdAt: { lt: new Date(ahora.getTime() - GRACIA_IMAGEN_SIN_USO_MS) } },
      });
      if ((await tx.imagenPregunta.count({ where: { userId } })) >= MAX_IMAGENES_PREGUNTAS) {
        throw new ConflictException(`Llegaste al máximo de ${MAX_IMAGENES_PREGUNTAS} imágenes de preguntas. Quitá alguna para subir esta.`);
      }
      const creada = await tx.imagenPregunta.create({
        data: { userId, datos: new Uint8Array(imagen.datos), bytes: imagen.bytes, ancho: imagen.ancho, alto: imagen.alto },
        select: { id: true },
      });
      return creada;
    });
  }

  async imagen(userId: string, imagenId: string): Promise<Buffer> {
    const imagen = await this.prisma.imagenPregunta.findFirst({ where: { id: imagenId, userId }, select: { datos: true } });
    if (!imagen) throw new NotFoundException('No existe esa imagen.');
    return Buffer.from(imagen.datos);
  }

  /** Para WhatsApp: los bytes, o null si no es de la cuenta. */
  async paraEnviar(userId: string, imagenId: string): Promise<Buffer | null> {
    const imagen = await this.prisma.imagenPregunta.findFirst({ where: { id: imagenId, userId }, select: { datos: true } });
    return imagen ? Buffer.from(imagen.datos) : null;
  }

  /**
   * Para el asistente: las imágenes de una pregunta en la rama que eligió el
   * cliente (`segun`), sin leer los bytes. Hasta MAX_IMAGENES_POR_MENSAJE.
   */
  async imagenesParaEnviar(userId: string, preguntaId: string, segun?: string): Promise<ImagenesParaEnviar> {
    const preguntas = await this.obtener(userId);
    const pregunta = preguntas.find((candidata) => candidata.id === preguntaId);
    if (!pregunta) return { error: `No existe la pregunta [pregunta ${preguntaId}]. Usá los ids de las preguntas que tenés.` };
    const resultado = imagenesDePregunta(pregunta, preguntas, segun);
    if ('error' in resultado) return resultado;
    return { imagenes: resultado.imagenes.slice(0, MAX_IMAGENES_POR_MENSAJE) };
  }
}

async function procesar(archivo: Buffer): Promise<ImagenProcesada> {
  try {
    return await procesarImagen(archivo);
  } catch (error) {
    if (error instanceof ImagenInvalidaError) throw new UnprocessableEntityException(error.message);
    throw error;
  }
}
