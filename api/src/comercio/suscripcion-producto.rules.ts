/**
 * Un producto que se cobra por suscripción (`Producto.suscripcion`): un
 * servicio que Mercado Pago le cobra solo al cliente cada cierto tiempo. El
 * precio es `precioCentavos`, el de cada cobro. Funciones puras; la web tiene
 * el espejo en `web/src/lib/suscripcion-producto.ts`.
 *
 * Todavía no se cobra ni la ofrece el asistente: hasta que exista el link de
 * suscripción, venderla como un pedido la cobraría una sola vez. Por eso todo
 * lo que vende filtra con `SOLO_PAGO_UNICO` y crear un pedido la rechaza.
 */
import { Prisma } from '../generated/prisma/client.js';
import type { Moneda } from './catalogo.rules.js';

export const FRECUENCIAS_SUSCRIPCION = ['semanal', 'quincenal', 'mensual', 'trimestral', 'semestral', 'anual'] as const;
export type FrecuenciaSuscripcion = (typeof FRECUENCIAS_SUSCRIPCION)[number];

/** Los topes que acepta Mercado Pago en un plan. */
export const COBROS_MAX = 99;
export const DIAS_PRUEBA_MAX = 999;

export type SuscripcionProducto = {
  frecuencia: FrecuenciaSuscripcion;
  /** Cuántos cobros se hacen; null = hasta que el cliente cancele. */
  cobros: number | null;
  /** Días gratis antes del primer cobro; null = se cobra al suscribirse. */
  diasPrueba: number | null;
};

/** Filtro de los productos que se pueden vender en un pedido: los que no son suscripciones. */
export const SOLO_PAGO_UNICO = { suscripcion: { equals: Prisma.DbNull } } satisfies Prisma.ProductoWhereInput;
export const SOLO_SUSCRIPCIONES = { suscripcion: { not: Prisma.DbNull } } satisfies Prisma.ProductoWhereInput;

function esEntero(valor: unknown, minimo: number, maximo: number): valor is number {
  return typeof valor === 'number' && Number.isInteger(valor) && valor >= minimo && valor <= maximo;
}

/** Lo que manda el formulario → lo que se guarda (null = pago único), o qué está mal. */
export function normalizarSuscripcion(entrada: unknown): { suscripcion: SuscripcionProducto | null } | { error: string } {
  if (entrada === null || entrada === undefined) return { suscripcion: null };
  if (typeof entrada !== 'object' || Array.isArray(entrada)) return { error: 'La suscripción no es válida.' };
  const { frecuencia, cobros = null, diasPrueba = null } = entrada as Record<string, unknown>;
  if (!(FRECUENCIAS_SUSCRIPCION as readonly unknown[]).includes(frecuencia)) {
    return { error: 'Elegí cada cuánto se cobra la suscripción.' };
  }
  if (cobros !== null && !esEntero(cobros, 1, COBROS_MAX)) {
    return { error: `La cantidad de cobros tiene que ser de 1 a ${COBROS_MAX}.` };
  }
  if (diasPrueba !== null && !esEntero(diasPrueba, 1, DIAS_PRUEBA_MAX)) {
    return { error: `Los días gratis tienen que ser de 1 a ${DIAS_PRUEBA_MAX}.` };
  }
  return { suscripcion: { frecuencia: frecuencia as FrecuenciaSuscripcion, cobros, diasPrueba } };
}

/**
 * Lo que una suscripción no admite: se cobra en pesos (Mercado Pago), y no
 * lleva stock, plazo de entrega, cuotas ni descuento. null si está todo bien.
 */
export function problemaDeSuscripcion(producto: {
  moneda: Moneda;
  precioCentavos: number;
  stock: number | null;
  stockMinimo: number | null;
  plazoEntregaDias: number | null;
  cuotas: unknown;
  descuento: unknown;
}): string | null {
  if (producto.moneda !== 'ARS') return 'Una suscripción se cobra en pesos: Mercado Pago no cobra en dólares.';
  if (producto.precioCentavos <= 0) return 'Poné el precio de cada cobro de la suscripción.';
  if (producto.stock !== null || producto.stockMinimo !== null) return 'Una suscripción no lleva stock.';
  if (producto.plazoEntregaDias !== null) return 'Una suscripción no lleva plazo de entrega.';
  if (producto.cuotas) return 'Una suscripción no se vende en cuotas.';
  if (producto.descuento) return 'Una suscripción todavía no puede tener descuento.';
  return null;
}

/** La columna → la suscripción. Un dato roto sigue siendo una suscripción para los filtros, así que acá se lee como mensual. */
export function leerSuscripcion(guardada: unknown): SuscripcionProducto | null {
  const resultado = normalizarSuscripcion(guardada);
  return 'suscripcion' in resultado ? resultado.suscripcion : { frecuencia: 'mensual', cobros: null, diasPrueba: null };
}
