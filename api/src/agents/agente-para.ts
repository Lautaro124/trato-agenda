/** La fila `Agent` vista por un asistente que no es el principal de la cuenta (asistentes.rules.ts). */
import type { Agent } from '../generated/prisma/client.js';
import { configuracionVigente, tiposEventoValidos } from './actualizacion-agentes.js';
import { tipoAsistenteDe, type TipoAsistente } from './agent-catalog.js';
import { leerLocal } from './local.js';

/** El calendario no puede dar turnos sin al menos un tipo de reunión. */
export function tieneReuniones(agent: Pick<Agent, 'tiposEvento'>): boolean {
  return tiposEventoValidos(agent.tiposEvento) !== null;
}

/**
 * La fila `Agent` como la espera el grafo de `tipo`. El principal va tal cual;
 * para el otro, el system prompt y las acciones salen de la plantilla de su
 * tipo en el momento (son deterministas, no hace falta guardarlos) y el lugar
 * se lee con la forma del principal, que es la que cargó el dueño.
 */
export function agentePara<T extends Agent>(agent: T, tipo: TipoAsistente): T {
  const principal = tipoAsistenteDe(agent);
  if (principal === tipo) return agent;
  const vigente = configuracionVigente({ ...agent, tipoAsistente: tipo });
  if (!vigente.ok) throw new Error(`El asistente de ${tipo} no se puede armar: ${vigente.motivo}.`);
  const { systemPrompt, allowedActions } = vigente.data;
  return { ...agent, tipoAsistente: tipo, systemPrompt, allowedActions, local: localPara(agent, principal) };
}

/**
 * Un lugar cargado para un tipo sólo sirve para el otro si quiere decir lo
 * mismo: la casa donde se dan turnos no es un local a la calle, y no tener
 * local no quiere decir que los turnos no tengan lugar. Ahí queda sin cargar,
 * y el asistente deriva la consulta en vez de afirmar algo.
 */
function localPara(agent: Pick<Agent, 'local'>, principal: TipoAsistente): Agent['local'] {
  const local = leerLocal(agent, principal);
  if (!local?.tieneLocal || !local.direccion || local.lugar === 'casa') return null;
  return agent.local;
}
