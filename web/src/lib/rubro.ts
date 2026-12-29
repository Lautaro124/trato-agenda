/**
 * Qué vende una cuenta de ventas: productos o servicios. Es el mismo asistente
 * de ventas; servicios suma las suscripciones, cambia los textos del panel y no usa stock, envíos ni
 * promociones. Copia de api/src/agents/rubro.rules.ts: mantener las dos iguales.
 */
export type Rubro = "productos" | "servicios";

/** Las cuentas de antes no lo tienen y venden productos. */
export function rubroDe(user: { rubro?: Rubro | null } | null | undefined): Rubro {
  return user?.rubro === "servicios" ? "servicios" : "productos";
}

export function vendeServicios(user: { rubro?: Rubro | null } | null | undefined): boolean {
  return rubroDe(user) === "servicios";
}
