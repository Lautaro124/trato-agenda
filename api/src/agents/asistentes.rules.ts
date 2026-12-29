/**
 * Los asistentes de una cuenta. Atienden todos en el mismo WhatsApp: el
 * principal (`Agent.tipoAsistente`, con el que se configuró la cuenta) y los
 * que el dueño prendió en «Tus asistentes» (`Agent.asistentes`). Cuál sigue
 * cada chat lo decide conversation/derivacion.rules.ts.
 *
 * Todo puro, y tolerante con lo que falte: las cuentas de antes no tienen
 * `asistentes` y siguen con el principal solo.
 */
import type { Agent } from '../generated/prisma/client.js';
import { tipoAsistenteDe } from './agent-catalog.js';

/** En el orden en que se muestran. */
export const ASISTENTES = ['ventas', 'soporte', 'agenda'] as const;
export type Asistente = (typeof ASISTENTES)[number];

/** Cómo se llama cada uno en el panel (web/src/lib/asistentes.ts). */
export const NOMBRE_ASISTENTE: Record<Asistente, string> = { ventas: 'Ventas', soporte: 'Soporte', agenda: 'Calendario' };

export type ConAsistentes = Pick<Agent, 'tipoAsistente'> &
  Partial<Pick<Agent, 'asistentes' | 'asistentePorDefecto' | 'rubro'>>;

/** Lo que hay que pedirle a Prisma para usar `asistentesDe` y `tieneAsistente`. */
export const SELECT_ASISTENTES = { tipoAsistente: true, asistentes: true, rubro: true } as const;

export function esAsistente(valor: unknown): valor is Asistente {
  return (ASISTENTES as readonly unknown[]).includes(valor);
}

/** Los prendidos, en el orden de ASISTENTES. Siempre hay al menos uno. */
export function asistentesDe(agent: ConAsistentes): Asistente[] {
  const elegidos = ASISTENTES.filter((asistente) => agent.asistentes?.includes(asistente));
  return elegidos.length > 0 ? elegidos : [tipoAsistenteDe(agent)];
}

export function tieneAsistente(agent: ConAsistentes | null | undefined, asistente: Asistente): boolean {
  return agent ? asistentesDe(agent).includes(asistente) : false;
}

/** Si la cuenta usa la pantalla Preguntas: vende, o tiene varios asistentes (web/src/lib/asistentes.ts). */
export function usaPreguntas(agent: ConAsistentes): boolean {
  return tieneAsistente(agent, 'ventas') || asistentesDe(agent).length > 1;
}

/** El que atiende cuando no queda claro, entre `candidatos` (por defecto, los prendidos). */
export function porDefectoDe(agent: ConAsistentes, candidatos: Asistente[] = asistentesDe(agent)): Asistente {
  const elegido = candidatos.find((asistente) => asistente === agent.asistentePorDefecto);
  const principal = candidatos.find((asistente) => asistente === tipoAsistenteDe(agent));
  return elegido ?? principal ?? candidatos[0] ?? tipoAsistenteDe(agent);
}

/** Lo elegido en «Tus asistentes», listo para guardar, o por qué no se puede. */
export function normalizarAsistentes(
  asistentes: readonly unknown[],
  porDefecto: unknown,
): { asistentes: Asistente[]; asistentePorDefecto: Asistente | null } | { error: string } {
  if (!asistentes.every(esAsistente)) return { error: 'Uno de los asistentes no existe.' };
  const elegidos = ASISTENTES.filter((asistente) => asistentes.includes(asistente));
  if (elegidos.length === 0) return { error: 'Dejá al menos un asistente prendido.' };
  if (porDefecto !== null && porDefecto !== undefined && !esAsistente(porDefecto)) return { error: 'Ese asistente no existe.' };
  // El que se acaba de apagar deja de ser el de por defecto, sin trabar el guardado.
  const vigente = elegidos.find((asistente) => asistente === porDefecto) ?? null;
  return { asistentes: elegidos, asistentePorDefecto: vigente };
}
