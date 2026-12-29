/** Estado del grafo de soporte. Mismo criterio que los otros dos: lo que no es historial se recalcula y no va al checkpoint. */
import { MessagesValue, StateSchema, UntrackedValue } from '@langchain/langgraph';
import { z } from 'zod';
import type { PreguntaPedido } from '../../comercio/preguntas-pedido.rules.js';
import type { SuscripcionConCobros } from '../../comercio/suscripciones-clientes.service.js';
import type { Conversation, Ticket } from '../../generated/prisma/client.js';
import type { TipoTicket } from '../../soporte/soporte.rules.js';
import type { Cancelacion } from '../cancelacion.js';
import type { Equipo } from '../derivacion.rules.js';
import type { AgentConUser } from '../graph/state.js';

export type ContextoSoporte = {
  agent: AgentConUser;
  conversation: Conversation;
  bloqueSistema: string;
  tipos: TipoTicket[];
  /** Las de «Al empezar» que faltan hacer (graph/preguntas-inicio.ts). */
  preguntasDeInicio: PreguntaPedido[];
  /** Los tickets sin resolver de este chat. */
  abiertos: Ticket[];
  /** Las de este cliente que todavía pueden cobrar. */
  suscripciones: SuscripcionConCobros[];
  /** La cuenta negocia antes de dar de baja y el cliente tiene alguna activa: se ofrecen las de retención. */
  retencionActiva?: boolean;
};

export const EstadoSoporte = new StateSchema({
  messages: MessagesValue,
  ownerUserId: z.string(),
  remoteJid: z.string(),
  esPropietario: z.boolean().default(false),
  contexto: new UntrackedValue<ContextoSoporte>(undefined, { guard: false }),
  indiceDesde: new UntrackedValue<number>(undefined, { guard: false }),
  inicioVisible: new UntrackedValue<number>(undefined, { guard: false }),
  /** Nota para rehacer la respuesta sin la pregunta de inicio. */
  correccion: new UntrackedValue<string>(undefined, { guard: false }),
  equipo: new UntrackedValue<Equipo>(undefined, { guard: false }),
  cancelacion: new UntrackedValue<Cancelacion>(undefined, { guard: false }),
});

export type EstadoSoporteValue = typeof EstadoSoporte.State;
export type EstadoSoporteUpdate = typeof EstadoSoporte.Update;
