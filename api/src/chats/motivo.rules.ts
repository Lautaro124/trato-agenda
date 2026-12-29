/**
 * Para qué vino cada chat, de un vistazo en la bandeja:
 * - "soporte": lo sigue el asistente de soporte (la pregunta filtro lo derivó ahí).
 * - "retener": ya es cliente (pagó una compra, contrató una suscripción o
 *   tuvo un turno) desde antes de esta vuelta: hay que cuidarlo.
 * - "nuevo": todavía no compró ni contrató nada: hay que ganarlo.
 * Sale de la base, no del modelo. Copia del tipo en web/src/lib/chats.ts.
 */
export const MOTIVOS = ['nuevo', 'retener', 'soporte'] as const;
export type MotivoChat = (typeof MOTIVOS)[number];

/**
 * Una compra de hace menos que esto es de esta misma vuelta: quien pagó hoy
 * sigue siendo un cliente nuevo hasta que vuelve a escribir otro día.
 */
export const VENTANA_VUELTA_MS = 24 * 60 * 60_000;

/** Estados de una suscripción que ya contrató (la "pendiente" todavía no autorizó el cobro). */
export const ESTADOS_SUSCRIPCION_CONTRATADA = ['activa', 'pausada', 'cancelada', 'terminada'] as const;

export function motivoDe({
  asistente,
  clienteDesde,
  ahora,
}: {
  /** El asistente que sigue el chat (`Conversation.asistente`); null con uno solo prendido. */
  asistente: string | null;
  /** La primera compra pagada, suscripción contratada o turno ya pasado del chat. */
  clienteDesde: Date | null;
  ahora: Date;
}): MotivoChat {
  if (asistente === 'soporte') return 'soporte';
  if (clienteDesde && ahora.getTime() - clienteDesde.getTime() >= VENTANA_VUELTA_MS) return 'retener';
  return 'nuevo';
}

/** La fecha más vieja de las que hay, o null. */
export function primeraFecha(...fechas: Array<Date | null | undefined>): Date | null {
  let primera: Date | null = null;
  for (const fecha of fechas) if (fecha && (!primera || fecha < primera)) primera = fecha;
  return primera;
}
