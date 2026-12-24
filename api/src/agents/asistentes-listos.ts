/** Qué le falta a cada asistente prendido para poder atender (asistentes.rules.ts dice cuáles están prendidos). */
import { SOLO_PAGO_UNICO } from '../comercio/suscripcion-producto.rules.js';
import type { Agent } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { tieneReuniones } from './agente-para.js';
import { tipoAsistenteDe } from './agent-catalog.js';
import { asistentesDe, type Asistente, type ConAsistentes } from './asistentes.rules.js';

export type AgenteAEvaluar = ConAsistentes & Partial<Pick<Agent, 'tiposEvento'>>;

/** Lo que hay que pedirle a Prisma para usar `asistentesListos`. */
export const SELECT_LISTOS = { tipoAsistente: true, asistentes: true, asistentePorDefecto: true, tiposEvento: true } as const;

/** Vender necesita al menos un producto activo que se pueda vender (no una suscripción). */
export async function tieneProductos(prisma: Pick<PrismaService, 'producto'>, userId: string): Promise<boolean> {
  return (await prisma.producto.count({ where: { userId, activo: true, ...SOLO_PAGO_UNICO }, take: 1 })) > 0;
}

/** Los prendidos que ya pueden atender. Vacío = la cuenta todavía no contesta. */
export async function asistentesListos(
  prisma: Pick<PrismaService, 'producto'>,
  userId: string,
  agent: AgenteAEvaluar,
): Promise<Asistente[]> {
  const activos = asistentesDe(agent);
  const conProductos = activos.includes('ventas') && (await tieneProductos(prisma, userId));
  return activos.filter((asistente) => {
    if (asistente === 'ventas') return conProductos;
    // El de agenda principal se configuró con sus reuniones en el onboarding.
    if (asistente === 'agenda') return tipoAsistenteDe(agent) === 'agenda' || tieneReuniones({ tiposEvento: agent.tiposEvento ?? [] });
    return true;
  });
}
