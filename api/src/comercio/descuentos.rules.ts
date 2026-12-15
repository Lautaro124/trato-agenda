/**
 * Reglas de los descuentos del asistente de ventas, puras como
 * catalogo.rules.ts: cuándo un descuento está vigente, a qué producto le
 * toca, cuánto descuenta y cuál gana cuando hay más de uno.
 *
 * - Un descuento es de un producto (el de su formulario), de una categoría o
 *   de todo el catálogo; el alcance sale de `productoId` y `categoria`.
 * - Es un porcentaje (1 a PORCENTAJE_MAX) o un monto fijo en centavos.
 * - Si a un producto le tocan varios, se aplica el que más le descuenta al
 *   cliente. Nunca se suman: no hay ninguna regla que diga que se acumulan.
 * - Un descuento que dejaría el precio en $ 0 (o menos) no aplica: Mercado
 *   Pago no cobra un ítem de precio cero, y regalar algo no es un descuento.
 * - Un monto fijo de una promo (de categoría o de catálogo) está en pesos y
 *   no le toca a un producto en dólares; el porcentaje le toca a cualquiera.
 *   El monto fijo del descuento propio de un producto está en su moneda.
 * - "Llevá X, pagá Y" (`lleva_paga`) es sólo de promos de catálogo o de
 *   categoría y depende de la cantidad: de cada X unidades del mismo producto,
 *   se cobran Y. Compite con los demás descuentos por renglón
 *   (`mejorPrecioDeRenglon`) y tampoco se suma a ninguno.
 */
import { claveDia, fechaEnDia } from '../conversation/graph/agenda-rules.js';
import { formatearMonto, monedaDe, normalizarTexto } from './catalogo.rules.js';

/** Lo que hace falta de un producto para saber qué descuentos le tocan. */
export type ProductoDeDescuento = { id: string; categoria: string | null; moneda?: string };

export const TIPOS_DESCUENTO = ['porcentaje', 'monto'] as const;
export type TipoDescuento = (typeof TIPOS_DESCUENTO)[number];

/** Las promos (catálogo o categoría) además pueden ser "llevá X, pagá Y". */
export const TIPOS_PROMOCION = [...TIPOS_DESCUENTO, 'lleva_paga'] as const;
export type TipoPromocion = (typeof TIPOS_PROMOCION)[number];

/** Tope de X en "llevá X, pagá Y": más que esto ya no es una promo de mostrador. */
export const LLEVA_MAX = 20;

/** Más que esto ya no es un descuento sino casi regalarlo: lo frena la validación. */
export const PORCENTAJE_MAX = 90;

/** Promos de catálogo o de categoría por cuenta (los de producto no cuentan). */
export const MAX_PROMOCIONES = 20;

export type AlcanceDescuento = 'producto' | 'categoria' | 'catalogo';

export type DescuentoParaAplicar = {
  id: string;
  productoId: string | null;
  categoria: string | null;
  nombre: string;
  tipo: string;
  valor: number;
  /** Sólo en "lleva_paga": las unidades que se llevan. */
  lleva?: number | null;
  activo: boolean;
  desde: Date | null;
  hasta: Date | null;
};

export type DescuentoAplicado = {
  descuentoId: string;
  alcance: AlcanceDescuento;
  precioListaCentavos: number;
  /** Por unidad. */
  descuentoCentavos: number;
  precioFinalCentavos: number;
  /** "20% off", "$ 500 off": lo que se le dice al cliente. */
  etiqueta: string;
  /** "Semana del mate", o "" (los de producto no tienen nombre). */
  nombre: string;
  /** Último día de vigencia ("YYYY-MM-DD"), o null si no vence. */
  hastaDia: string | null;
};

/** Más específico gana un empate: el dueño lo eligió para ese producto. */
const PRIORIDAD: Record<AlcanceDescuento, number> = { producto: 0, categoria: 1, catalogo: 2 };

const MS_POR_DIA = 24 * 60 * 60 * 1000;

export function alcanceDe(descuento: Pick<DescuentoParaAplicar, 'productoId' | 'categoria'>): AlcanceDescuento {
  if (descuento.productoId) return 'producto';
  if (descuento.categoria) return 'categoria';
  return 'catalogo';
}

/** Activo y dentro de [desde, hasta). */
export function descuentoVigente(
  descuento: Pick<DescuentoParaAplicar, 'activo' | 'desde' | 'hasta'>,
  ahora: Date = new Date(),
): boolean {
  if (!descuento.activo) return false;
  if (descuento.desde && ahora < descuento.desde) return false;
  if (descuento.hasta && ahora >= descuento.hasta) return false;
  return true;
}

/** Si el descuento es para este producto, sin mirar la vigencia. */
export function aplicaA(
  descuento: Pick<DescuentoParaAplicar, 'productoId' | 'categoria'> & { tipo?: string },
  producto: ProductoDeDescuento,
): boolean {
  const alcance = alcanceDe(descuento);
  if (alcance !== 'producto' && descuento.tipo === 'monto' && monedaDe(producto.moneda) !== 'ARS') return false;
  switch (alcance) {
    case 'producto':
      return descuento.productoId === producto.id;
    case 'categoria':
      return (
        producto.categoria !== null &&
        normalizarTexto(producto.categoria) === normalizarTexto(descuento.categoria as string)
      );
    case 'catalogo':
      return true;
  }
}

/** Centavos que descuenta por unidad, o 0 si no aplica a ese precio. */
export function montoDeDescuento(descuento: Pick<DescuentoParaAplicar, 'tipo' | 'valor'>, precioCentavos: number): number {
  if (precioCentavos <= 0 || descuento.valor <= 0) return 0;
  let monto = 0;
  if (descuento.tipo === 'porcentaje') {
    monto = Math.round((precioCentavos * Math.min(descuento.valor, PORCENTAJE_MAX)) / 100);
  } else if (descuento.tipo === 'monto') {
    monto = descuento.valor;
  }
  return monto > 0 && monto < precioCentavos ? monto : 0;
}

/** "20% off", "$ 500 off", "US$ 5 off" (el monto, en la moneda del producto) o "Llevá 3, pagá 2". */
export function etiquetaDescuento(
  descuento: Pick<DescuentoParaAplicar, 'tipo' | 'valor'> & { lleva?: number | null },
  moneda: string = 'ARS',
): string {
  if (descuento.tipo === 'lleva_paga') return `Llevá ${descuento.lleva ?? '?'}, pagá ${descuento.valor}`;
  return descuento.tipo === 'porcentaje' ? `${descuento.valor}% off` : `${formatearMonto(descuento.valor, moneda)} off`;
}

/** Si es un "llevá X, pagá Y" bien formado. */
function esLlevaPaga(descuento: Pick<DescuentoParaAplicar, 'tipo' | 'valor' | 'lleva'>): descuento is DescuentoParaAplicar & {
  lleva: number;
} {
  return (
    descuento.tipo === 'lleva_paga' &&
    typeof descuento.lleva === 'number' &&
    Number.isInteger(descuento.lleva) &&
    Number.isInteger(descuento.valor) &&
    descuento.valor >= 1 &&
    descuento.lleva > descuento.valor
  );
}

/** Centavos que ahorra un "llevá X, pagá Y" en un renglón de `cantidad` unidades a `precioCentavos`. */
export function ahorroLlevaPaga(
  descuento: Pick<DescuentoParaAplicar, 'tipo' | 'valor' | 'lleva'>,
  precioCentavos: number,
  cantidad: number,
): number {
  if (!esLlevaPaga(descuento) || precioCentavos <= 0 || cantidad < descuento.lleva) return 0;
  return Math.floor(cantidad / descuento.lleva) * (descuento.lleva - descuento.valor) * precioCentavos;
}

/** Cómo queda un renglón de un pedido con el descuento que más le conviene al cliente. */
export type PrecioDeRenglon = {
  /** Lo que se cobra por el renglón entero. */
  subtotalCentavos: number;
  /**
   * Por unidad: el subtotal repartido. Con un "llevá X, pagá Y" puede no dar
   * justo (subtotal / cantidad con decimales): manda `subtotalCentavos`.
   */
  precioUnitarioCentavos: number;
  /** Cuánto se descontó por unidad, redondeado (0 sin descuento). */
  descuentoCentavos: number;
  /** "20% off · Semana del mate", "Llevá 3, pagá 2 · Yerbas", o null sin descuento. */
  descuentoEtiqueta: string | null;
};

/**
 * El precio de un renglón: el mejor descuento por unidad (`mejorDescuento`) o
 * el mejor "llevá X, pagá Y" que le toque, el que deje el subtotal más bajo.
 * Nunca los dos: no se acumulan. A igual subtotal gana el de por unidad.
 */
export function mejorPrecioDeRenglon(
  descuentos: DescuentoParaAplicar[],
  producto: ProductoDeDescuento,
  precioCentavos: number,
  cantidad: number,
  ahora: Date = new Date(),
): PrecioDeRenglon {
  const porUnidad = mejorDescuento(descuentos, producto, precioCentavos, ahora);
  const unitario = porUnidad?.precioFinalCentavos ?? precioCentavos;
  let mejor: PrecioDeRenglon = {
    subtotalCentavos: unitario * cantidad,
    precioUnitarioCentavos: unitario,
    descuentoCentavos: porUnidad?.descuentoCentavos ?? 0,
    descuentoEtiqueta: porUnidad ? [porUnidad.etiqueta, porUnidad.nombre].filter(Boolean).join(' · ') : null,
  };
  let mejorId: string | null = null;
  for (const descuento of descuentos) {
    if (!descuentoVigente(descuento, ahora) || alcanceDe(descuento) === 'producto' || !aplicaA(descuento, producto)) continue;
    const ahorro = ahorroLlevaPaga(descuento, precioCentavos, cantidad);
    if (ahorro === 0) continue;
    const subtotal = precioCentavos * cantidad - ahorro;
    if (subtotal > mejor.subtotalCentavos) continue;
    if (subtotal === mejor.subtotalCentavos && (mejorId === null || descuento.id > mejorId)) continue;
    const precioUnitario = Math.round(subtotal / cantidad);
    mejor = {
      subtotalCentavos: subtotal,
      precioUnitarioCentavos: precioUnitario,
      descuentoCentavos: precioCentavos - precioUnitario,
      descuentoEtiqueta: [etiquetaDescuento(descuento), descuento.nombre].filter(Boolean).join(' · '),
    };
    mejorId = descuento.id;
  }
  return mejor;
}

/**
 * El descuento que se aplica a un producto: de los vigentes que le tocan, el
 * que más descuenta; a igual monto, el más específico (producto, categoría,
 * catálogo) y después el id, para que siempre gane el mismo. Null si ninguno.
 */
export function mejorDescuento(
  descuentos: DescuentoParaAplicar[],
  producto: ProductoDeDescuento,
  precioCentavos: number,
  ahora: Date = new Date(),
): DescuentoAplicado | null {
  let mejor: { descuento: DescuentoParaAplicar; monto: number } | null = null;
  for (const descuento of descuentos) {
    if (!descuentoVigente(descuento, ahora) || !aplicaA(descuento, producto)) continue;
    const monto = montoDeDescuento(descuento, precioCentavos);
    if (monto === 0) continue;
    if (
      !mejor ||
      monto > mejor.monto ||
      (monto === mejor.monto &&
        (PRIORIDAD[alcanceDe(descuento)] < PRIORIDAD[alcanceDe(mejor.descuento)] ||
          (PRIORIDAD[alcanceDe(descuento)] === PRIORIDAD[alcanceDe(mejor.descuento)] &&
            descuento.id < mejor.descuento.id)))
    ) {
      mejor = { descuento, monto };
    }
  }
  if (!mejor) return null;
  return {
    descuentoId: mejor.descuento.id,
    alcance: alcanceDe(mejor.descuento),
    precioListaCentavos: precioCentavos,
    descuentoCentavos: mejor.monto,
    precioFinalCentavos: precioCentavos - mejor.monto,
    etiqueta: etiquetaDescuento(mejor.descuento, alcanceDe(mejor.descuento) === 'producto' ? producto.moneda : 'ARS'),
    nombre: mejor.descuento.nombre,
    hastaDia: diaDeHasta(mejor.descuento.hasta),
  };
}

/** "YYYY-MM-DD" del primer día de vigencia → el instante en que empieza (00:00 del negocio). */
export function inicioDeVigencia(dia: string): Date {
  return fechaEnDia(dia, '00:00');
}

/** "YYYY-MM-DD" del último día de vigencia (inclusive) → el instante en que termina: las 00:00 del día siguiente. */
export function finDeVigencia(dia: string): Date {
  return new Date(fechaEnDia(dia, '00:00').getTime() + MS_POR_DIA);
}

/** true si "AAAA-MM-DD" es un día que existe: "2026-02-31" o "2026-13-45" no (new Date los corre o da NaN). */
export function diaValido(dia: string): boolean {
  const fecha = inicioDeVigencia(dia);
  return !Number.isNaN(fecha.getTime()) && claveDia(fecha) === dia;
}

/** Inverso de inicioDeVigencia. */
export function diaDeDesde(desde: Date | null): string | null {
  return desde ? claveDia(desde) : null;
}

/** Inverso de finDeVigencia: el último día en que vale. */
export function diaDeHasta(hasta: Date | null): string | null {
  return hasta ? claveDia(new Date(hasta.getTime() - 1)) : null;
}

/** "31/10" de un "YYYY-MM-DD". */
export function diaCorto(dia: string): string {
  return `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
}

/** Lo que vuelve al modelo junto al precio: "20% off hasta el 31/10, promo \"Semana del mate\"". */
export function detalleParaElModelo(aplicado: DescuentoAplicado): string {
  return (
    aplicado.etiqueta +
    (aplicado.hastaDia ? ` hasta el ${diaCorto(aplicado.hastaDia)}` : '') +
    (aplicado.nombre ? `, promo ${JSON.stringify(aplicado.nombre)}` : '')
  );
}

/**
 * Por qué no se puede guardar un descuento, o null si está bien. Se usa en el
 * service además de class-validator, porque el tope depende del tipo y
 * `hasta` no puede ser anterior a `desde`.
 */
export function problemaDeDescuento(
  datos: {
    tipo: string;
    valor: number;
    lleva?: number | null;
    desde?: string | null;
    hasta?: string | null;
  },
  /** Sólo una promo (catálogo o categoría) puede ser "llevá X, pagá Y". */
  esPromocion: boolean = false,
): string | null {
  const tipos: readonly string[] = esPromocion ? TIPOS_PROMOCION : TIPOS_DESCUENTO;
  if (!tipos.includes(datos.tipo)) {
    return esPromocion ? 'El tipo de promoción es porcentaje, monto o llevá X, pagá Y.' : 'El tipo de descuento es porcentaje o monto.';
  }
  const problemaDeValor = datos.tipo === 'lleva_paga' ? problemaDeLlevaPaga(datos.lleva, datos.valor) : problemaDeMonto(datos);
  if (problemaDeValor) return problemaDeValor;
  for (const dia of [datos.desde, datos.hasta]) {
    if (dia && !diaValido(dia)) return `La fecha ${dia} no existe.`;
  }
  if (datos.desde && datos.hasta && datos.hasta < datos.desde) return 'La fecha "hasta" no puede ser anterior a "desde".';
  return null;
}

/** X (lleva) de 2 a LLEVA_MAX e Y (paga) de 1 a X − 1. */
function problemaDeLlevaPaga(lleva: number | null | undefined, paga: number): string | null {
  if (typeof lleva !== 'number' || !Number.isInteger(lleva) || lleva < 2 || lleva > LLEVA_MAX) {
    return `En "llevá X, pagá Y", X va de 2 a ${LLEVA_MAX}.`;
  }
  if (!Number.isInteger(paga) || paga < 1 || paga >= lleva) {
    return 'En "llevá X, pagá Y", Y tiene que ser al menos 1 y menor que X.';
  }
  return null;
}

/** Un porcentaje (1 a PORCENTAJE_MAX) o un monto positivo. */
function problemaDeMonto(datos: { tipo: string; valor: number }): string | null {
  if (!Number.isInteger(datos.valor) || datos.valor <= 0) return 'El descuento tiene que ser mayor que cero.';
  if (datos.tipo === 'porcentaje' && datos.valor > PORCENTAJE_MAX) {
    return `El porcentaje de descuento va de 1 a ${PORCENTAJE_MAX}.`;
  }
  return null;
}

/** Productos con descuento propio que `ver_descuentos` lista enteros; el resto se cuenta. */
export const MAX_DESCUENTOS_LISTADO = 20;

/** Un producto activo con su precio de lista. */
export type ProductoParaDescuentos = {
  id: string;
  nombre: string;
  categoria: string | null;
  moneda?: string;
  precioCentavos: number;
  /** Si hoy se puede comprar (hay stock, descontadas las reservas). */
  conStock: boolean;
};

/** Una promo de catálogo o de categoría que hoy le toca a algo que se puede comprar. */
export type PromocionVigente = {
  nombre: string;
  etiqueta: string;
  /** null = todo el catálogo. */
  categoria: string | null;
  hastaDia: string | null;
};

/** Un producto con su descuento propio, con el precio que se cobra de verdad. */
export type ProductoConDescuento = {
  nombre: string;
  /** Ausente = pesos. */
  moneda?: string;
  /** Lo que se cobra, con el descuento. */
  precioFinalCentavos: number;
  precioListaCentavos: number;
  aplicado: DescuentoAplicado;
};

export type DescuentosVigentes = {
  promociones: PromocionVigente[];
  productos: ProductoConDescuento[];
  /** Productos con descuento que no entraron en MAX_DESCUENTOS_LISTADO. */
  restantes: number;
};

export function hayDescuentosVigentes(vigentes: DescuentosVigentes): boolean {
  return vigentes.promociones.length > 0 || vigentes.productos.length > 0;
}

/**
 * Lo que devuelve `ver_descuentos`: todos los descuentos que hoy puede
 * aprovechar un cliente. Sólo cuentan los productos con stock (no tiene
 * sentido ofrecer un descuento de algo que no se puede comprar):
 *
 * - Las promos de catálogo y de categoría vigentes que descuentan algo en
 *   alguno de esos productos. Primero las de todo el catálogo.
 * - Los productos con descuento propio vigente, cada uno con el precio que se
 *   cobra de verdad: el de `mejorDescuento` sobre todos los descuentos, así que
 *   si una promo le conviene más al cliente, figura esa.
 */
export function descuentosParaElCliente(
  descuentos: DescuentoParaAplicar[],
  productos: ProductoParaDescuentos[],
  ahora: Date = new Date(),
): DescuentosVigentes {
  const conStock = productos.filter((producto) => producto.conStock);

  const promociones = descuentos
    .filter(
      (descuento) =>
        alcanceDe(descuento) !== 'producto' &&
        descuentoVigente(descuento, ahora) &&
        conStock.some(
          (producto) =>
            aplicaA(descuento, producto) &&
            (esLlevaPaga(descuento) || montoDeDescuento(descuento, producto.precioCentavos) > 0),
        ),
    )
    .sort(
      (a, b) =>
        PRIORIDAD[alcanceDe(b)] - PRIORIDAD[alcanceDe(a)] ||
        (a.categoria ?? '').localeCompare(b.categoria ?? '', 'es') ||
        a.nombre.localeCompare(b.nombre, 'es'),
    )
    .map((descuento) => ({
      nombre: descuento.nombre,
      etiqueta: etiquetaDescuento(descuento),
      categoria: descuento.categoria,
      hastaDia: diaDeHasta(descuento.hasta),
    }));

  const conDescuentoPropio = conStock.flatMap((producto) => {
    const propio = descuentos.some(
      (descuento) => descuento.productoId === producto.id && descuentoVigente(descuento, ahora),
    );
    if (!propio) return [];
    const aplicado = mejorDescuento(descuentos, producto, producto.precioCentavos, ahora);
    if (!aplicado) return [];
    return [
      {
        nombre: producto.nombre,
        moneda: monedaDe(producto.moneda),
        precioFinalCentavos: aplicado.precioFinalCentavos,
        precioListaCentavos: producto.precioCentavos,
        aplicado,
      },
    ];
  });

  return {
    promociones,
    productos: conDescuentoPropio.slice(0, MAX_DESCUENTOS_LISTADO),
    restantes: Math.max(conDescuentoPropio.length - MAX_DESCUENTOS_LISTADO, 0),
  };
}
