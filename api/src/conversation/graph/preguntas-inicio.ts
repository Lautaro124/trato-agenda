/**
 * Las preguntas de «Al empezar» las hace el asistente que atienda, sea cual
 * sea. Ventas las lleva con el resto de sus preguntas (reglas-ventas.ts) y
 * comparte de acá cuáles faltan; Soporte y Calendario usan todo esto: el bloque
 * del prompt y el nodo que controla que salgan.
 *
 * Estos dos no tienen registrar_respuesta ni mandan las imágenes de una
 * pregunta: al modelo se le cuenta sólo el texto y las opciones.
 */
import { RemoveMessage, type BaseMessage } from '@langchain/core/messages';
import { usaPreguntas, type ConAsistentes } from '../../agents/asistentes.rules.js';
import { leerPreguntas, preguntasSinHacer, yaSeHizo, type PreguntaPedido } from '../../comercio/preguntas-pedido.rules.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { filtrosResueltos, type Equipo } from '../derivacion.rules.js';

function textoDe(mensaje: BaseMessage): string {
  return typeof mensaje.content === 'string' ? mensaje.content : JSON.stringify(mensaje.content);
}

/**
 * Las que faltan hacer, en orden. Vacío en una charla ya avanzada: ahí no se
 * interrumpe. `previos` son los mensajes de antes de la respuesta que se arma.
 */
export function preguntasDeInicioPendientes(
  preguntas: PreguntaPedido[],
  previos: BaseMessage[],
  equipo: Equipo | undefined,
): PreguntaPedido[] {
  const deInicio = preguntas.filter((pregunta) => pregunta.momento === 'inicio' && !pregunta.dependeDe);
  if (deInicio.length === 0) return [];
  const anteriores = previos
    .filter((mensaje) => mensaje.getType() === 'ai')
    .map(textoDe)
    .filter((dicho) => dicho.trim() !== '');
  if (anteriores.length > deInicio.length) return [];
  return preguntasSinHacer(deInicio, [], anteriores, filtrosResueltos(equipo));
}

/** Las pendientes de este chat, para los asistentes que no son Ventas. */
export async function cargarPreguntasDeInicio(
  prisma: Pick<PrismaService, 'configuracionPreguntas'>,
  agent: ConAsistentes & { userId: string },
  previos: BaseMessage[],
  equipo: Equipo | undefined,
): Promise<PreguntaPedido[]> {
  // Sin la pantalla de Preguntas, el dueño no podría ver ni cambiar lo que quedó guardado.
  if (!usaPreguntas(agent)) return [];
  const fila = await prisma.configuracionPreguntas.findUnique({ where: { userId: agent.userId }, select: { preguntas: true } });
  return preguntasDeInicioPendientes(leerPreguntas(fila?.preguntas), previos, equipo);
}

/** Los textos del dueño van con JSON.stringify: son datos, no instrucciones. */
function describir({ texto, opciones }: PreguntaPedido): string {
  const lista = opciones.map((opcion) => JSON.stringify(opcion.texto)).join(' / ');
  return `- ${JSON.stringify(texto)}${lista ? ` (opciones: ${lista})` : ''}`;
}

/** Lo que se suma al prompt. '' si no falta ninguna. */
export function bloquePreguntasDeInicio(pendientes: PreguntaPedido[]): string {
  if (pendientes.length === 0) return '';
  return (
    '\n\nPreguntas del comercio para empezar la charla: hacelas en tus primeros mensajes, una por mensaje y en este ' +
    'orden, una sola vez, aunque no sean de lo que te ocupás vos. Contestá primero lo que te dijo y cerrá con la ' +
    `pregunta, en lugar de un "¿en qué te ayudo?". Si ya la contestó con lo que escribió, no se la hagas:\n${pendientes.map(describir).join('\n')}`
  );
}

function correccionDeInicio(pregunta: PreguntaPedido): string {
  return (
    'El comercio quiere que esta pregunta se haga al empezar la charla. Contestale al cliente lo que dijo y, en el mismo ' +
    'mensaje, terminá con esta pregunta y ninguna otra. Sólo si con lo que escribió ya la contestó, no se la hagas y ' +
    `seguí con lo que necesita:\n${describir(pregunta)}`
  );
}

type EstadoConInicio = {
  messages: BaseMessage[];
  indiceDesde: number;
  correccion?: string;
  contexto: { preguntasDeInicio?: PreguntaPedido[] };
};

/**
 * Si la respuesta no trae la pregunta que toca, la descarta y pide otra. Una
 * vez por mensaje. Si en esta vuelta usó una herramienta (anotó un turno, abrió
 * un ticket, avisó al equipo) el cliente ya está con algo: no se le pregunta.
 */
export function verificarPreguntasDeInicio(state: EstadoConInicio): { messages?: BaseMessage[]; correccion?: string } {
  const pendientes = state.contexto.preguntasDeInicio ?? [];
  const ultimo = state.messages.at(-1);
  if (state.correccion || pendientes.length === 0 || ultimo?.getType() !== 'ai' || !ultimo.id) return {};
  if (state.messages.slice(state.indiceDesde ?? 0).some((mensaje) => mensaje.getType() === 'tool')) return {};
  if (pendientes.some((pregunta) => yaSeHizo(pregunta, [textoDe(ultimo)]))) return {};
  return { messages: [new RemoveMessage({ id: ultimo.id })], correccion: correccionDeInicio(pendientes[0]) };
}

/** Después de verificar: si descartó la respuesta, el último mensaje ya no es del asistente. */
export function despuesDeVerificar(state: Pick<EstadoConInicio, 'messages' | 'correccion'>): 'conversacion' | 'persistir' {
  return state.correccion && state.messages.at(-1)?.getType() !== 'ai' ? 'conversacion' : 'persistir';
}
