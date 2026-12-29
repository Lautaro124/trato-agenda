import { ArrayMaxSize, IsArray, IsIn, IsObject } from 'class-validator';
import { MAX_TIPOS_TICKET, type DatoDado } from './soporte.rules.js';

export const ESTADOS_TICKET = ['abierto', 'resuelto'] as const;
export type EstadoTicket = (typeof ESTADOS_TICKET)[number];

export class GuardarTiposTicketDto {
  /** La forma de cada uno la valida normalizarTiposTicket (soporte.rules.ts). */
  @IsArray()
  @ArrayMaxSize(MAX_TIPOS_TICKET)
  @IsObject({ each: true })
  tipos!: Array<Record<string, unknown>>;
}

export class ListarTicketsDto {
  @IsIn(ESTADOS_TICKET)
  estado: EstadoTicket = 'abierto';
}

export class CambiarEstadoTicketDto {
  @IsIn(ESTADOS_TICKET)
  estado!: EstadoTicket;
}

/** Un ticket como lo ve el dueño. */
export type TicketPublico = {
  id: string;
  conversationId: string;
  tipo: string;
  /** El producto del problema, con su nombre de hoy, o null si no se reconoció ninguno. */
  producto: string | null;
  resumen: string;
  datos: DatoDado[];
  estado: EstadoTicket;
  cliente: string;
  /** Si el chat lo contesta el asistente (true) o una persona (false, LAU-81). */
  atiendeAsistente: boolean;
  /** Quién escribió el último mensaje del chat: el cliente, el negocio (asistente o persona), o null sin mensajes. */
  ultimoDe: 'cliente' | 'negocio' | null;
  creadoAt: Date;
  resueltoAt: Date | null;
};
