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

/**
 * Las etiquetas automáticas de Trato que el dueño puede prender en la lista
 * de chats, además de Todos, Vos y Bot (que van siempre). Algunas tienen
 * sentido sólo en cuentas de ventas; la web las muestra según el tipo.
 */
export const ETIQUETAS_TRATO = [
  /** El aviso «Te espera» en los chats que atendés vos y nadie contestó. */
  'te_espera',
  /** Tocar el indicador de conversión filtra los chats que pagaron o sacaron turno. */
  'atajo_convertidos',
  /** Ventas: filtro «Necesitan acción» y la lista separada en lo que necesita al dueño y lo que sigue el bot. */
  'necesitan_accion',
  /** Ventas: filtros por etapa de la venta y la etapa (o «Abandonado») en cada chat. */
  'etapas',
  /** Ventas: Frío, Tibio o Caliente en cada chat. */
  'temperatura',
  /** Ventas: el producto o el tema que le interesa al cliente en cada chat. */
  'tema',
] as const;
export type EtiquetaTrato = (typeof ETIQUETAS_TRATO)[number];

/** Las guardadas que siguen existiendo, sin repetir y en el orden de la lista. */
export function etiquetasTratoValidas(guardadas: readonly string[]): EtiquetaTrato[] {
  return ETIQUETAS_TRATO.filter((clave) => guardadas.includes(clave));
}
