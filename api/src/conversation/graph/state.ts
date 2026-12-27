/**
 * Estado del grafo conversacional. Todo lo que no es historial de mensajes es
 * `UntrackedValue`: se recalcula en cada mensaje entrante y NO va al
 * checkpoint. Además de ahorrar espacio, eso garantiza que el refresh token de
 * Google (que viaja dentro de `contexto.agent.user`) nunca quede serializado
 * en la base del checkpointer.
 */
import type { BaseMessage } from '@langchain/core/messages';
import type { ToolCall } from '@langchain/core/messages/tool';
import { MessagesValue, StateSchema, UntrackedValue } from '@langchain/langgraph';
import { z } from 'zod';
import type { PeriodoOcupado } from '../../calendar/calendar.service.js';
import type { PreguntaPedido } from '../../comercio/preguntas-pedido.rules.js';
import type { Agent, Conversation, Turno, User } from '../../generated/prisma/client.js';
import type { Cancelacion } from '../cancelacion.js';
import type { Equipo } from '../derivacion.rules.js';
import type { TurnosGrupales } from './turnos-grupales.js';

export type AgentConUser = Agent & { user: User };

/**
 * Lo que comparten el grafo de agenda y el de ventas, y con eso lo único que
 * leen los nodos que usan los dos (`conversacion` y `persistir`).
 */
export type EstadoComun = {
  messages: BaseMessage[];
  esPropietario: boolean;
  indiceDesde: number;
  /** Primer índice de `messages` que ve el modelo (ventana-historial.ts). */
  inicioVisible: number;
  /**
   * Nota de sistema que se suma al prompt en la próxima llamada al modelo.
   * La usa el código para pedirle que corrija una respuesta; vacía,
   * no agrega nada.
   */
  correccion?: string;
  contexto: { agent: Agent; conversation: Conversation; bloqueSistema: string };
  /** Con varios asistentes prendidos (derivacion.rules.ts). Sin esto, la cuenta tiene uno solo. */
  equipo?: Equipo;
  /** La vuelta que se puede descartar si el cliente manda otro mensaje (cancelacion.ts). Sólo por WhatsApp. */
  cancelacion?: Cancelacion;
};

/** Lo que el nodo `cargar_contexto` deja listo para el resto del grafo. */
export type ContextoTurno = {
  agent: AgentConUser;
  conversation: Conversation;
  turnoActivo: Turno | null;
  /** Las clases de los turnos grupales en la ventana cargada, con sus anotados (turnos-grupales.ts). */
  grupales: TurnosGrupales;
  /** Las de «Al empezar» que faltan hacer (preguntas-inicio.ts). */
  preguntasDeInicio: PreguntaPedido[];
  /** System prompt completo: el generado por el meta-agente + reglas + agenda. */
  bloqueSistema: string;
};

/**
 * Foto de la agenda del dueño tomada UNA sola vez por mensaje entrante. La
 * consultan tanto el nodo de validación como `consultar_disponibilidad`, así
 * que una conversación entera cuesta una única llamada a freeBusy.
 */
export type SnapshotAgenda = {
  desde: Date;
  hasta: Date;
  ocupados: PeriodoOcupado[];
  /** true si Google no respondió: la agenda no se pudo leer y no hay que agendar a ciegas. */
  falla: boolean;
};

/** Una tool call que pasó la validación y le toca ejecutar al nodo `calendar`. */
export type OperacionPendiente = {
  id: string;
  nombre: string;
  args: Record<string, unknown>;
};

export const EstadoConversacion = new StateSchema({
  messages: MessagesValue,
  ownerUserId: z.string(),
  remoteJid: z.string(),
  esPropietario: z.boolean().default(false),
  contexto: new UntrackedValue<ContextoTurno>(undefined, { guard: false }),
  agenda: new UntrackedValue<SnapshotAgenda>(undefined, { guard: false }),
  pendientes: new UntrackedValue<OperacionPendiente[]>(undefined, { guard: false }),
  /**
   * Índice del primer mensaje de esta vuelta dentro de `messages`. El nodo
   * `persistir` espeja a la tabla Message sólo de acá en adelante.
   */
  indiceDesde: new UntrackedValue<number>(undefined, { guard: false }),
  /** Primer índice de `messages` que ve el modelo en esta vuelta (ventana-historial.ts). */
  inicioVisible: new UntrackedValue<number>(undefined, { guard: false }),
  /** Nota para rehacer la respuesta sin la pregunta de inicio (preguntas-inicio.ts). */
  correccion: new UntrackedValue<string>(undefined, { guard: false }),
  equipo: new UntrackedValue<Equipo>(undefined, { guard: false }),
  cancelacion: new UntrackedValue<Cancelacion>(undefined, { guard: false }),
});

export type EstadoConversacionValue = typeof EstadoConversacion.State;
export type EstadoConversacionUpdate = typeof EstadoConversacion.Update;

/** Las tool calls de un AIMessage, ya normalizadas (id siempre presente). */
export function llamadasDe(toolCalls: ToolCall[] | undefined): OperacionPendiente[] {
  return (toolCalls ?? []).map((call, indice) => ({
    id: call.id ?? `call-${indice}`,
    nombre: call.name,
    args: (call.args ?? {}) as Record<string, unknown>,
  }));
}
