/**
 * Cuándo sale el seguimiento de una compra postergada y qué frase lleva la
 * plantilla. Puro: sin base ni red. Las decisiones son de código, no del
 * modelo: el modelo sólo pasa lo que dijo el cliente (día y/u hora) y una frase.
 *
 * - Dijo un día: ese día a las 10:00 (hora argentina).
 * - Dijo un día y una hora (o sólo una hora): a esa hora.
 * - No dijo cuándo: a los 2 días, corrido a las 10:00 si cae de noche.
 */

/** Argentina no tiene horario de verano: el desfasaje es fijo. */
const DESFASAJE_ARGENTINA = '-03:00';
const DESFASAJE_ARGENTINA_MS = -3 * 60 * 60 * 1000;

export const HORA_POR_DEFECTO = '10:00';
export const ESPERA_POR_DEFECTO_MS = 2 * 24 * 60 * 60 * 1000;
/** Antes de esto no tiene sentido programarlo: se le contesta ahora. */
export const ANTICIPACION_MINIMA_MS = 15 * 60 * 1000;
/** Más allá de esto el cliente ya no se acuerda de la charla. */
export const PLAZO_MAXIMO_DIAS = 90;
/** Sin una hora pedida por el cliente, no se le escribe de noche. */
const DESDE_HORA_RAZONABLE = 9;
const HASTA_HORA_RAZONABLE = 21;

export const LARGO_MIN_MENSAJE = 10;
/** El tope de las variables de plantilla (LARGO_MAX_VALOR). */
export const LARGO_MAX_MENSAJE = 120;

export type OrigenSeguimiento = 'plazo' | 'por_defecto';

export type PedidoDeSeguimiento = { fecha?: string; hora?: string };

export type Programacion =
  | { ok: true; programadoPara: Date; origen: OrigenSeguimiento }
  | { ok: false; motivo: string };

const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;
const HORA = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** La fecha de hoy en Argentina, "AAAA-MM-DD". */
export function hoyEnArgentina(ahora: Date): string {
  return new Date(ahora.getTime() + DESFASAJE_ARGENTINA_MS).toISOString().slice(0, 10);
}

function sumarDias(fecha: string, dias: number): string {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
}

function fechaValida(fecha: string): boolean {
  const partes = FECHA.exec(fecha);
  if (!partes) return false;
  const dia = new Date(`${fecha}T00:00:00Z`);
  // `Date` acepta 2026-02-31 y lo corre al mes siguiente: se compara de vuelta.
  return !Number.isNaN(dia.getTime()) && dia.toISOString().slice(0, 10) === fecha;
}

function enArgentina(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}:00${DESFASAJE_ARGENTINA}`);
}

/** La hora (0–23) de un instante en Argentina. */
function horaEnArgentina(instante: Date): number {
  return new Date(instante.getTime() + DESFASAJE_ARGENTINA_MS).getUTCHours();
}

/** Sin plazo: a los 2 días; si eso cae de noche, a las 10:00 del día que corresponde. */
function porDefecto(ahora: Date): Date {
  const candidato = new Date(ahora.getTime() + ESPERA_POR_DEFECTO_MS);
  const hora = horaEnArgentina(candidato);
  if (hora >= DESDE_HORA_RAZONABLE && hora < HASTA_HORA_RAZONABLE) return candidato;
  const dia = hoyEnArgentina(candidato);
  return enArgentina(hora < DESDE_HORA_RAZONABLE ? dia : sumarDias(dia, 1), HORA_POR_DEFECTO);
}

/** Cuándo sale, a partir de lo que dijo el cliente. */
export function programar({ fecha, hora }: PedidoDeSeguimiento, ahora: Date): Programacion {
  const dia = fecha?.trim() || undefined;
  const horario = hora?.trim() || undefined;
  if (dia !== undefined && !fechaValida(dia)) return { ok: false, motivo: 'La fecha tiene que ser un día AAAA-MM-DD.' };
  if (horario !== undefined && !HORA.test(horario)) return { ok: false, motivo: 'La hora tiene que ser HH:MM, de 00:00 a 23:59.' };

  if (dia === undefined && horario === undefined) {
    return { ok: true, programadoPara: porDefecto(ahora), origen: 'por_defecto' };
  }

  let programadoPara: Date;
  if (dia === undefined) {
    // Sólo una hora: hoy si todavía no pasó, si no mañana.
    const hoy = hoyEnArgentina(ahora);
    const hoyALaHora = enArgentina(hoy, horario!);
    programadoPara =
      hoyALaHora.getTime() - ahora.getTime() >= ANTICIPACION_MINIMA_MS ? hoyALaHora : enArgentina(sumarDias(hoy, 1), horario!);
  } else {
    programadoPara = enArgentina(dia, horario ?? HORA_POR_DEFECTO);
  }

  const falta = programadoPara.getTime() - ahora.getTime();
  if (falta < ANTICIPACION_MINIMA_MS) {
    return {
      ok: false,
      motivo:
        dia === hoyEnArgentina(ahora) && horario === undefined
          ? 'Hoy a las 10 ya pasó: si dijo que hoy te avisa, pasá también la hora.'
          : 'Ese momento ya pasó o es dentro de muy poco: revisá la fecha y la hora que dijo el cliente.',
    };
  }
  if (falta > PLAZO_MAXIMO_DIAS * 86_400_000) {
    return {
      ok: false,
      motivo: `Es demasiado lejos: sólo se puede programar hasta ${PLAZO_MAXIMO_DIAS} días. No lo programes y despedite.`,
    };
  }
  return { ok: true, programadoPara, origen: 'plazo' };
}

/**
 * La frase que va dentro de la plantilla, o por qué no sirve. La escribe el
 * modelo y le llega al cliente: en una línea, sin precios (salen del sistema),
 * links, llaves ni arrobas.
 */
export function mensajeDeSeguimiento(texto: string): { ok: true; mensaje: string } | { ok: false; motivo: string } {
  const mensaje = texto.replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim();
  if (mensaje.length < LARGO_MIN_MENSAJE) {
    return { ok: false, motivo: 'Escribí una frase para retomar la charla, sobre lo que estaba viendo el cliente.' };
  }
  if (mensaje.length > LARGO_MAX_MENSAJE) {
    return { ok: false, motivo: `La frase puede tener hasta ${LARGO_MAX_MENSAJE} caracteres: acortala.` };
  }
  if (/[$€]|\b(?:usd|ars|u\$s)\b|\d+\s*(?:pesos|d[oó]lares|%)/iu.test(mensaje)) {
    return { ok: false, motivo: 'La frase no puede tener precios, montos ni descuentos: sacalos.' };
  }
  if (/https?:|www\.|[{}@]|\b[\w-]+\.(?:com|ar|net|org)\b/iu.test(mensaje)) {
    return { ok: false, motivo: 'La frase no puede tener links, arrobas ni llaves: sacalos.' };
  }
  return { ok: true, mensaje };
}

/** Cómo se lo dice el asistente al cliente: "el jueves 17/12 a las 10:00". */
export function cuandoEnPalabras(instante: Date): string {
  const formato = new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const partes = Object.fromEntries(formato.formatToParts(instante).map(({ type, value }) => [type, value]));
  return `el ${partes.weekday} ${partes.day}/${partes.month} a las ${partes.hour}:${partes.minute}`;
}
