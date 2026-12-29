/**
 * El grafo del asistente de soporte. Un solo nodo llama al modelo; los otros
 * son código:
 *
 *   START -> cargar_contexto -> conversacion --sin tool calls--> verificar_inicio -> persistir -> END
 *                                  ^    |
 *                                  +- tickets
 *
 * `verificar_inicio` vuelve una vez a `conversacion` si falta la pregunta de «Al empezar».
 */
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { END, START, StateGraph, type BaseCheckpointSaver } from '@langchain/langgraph';
import type { OpenRouterClient } from '../../agents/openrouter.client.js';
import { crearNodoConversacion } from '../graph/nodes/conversacion.node.js';
import { crearNodoPersistir } from '../graph/nodes/persistir.node.js';
import { despuesDeVerificar, verificarPreguntasDeInicio } from '../graph/preguntas-inicio.js';
import { crearNodoCargarContextoSoporte, type DepsContextoSoporte } from './cargar-contexto-soporte.node.js';
import { herramientasDeSoporte } from './soporte-tools.js';
import { EstadoSoporte, type ContextoSoporte, type EstadoSoporteValue } from './state.js';
import { crearNodoTickets, type DepsTickets } from './tickets.node.js';

export type DepsGrafoSoporte = DepsContextoSoporte &
  DepsTickets & {
    soporte: DepsContextoSoporte['soporte'] & DepsTickets['soporte'];
    suscripciones?: DepsContextoSoporte['suscripciones'] & DepsTickets['suscripciones'];
    openRouter: OpenRouterClient;
    llm: BaseChatModel;
    checkpointer?: BaseCheckpointSaver;
  };

function hayToolCalls(state: EstadoSoporteValue): boolean {
  const ultimo = state.messages.at(-1);
  if (!ultimo || ultimo.getType() !== 'ai') return false;
  return ((ultimo as { tool_calls?: unknown[] }).tool_calls ?? []).length > 0;
}

export function construirGrafoSoporte(deps: DepsGrafoSoporte) {
  return new StateGraph(EstadoSoporte)
    .addNode('cargar_contexto', crearNodoCargarContextoSoporte(deps))
    .addNode(
      'conversacion',
      crearNodoConversacion({
        llm: deps.llm,
        herramientas: (_acciones, _esPropietario, contexto) => {
          const { tipos, suscripciones, retencionActiva } = contexto as ContextoSoporte;
          return herramientasDeSoporte(tipos.length > 0, suscripciones.length > 0, retencionActiva === true);
        },
      }),
    )
    .addNode('tickets', crearNodoTickets(deps))
    .addNode('verificar_inicio', verificarPreguntasDeInicio)
    .addNode('persistir', crearNodoPersistir({ prisma: deps.prisma, openRouter: deps.openRouter }))
    .addEdge(START, 'cargar_contexto')
    .addEdge('cargar_contexto', 'conversacion')
    .addConditionalEdges('conversacion', (state) => (hayToolCalls(state) ? 'tickets' : 'verificar_inicio'), ['tickets', 'verificar_inicio'])
    .addConditionalEdges('verificar_inicio', despuesDeVerificar, ['conversacion', 'persistir'])
    .addEdge('tickets', 'conversacion')
    .addEdge('persistir', END)
    .compile({ checkpointer: deps.checkpointer });
}

export type GrafoSoporte = ReturnType<typeof construirGrafoSoporte>;
