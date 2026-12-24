/**
 * El grafo del asistente de soporte. Un solo nodo llama al modelo; los otros
 * son código:
 *
 *   START -> cargar_contexto -> conversacion --sin tool calls--> persistir -> END
 *                                  ^    |
 *                                  +- tickets
 */
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { END, START, StateGraph, type BaseCheckpointSaver } from '@langchain/langgraph';
import type { OpenRouterClient } from '../../agents/openrouter.client.js';
import { crearNodoConversacion } from '../graph/nodes/conversacion.node.js';
import { crearNodoPersistir } from '../graph/nodes/persistir.node.js';
import { crearNodoCargarContextoSoporte, type DepsContextoSoporte } from './cargar-contexto-soporte.node.js';
import { herramientasDeSoporte } from './soporte-tools.js';
import { EstadoSoporte, type ContextoSoporte, type EstadoSoporteValue } from './state.js';
import { crearNodoTickets, type DepsTickets } from './tickets.node.js';

export type DepsGrafoSoporte = DepsContextoSoporte &
  DepsTickets & {
    soporte: DepsContextoSoporte['soporte'] & DepsTickets['soporte'];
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
        herramientas: (_acciones, _esPropietario, contexto) => herramientasDeSoporte((contexto as ContextoSoporte).tipos.length > 0),
      }),
    )
    .addNode('tickets', crearNodoTickets(deps))
    .addNode('persistir', crearNodoPersistir({ prisma: deps.prisma, openRouter: deps.openRouter }))
    .addEdge(START, 'cargar_contexto')
    .addEdge('cargar_contexto', 'conversacion')
    .addConditionalEdges('conversacion', (state) => (hayToolCalls(state) ? 'tickets' : 'persistir'), ['tickets', 'persistir'])
    .addEdge('tickets', 'conversacion')
    .addEdge('persistir', END)
    .compile({ checkpointer: deps.checkpointer });
}

export type GrafoSoporte = ReturnType<typeof construirGrafoSoporte>;
