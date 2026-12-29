/**
 * Qué vende una cuenta de ventas: productos o servicios. Los dos son el mismo
 * asistente de ventas (catálogo, pedidos y cobro); servicios suma las suscripciones,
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

/**
 * Las suscripciones (productos que se cobran cada cierto tiempo) son sólo de
 * las cuentas de servicios: una tienda de productos no las crea, el asistente
 * no las ofrece y el panel no las muestra.
 */
export function permiteSuscripciones(agent: { rubro?: string | null } | null | undefined): boolean {
  return rubroDe(agent) === 'servicios';
}

/**
 * Herramientas del asistente de ventas que una cuenta de servicios no tiene:
 * descuentos, formas de pago (cuotas y descuento en efectivo), envíos y stock.
 * Se sacan de las que ve el modelo y la validación las rechaza.
 */
export const HERRAMIENTAS_SOLO_PRODUCTOS: readonly string[] = ['ver_descuentos', 'ver_formas_de_pago', 'consultar_envio', 'consultar_stock'];

export function herramientaDelRubro(agent: { rubro?: string | null } | null | undefined, nombre: string): boolean {
  return rubroDe(agent) === 'productos' || !HERRAMIENTAS_SOLO_PRODUCTOS.includes(nombre);
}
