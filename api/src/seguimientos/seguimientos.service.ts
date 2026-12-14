import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { mensajeDeSeguimiento, programar, type PedidoDeSeguimiento } from './seguimiento.rules.js';

/** Hasta cuándo se le recuerda al asistente que ya mandó un seguimiento: el plazo en que se espera respuesta. */
export const ESPERA_RESPUESTA_MS = 2 * 24 * 60 * 60 * 1000;

export type ResultadoProgramar =
  | { ok: true; programadoPara: Date; reemplazo: boolean }
  | { ok: false; motivo: string };

/** Lo que el asistente tiene que saber de los seguimientos de un chat. */
export type SeguimientosDelChat = {
  /** El que espera salir, si hay. */
  programado: { programadoPara: Date } | null;
  /** El último que salió dentro de ESPERA_RESPUESTA_MS, con lo que se le dijo al cliente. */
  enviado: { enviadoAt: Date; texto: string } | null;
};

/** Prefijo de la clave del mensaje del seguimiento en el historial del chat. */
export function claveDelMensaje(seguimientoId: string): string {
  return `seguimiento:${seguimientoId}`;
}

/**
 * Los seguimientos de compras postergadas, del lado de la base: los programa
 * y los cancela el asistente de ventas. Mandarlos es de EnvioSeguimientos
 * (whatsapp/cloud/), que corre aparte para no atar este módulo a WhatsApp.
 */
@Injectable()
export class SeguimientosService {
  constructor(private readonly prisma: PrismaService) {}

  /** Si la cuenta activó una plantilla de seguimiento: sin ella no se ofrece escribirle al cliente más tarde. */
  async activo(userId: string): Promise<boolean> {
    const cuenta = await this.prisma.cuentaWhatsappCloud.findUnique({ where: { userId }, select: { plantillaSeguimiento: true } });
    return Boolean(cuenta?.plantillaSeguimiento);
  }

  /**
   * Programa el seguimiento de un chat. Si ya había uno esperando, lo
   * reemplaza: un cliente recibe a lo sumo uno por vez.
   */
  async programar(
    userId: string,
    conversationId: string,
    pedido: PedidoDeSeguimiento & { mensaje: string },
    ahora: Date = new Date(),
  ): Promise<ResultadoProgramar> {
    const frase = mensajeDeSeguimiento(pedido.mensaje);
    if (!frase.ok) return frase;
    const cuando = programar(pedido, ahora);
    if (!cuando.ok) return cuando;
    if (!(await this.activo(userId))) {
      return { ok: false, motivo: 'El negocio no tiene activados los seguimientos: no le prometas escribirle.' };
    }
    const reemplazados = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.seguimientoVenta.updateMany({
        where: { userId, conversationId, estado: 'programado' },
        data: { estado: 'cancelado', motivo: 'reemplazado', mensaje: '' },
      });
      await tx.seguimientoVenta.create({
        data: {
          userId,
          conversationId,
          programadoPara: cuando.programadoPara,
          origen: cuando.origen,
          mensaje: frase.mensaje,
        },
      });
      return count;
    });
    return { ok: true, programadoPara: cuando.programadoPara, reemplazo: reemplazados > 0 };
  }

  /** Cancela el que esté esperando. true si había uno. */
  async cancelar(userId: string, conversationId: string, motivo = 'cancelado_por_asistente'): Promise<boolean> {
    const { count } = await this.prisma.seguimientoVenta.updateMany({
      where: { userId, conversationId, estado: 'programado' },
      data: { estado: 'cancelado', motivo, mensaje: '' },
    });
    return count > 0;
  }

  async delChat(userId: string, conversationId: string, ahora: Date = new Date()): Promise<SeguimientosDelChat> {
    const [programado, enviado] = await Promise.all([
      this.prisma.seguimientoVenta.findFirst({
        where: { userId, conversationId, estado: 'programado' },
        select: { programadoPara: true },
        orderBy: { programadoPara: 'asc' },
      }),
      this.prisma.seguimientoVenta.findFirst({
        where: {
          userId,
          conversationId,
          estado: { in: ['aceptado', 'entregado'] },
          enviadoAt: { gte: new Date(ahora.getTime() - ESPERA_RESPUESTA_MS) },
        },
        select: { id: true, enviadoAt: true },
        orderBy: { enviadoAt: 'desc' },
      }),
    ]);
    if (!enviado?.enviadoAt) return { programado, enviado: null };
    const mensaje = await this.prisma.message.findUnique({
      where: { conversationId_clave: { conversationId, clave: claveDelMensaje(enviado.id) } },
      select: { content: true },
    });
    const texto = (mensaje?.content as { content?: unknown } | null)?.content;
    return {
      programado,
      enviado: typeof texto === 'string' ? { enviadoAt: enviado.enviadoAt, texto } : null,
    };
  }
}
