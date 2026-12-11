/**
 * Tiempos de WhatsApp como funciones puras, para medir antes de optimizar
 * (LAU-11). Todo lo que sale de acá va a los logs con el prefijo
 * `PREFIJO_TIEMPOS`, que es como se filtra en Railway, y lleva sólo ids y
 * números: nunca el JID del cliente (es su teléfono) ni el texto.
 */

/** Lo que se busca en los logs de Railway para ver los tiempos. */
export const PREFIJO_TIEMPOS = 'Tiempos WhatsApp';

export type TiemposDeRafaga = {
  /**
   * Del timestamp que puso WhatsApp al primer mensaje hasta que nos llegó el
   * webhook. `null` si el mensaje no traía timestamp.
   */
  entregaMs: number | null;
  /** De que llegó el primer mensaje a que se empezó a contestar: la espera de ráfaga. */
  esperaMs: number;
  /** Lo que tardó el grafo (modelo + herramientas). */
  modeloMs: number;
  /** Fotos + partes del texto, con las demoras de tipeo incluidas. */
  envioMs: number;
  mensajes: number;
  partes: number;
};

/** La línea de log de una ráfaga contestada. */
export function resumenDeRafaga(userId: string, t: TiemposDeRafaga): string {
  const total = (t.entregaMs ?? 0) + t.esperaMs + t.modeloMs + t.envioMs;
  const entrega = t.entregaMs === null ? '?' : String(t.entregaMs);
  return (
    `${PREFIJO_TIEMPOS} · ráfaga de ${userId}: entrega=${entrega}ms espera=${t.esperaMs}ms ` +
    `modelo=${t.modeloMs}ms envio=${t.envioMs}ms total=${total}ms ` +
    `(mensajes=${t.mensajes}, partes=${t.partes})`
  );
}

/**
 * Cuánto tardó en llegarnos un mensaje desde que WhatsApp lo fechó. Nunca
 * negativo: el reloj del servidor y el nuestro no están sincronizados al
 * milisegundo y el timestamp tiene resolución de segundos.
 */
export function demoraDeEntrega(enviadoEnMs: number | null, recibidoEnMs: number): number | null {
  if (enviadoEnMs === null) return null;
  return Math.max(0, recibidoEnMs - enviadoEnMs);
}
