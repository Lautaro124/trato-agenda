import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import type { Descuento, Prisma } from '../generated/prisma/client.js';
import { LARGOS, PRECIO_MAX_PESOS } from './catalogo.rules.js';
import {
  alcanceDe,
  diaDeDesde,
  diaDeHasta,
  etiquetaDescuento,
  LLEVA_MAX,
  TIPOS_DESCUENTO,
  TIPOS_PROMOCION,
  type AlcanceDescuento,
  type DescuentoAplicado,
  type DescuentoParaAplicar,
  type TipoDescuento,
  type TipoPromocion,
} from './descuentos.rules.js';

const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** Largo máximo del nombre de una promo. */
export const LARGO_NOMBRE_PROMOCION = 60;

/** El descuento del formulario de un producto (dentro de `GuardarProductoDto`). */
export class DescuentoProductoDto {
  @IsIn(TIPOS_DESCUENTO)
  tipo!: TipoDescuento;

  /** Porcentaje (1 a PORCENTAJE_MAX) o centavos; el tope por tipo lo chequea problemaDeDescuento. */
  @IsInt()
  @Min(1)
  @Max(PRECIO_MAX_PESOS * 100)
  valor!: number;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;

  /** Primer día de vigencia, "AAAA-MM-DD" en la zona del negocio. null = desde ya. */
  @IsOptional()
  @ValidateIf((_, valor) => valor !== null)
  @Matches(DIA, { message: 'desde tiene que ser AAAA-MM-DD.' })
  desde?: string | null;

  /** Último día de vigencia (inclusive). null = no vence. */
  @IsOptional()
  @ValidateIf((_, valor) => valor !== null)
  @Matches(DIA, { message: 'hasta tiene que ser AAAA-MM-DD.' })
  hasta?: string | null;
}

/**
 * Body de `POST /descuentos` y `PUT /descuentos/:id`: una promo de todo el
 * catálogo o de una categoría. Además de porcentaje y monto, puede ser
 * "llevá X, pagá Y" (`lleva` = X, `valor` = Y).
 */
export class PromocionDto {
  @IsIn(TIPOS_PROMOCION)
  tipo!: TipoPromocion;

  /** Porcentaje, centavos o, en "lleva_paga", las unidades que se pagan; los topes los chequea problemaDeDescuento. */
  @IsInt()
  @Min(1)
  @Max(PRECIO_MAX_PESOS * 100)
  valor!: number;

  /** Sólo en "lleva_paga": las unidades que se llevan. */
  @IsOptional()
  @ValidateIf((_, valor) => valor !== null)
  @IsInt()
  @Min(2)
  @Max(LLEVA_MAX)
  lleva?: number | null;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;

  @IsOptional()
  @ValidateIf((_, valor) => valor !== null)
  @Matches(DIA, { message: 'desde tiene que ser AAAA-MM-DD.' })
  desde?: string | null;

  @IsOptional()
  @ValidateIf((_, valor) => valor !== null)
  @Matches(DIA, { message: 'hasta tiene que ser AAAA-MM-DD.' })
  hasta?: string | null;

  @IsString()
  @MinLength(2)
  @MaxLength(LARGO_NOMBRE_PROMOCION)
  nombre!: string;

  /** null o ausente = todo el catálogo. */
  @IsOptional()
  @ValidateIf((_, valor) => valor !== null)
  @IsString()
  @MaxLength(LARGOS.categoria)
  categoria?: string | null;
}

/** Body de `PATCH /descuentos/:id`: pausar o reactivar sin tocar el resto. */
export class ActivarPromocionDto {
  @IsBoolean()
  activo!: boolean;
}

/** Lo que ve el dueño de un descuento. Las fechas vuelven como días, igual que se cargaron. */
export type DescuentoPublico = {
  id: string;
  alcance: AlcanceDescuento;
  nombre: string;
  categoria: string | null;
  tipo: TipoPromocion;
  valor: number;
  /** Sólo en "lleva_paga"; null en los demás. */
  lleva: number | null;
  activo: boolean;
  desde: string | null;
  hasta: string | null;
  etiqueta: string;
};

/** `moneda`: la del producto, para la etiqueta de un monto fijo propio (las promos son en pesos). */
export function aDescuentoPublico(descuento: Descuento, moneda: string = 'ARS'): DescuentoPublico {
  return {
    id: descuento.id,
    alcance: alcanceDe(descuento),
    nombre: descuento.nombre,
    categoria: descuento.categoria,
    tipo: descuento.tipo as TipoPromocion,
    valor: descuento.valor,
    lleva: descuento.lleva,
    activo: descuento.activo,
    desde: diaDeDesde(descuento.desde),
    hasta: diaDeHasta(descuento.hasta),
    etiqueta: etiquetaDescuento(descuento, moneda),
  };
}

/** El descuento que le toca a un producto, como lo ven el panel y la prueba de búsqueda. */
export type DescuentoDeProducto = Pick<DescuentoAplicado, 'alcance' | 'etiqueta' | 'nombre' | 'hastaDia' | 'descuentoCentavos'>;

export function aDescuentoDeProducto(aplicado: DescuentoAplicado | null): DescuentoDeProducto | null {
  if (!aplicado) return null;
  return {
    alcance: aplicado.alcance,
    etiqueta: aplicado.etiqueta,
    nombre: aplicado.nombre,
    hastaDia: aplicado.hastaDia,
    descuentoCentavos: aplicado.descuentoCentavos,
  };
}

type LectorDeDescuentos = { descuento: Pick<Prisma.TransactionClient['descuento'], 'findMany'> };

/**
 * Los descuentos activos que pueden tocarle a estos productos: los propios de
 * cada uno y las promos de la cuenta. La vigencia por fecha y la categoría se
 * resuelven en mejorDescuento, en código. Sirve dentro de una transacción.
 */
export function descuentosActivos(
  db: LectorDeDescuentos,
  userId: string,
  productoIds: string[],
): Promise<DescuentoParaAplicar[]> {
  return db.descuento.findMany({
    where: {
      userId,
      activo: true,
      OR: [{ productoId: null }, ...(productoIds.length > 0 ? [{ productoId: { in: productoIds } }] : [])],
    },
    orderBy: { id: 'asc' },
  });
}
