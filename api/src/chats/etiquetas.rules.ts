/**
 * Etiquetas manuales de chats: las arma el dueño (como en WhatsApp Business)
 * y las pone o saca de cada chat. Sólo las ve el dueño; el asistente no las lee.
 * Copiado en web/src/lib/etiquetas.ts: mantener sincronizado.
 */

/** La paleta: el color se guarda como una de estas claves, nunca un valor libre. */
export const COLORES_ETIQUETA = [
  'coral',
  'ambar',
  'verde',
  'turquesa',
  'azul',
  'violeta',
  'rosa',
  'rojo',
  'marron',
  'gris',
] as const;
export type ColorEtiqueta = (typeof COLORES_ETIQUETA)[number];

export const MAX_ETIQUETAS = 20;
export const LARGO_MAX_NOMBRE_ETIQUETA = 30;
export const LARGO_MAX_DESCRIPCION_ETIQUETA = 200;

/** Espacios de más fuera; el nombre queda en una línea. */
export function limpiarNombreEtiqueta(nombre: string): string {
  return nombre.replace(/\s+/g, ' ').trim();
}

/** Vacía cuenta como sin descripción. */
export function limpiarDescripcionEtiqueta(descripcion: string | null | undefined): string | null {
  const limpia = descripcion?.trim() ?? '';
  return limpia ? limpia : null;
}

/** Para comparar nombres: sin mayúsculas ni tildes ("Envío" y "envio" son la misma etiqueta). */
export function claveDeNombre(nombre: string): string {
  return limpiarNombreEtiqueta(nombre)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}
