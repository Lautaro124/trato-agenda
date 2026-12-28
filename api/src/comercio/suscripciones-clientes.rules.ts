/**
 * La suscripción que un cliente contrata por el chat (`SuscripcionCliente`).
 * Funciones puras: cómo se le pide a Mercado Pago, qué significa lo que
 * contesta y los textos que salen del código. El producto y sus condiciones
 * están en suscripcion-producto.rules.ts.
 */
import type { SuscripcionCliente } from '../generated/prisma/client.js';
import type { PreapprovalStatus, RecurrenciaMp } from '../subscription/mercadopago.client.js';
import { formatearMonto } from './catalogo.rules.js';
import { conPeriodo, type FrecuenciaSuscripcion, type SuscripcionProducto } from './suscripcion-producto.rules.js';

export const ESTADOS_SUSCRIPCION_CLIENTE = ['pendiente', 'activa', 'pausada', 'cancelada', 'terminada'] as const;
export type EstadoSuscripcionCliente = (typeof ESTADOS_SUSCRIPCION_CLIENTE)[number];

/** Las que todavía pueden cobrar: el resto ya no cambia. */
export const ESTADOS_VIVOS = ['pendiente', 'activa', 'pausada'] as const satisfies readonly EstadoSuscripcionCliente[];

export function estaViva(estado: string): boolean {
  return (ESTADOS_VIVOS as readonly string[]).includes(estado);
}

export type QuienCancela = 'cliente' | 'dueno' | 'mercadopago' | 'sistema';

/** Cuánto vale el link sin usar: después se cancela, para que nadie contrate con un precio viejo. */
export const DIAS_LINK_SUSCRIPCION = 3;

/** Links sin usar que puede tener un chat a la vez. */
export const MAX_SUSCRIPCIONES_PENDIENTES = 3;

export const LARGO_MAX_EMAIL = 120;
const EMAIL = /^[^\s@<>"'(),;:\\[\]]+@[^\s@<>"'(),;:\\[\]]+\.[a-z]{2,}$/;

/** El email normalizado, o null si no parece uno. */
export function leerEmail(crudo: unknown): string | null {
  if (typeof crudo !== 'string') return null;
  const email = crudo.trim().toLowerCase();
  return email.length <= LARGO_MAX_EMAIL && EMAIL.test(email) ? email : null;
}

/** Mercado Pago sólo conoce días y meses. */
const CADA: Record<FrecuenciaSuscripcion, Pick<RecurrenciaMp, 'frequency' | 'frequency_type'>> = {
  semanal: { frequency: 7, frequency_type: 'days' },
  quincenal: { frequency: 15, frequency_type: 'days' },
  mensual: { frequency: 1, frequency_type: 'months' },
  trimestral: { frequency: 3, frequency_type: 'months' },
  semestral: { frequency: 6, frequency_type: 'months' },
  anual: { frequency: 12, frequency_type: 'months' },
};

/** Cómo se le pide a Mercado Pago que cobre: el monto y las condiciones salen de la base. */
export function recurrenciaDe(precioCentavos: number, { frecuencia, cobros, diasPrueba }: SuscripcionProducto): RecurrenciaMp {
  return {
    ...CADA[frecuencia],
    transaction_amount: precioCentavos / 100,
    currency_id: 'ARS',
    ...(cobros === null ? {} : { repetitions: cobros }),
    ...(diasPrueba === null ? {} : { free_trial: { frequency: diasPrueba, frequency_type: 'days' as const } }),
  };
}

const ESTADO_POR_STATUS: Record<PreapprovalStatus, EstadoSuscripcionCliente> = {
  pending: 'pendiente',
  authorized: 'activa',
  paused: 'pausada',
  cancelled: 'cancelada',
};

/**
 * En qué queda la suscripción con lo que dice Mercado Pago y los cobros ya
 * registrados. Con todos los cobros hechos terminó, diga lo que diga (puede
 * seguir figurando autorizada). Un estado que no conocemos no cambia nada.
 */
export function estadoSegunMp(status: string, cobros: number | null, hechos: number): EstadoSuscripcionCliente | null {
  if (cobros !== null && hechos >= cobros) return 'terminada';
  return Object.hasOwn(ESTADO_POR_STATUS, status) ? ESTADO_POR_STATUS[status as PreapprovalStatus] : null;
}

/** Las condiciones guardadas al contratar, no las que hoy tenga el producto. */
export function condicionesContratadas(
  suscripcion: Pick<SuscripcionCliente, 'frecuencia' | 'cobros' | 'diasPrueba'>,
): SuscripcionProducto {
  const { frecuencia, cobros, diasPrueba } = suscripcion;
  return { frecuencia: frecuencia as FrecuenciaSuscripcion, cobros, diasPrueba };
}

/** "$ 45.000 por mes", con lo que se contrató. */
export function precioContratado(
  suscripcion: Pick<SuscripcionCliente, 'precioCentavos' | 'moneda' | 'frecuencia' | 'cobros' | 'diasPrueba'>,
): string {
  return conPeriodo(formatearMonto(suscripcion.precioCentavos, suscripcion.moneda), condicionesContratadas(suscripcion));
}

/** Lo que se le escribe al cliente cuando autoriza la suscripción. Sale del código, como mensajePagoAprobado. */
export function mensajeSuscripcionActiva(
  suscripcion: Pick<
    SuscripcionCliente,
    'nombreCliente' | 'nombreProducto' | 'precioCentavos' | 'moneda' | 'frecuencia' | 'cobros' | 'diasPrueba'
  >,
): string {
  const nombre = suscripcion.nombreCliente?.trim().split(/\s+/)[0];
  const { diasPrueba } = suscripcion;
  const prueba = diasPrueba === null ? '' : ` ${diasPrueba === 1 ? 'El primer día es' : `Los primeros ${diasPrueba} días son`} gratis.`;
  return (
    `¡Listo${nombre ? `, ${nombre}` : ''}! Tu suscripción a ${suscripcion.nombreProducto} quedó activa: Mercado Pago te cobra ` +
    `${precioContratado(suscripcion)}.${prueba} Si más adelante querés darla de baja, escribinos por acá.`
  );
}

/** Lo que se le escribe al cliente cuando termina la rebaja de retención y vuelve al precio de lista. */
export function mensajeFinDeRebaja(
  suscripcion: Pick<SuscripcionCliente, 'nombreCliente' | 'nombreProducto' | 'precioCentavos' | 'moneda' | 'frecuencia' | 'cobros' | 'diasPrueba'>,
): string {
  const nombre = suscripcion.nombreCliente?.trim().split(/\s+/)[0];
  return (
    `Hola${nombre ? `, ${nombre}` : ''}. Te cuento que terminó la rebaja de tu suscripción a ${suscripcion.nombreProducto}: ` +
    `desde el próximo cobro vuelve a ${precioContratado(suscripcion)}. Cualquier duda, escribinos por acá.`
  );
}
