/** Qué le falta a cada asistente prendido para poder atender (asistentes.rules.ts dice cuáles están prendidos). */
import { SOLO_PAGO_UNICO } from '../comercio/suscripcion-producto.rules.js';
import type { Agent } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { leerTiposTicket } from '../soporte/soporte.rules.js';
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

/** Soporte necesita al menos un tipo de ticket: los carga el dueño, no hay de fábrica. */
export async function tieneTiposTicket(prisma: Pick<PrismaService, 'configuracionSoporte'>, userId: string): Promise<boolean> {
  const fila = await prisma.configuracionSoporte.findUnique({ where: { userId }, select: { tipos: true } });
  return leerTiposTicket(fila?.tipos).length > 0;
}

/** Los prendidos que ya pueden atender. Vacío = la cuenta todavía no contesta. */
export async function asistentesListos(
  prisma: Pick<PrismaService, 'producto' | 'configuracionSoporte'>,
  userId: string,
  agent: AgenteAEvaluar,
): Promise<Asistente[]> {
  const activos = asistentesDe(agent);
  const [conProductos, conTipos] = await Promise.all([
    activos.includes('ventas') && tieneProductos(prisma, userId),
    activos.includes('soporte') && tieneTiposTicket(prisma, userId),
  ]);
  return activos.filter((asistente) => {
    if (asistente === 'ventas') return conProductos;
    if (asistente === 'soporte') return conTipos;
    // El de agenda principal se configuró con sus reuniones en el onboarding.
    return tipoAsistenteDe(agent) === 'agenda' || tieneReuniones({ tiposEvento: agent.tiposEvento ?? [] });
  });
}
