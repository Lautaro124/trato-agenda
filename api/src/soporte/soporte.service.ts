import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { tomarChat } from '../chats/atencion.js';
import { telefonoDeJid } from '../comercio/ventas.rules.js';
import type { Prisma, Ticket } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  leerDatosTicket,
  leerTiposTicket,
  LARGOS_SOPORTE,
  normalizarTiposTicket,
  type DatoDado,
  type TipoTicket,
} from './soporte.rules.js';
import type { EstadoTicket, TicketPublico } from './soporte.types.js';

/** Los más nuevos: los de antes se ven resolviendo o reabriendo. */
const MAX_TICKETS_LISTADOS = 100;

export type TicketNuevo = { conversationId: string; tipo: TipoTicket; resumen: string; datos: DatoDado[] };

/** Los tipos de ticket de la cuenta y los tickets que abrió el asistente. Todo scopeado al usuario. */
@Injectable()
export class SoporteService {
  constructor(private readonly prisma: PrismaService) {}

  async tipos(userId: string): Promise<TipoTicket[]> {
    const fila = await this.prisma.configuracionSoporte.findUnique({ where: { userId }, select: { tipos: true } });
    return leerTiposTicket(fila?.tipos);
  }

  async guardarTipos(userId: string, entrada: unknown): Promise<TipoTicket[]> {
    const resultado = normalizarTiposTicket(entrada);
    if ('error' in resultado) throw new UnprocessableEntityException(resultado.error);
    const tipos = resultado.tipos as unknown as Prisma.InputJsonValue;
    await this.prisma.configuracionSoporte.upsert({ where: { userId }, create: { userId, tipos }, update: { tipos } });
    return resultado.tipos;
  }

  async listar(userId: string, estado: EstadoTicket): Promise<{ tickets: TicketPublico[]; abiertos: number }> {
    const [filas, abiertos] = await Promise.all([
      this.prisma.ticket.findMany({
        where: { userId, estado },
        orderBy: { createdAt: 'desc' },
        take: MAX_TICKETS_LISTADOS,
        include: { conversation: { select: { nombreCliente: true, telefono: true, remoteJid: true } } },
      }),
      this.prisma.ticket.count({ where: { userId, estado: 'abierto' } }),
    ]);
    const tickets = filas.map((fila) => {
      const { nombreCliente, telefono, remoteJid } = fila.conversation;
      const numero = telefono ?? telefonoDeJid(remoteJid);
      return {
        id: fila.id,
        conversationId: fila.conversationId,
        tipo: fila.tipoNombre,
        resumen: fila.resumen,
        datos: leerDatosTicket(fila.datos),
        estado,
        cliente: nombreCliente ?? (numero ? `+${numero}` : 'Cliente de WhatsApp'),
        creadoAt: fila.createdAt,
        resueltoAt: fila.resueltoAt,
      };
    });
    return { tickets, abiertos };
  }

  async cambiarEstado(userId: string, id: string, estado: EstadoTicket): Promise<void> {
    const { count } = await this.prisma.ticket.updateMany({
      where: { id, userId },
      data: { estado, resueltoAt: estado === 'resuelto' ? new Date() : null },
    });
    if (count === 0) throw new NotFoundException('No existe ese ticket.');
  }

  /** Los tickets sin resolver de un chat, del más viejo al más nuevo. */
  abiertosDe(conversationId: string): Promise<Ticket[]> {
    return this.prisma.ticket.findMany({ where: { conversationId, estado: 'abierto' }, orderBy: { createdAt: 'asc' } });
  }

  /**
   * Abre el ticket y, si el tipo lo pide, le pasa la charla al dueño en la
   * misma transacción: nunca queda uno sin lo otro. `pasada` dice si el chat
   * quedó en manos de una persona.
   */
  async abrir(userId: string, { conversationId, tipo, resumen, datos }: TicketNuevo): Promise<{ id: string; pasada: boolean }> {
    return this.prisma.$transaction(async (tx) => {
      const { id } = await tx.ticket.create({
        data: {
          userId,
          conversationId,
          tipoId: tipo.id,
          tipoNombre: tipo.nombre,
          resumen: resumen.trim().replace(/\s+/g, ' ').slice(0, LARGOS_SOPORTE.resumen),
          datos: datos as unknown as Prisma.InputJsonValue,
        },
        select: { id: true },
      });
      if (tipo.alCompletar !== 'pasar') return { id, pasada: false };
      await tomarChat(tx, userId, conversationId, new Date());
      return { id, pasada: true };
    });
  }
}
