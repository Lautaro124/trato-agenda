/**
 * Qué vende una cuenta de ventas: productos o servicios. Los dos son el mismo
 * asistente de ventas (catálogo, pedidos, cobro y suscripciones); servicios
 * cambia los textos del panel y del prompt, y no usa stock, envíos ni
 * promociones. Se elige en el onboarding y no cambia después.
 *
 * Copiado en web/src/lib/rubro.ts: mantener los dos iguales.
 */
export const RUBROS = ['productos', 'servicios'] as const;
export type Rubro = (typeof RUBROS)[number];

/** Tolerante con lo que falte: las cuentas de antes venden productos. */
export function rubroDe(agent: { rubro?: string | null } | null | undefined): Rubro {
  return agent?.rubro === 'servicios' ? 'servicios' : 'productos';
}
