import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import type { CuotasPromocion, Prisma } from '../generated/prisma/client.js';
import { LARGOS } from './catalogo.rules.js';
import {
  MAX_CUOTAS,
  MIN_CUOTAS,
  RECARGO_MAX_PORCENTAJE,
  type CuotasPromocionParaAplicar,
} from './condiciones-pago.rules.js';

/** Body de `POST /cuotas-promociones` y `PUT /cuotas-promociones/:id`. */
export class CuotasPromocionDto {
  /** null o ausente = todo el catálogo. */
  @IsOptional()
  @ValidateIf((_, valor) => valor !== null)
  @IsString()
  @MaxLength(LARGOS.categoria)
  categoria?: string | null;

  /** 0 = sin interés. */
  @IsInt()
  @Min(0)
  @Max(RECARGO_MAX_PORCENTAJE)
  recargoPorcentaje!: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_CUOTAS - MIN_CUOTAS + 1)
  @IsInt({ each: true })
  @Min(MIN_CUOTAS, { each: true })
  @Max(MAX_CUOTAS, { each: true })
  planes!: number[];

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

/** Body de `PATCH /cuotas-promociones/:id`: pausar o reactivar. */
export class ActivarCuotasPromocionDto {
  @IsBoolean()
  activo!: boolean;
}

/** Lo que ve el dueño de una promoción de cuotas. */
export type CuotasPromocionPublica = {
  id: string;
  categoria: string | null;
  recargoPorcentaje: number;
  planes: number[];
  activo: boolean;
};

export function aCuotasPromocionPublica(fila: CuotasPromocion): CuotasPromocionPublica {
  return {
    id: fila.id,
    categoria: fila.categoria,
    recargoPorcentaje: fila.recargoPorcentaje,
    planes: fila.planes,
    activo: fila.activo,
  };
}

type LectorDeCuotas = { cuotasPromocion: Pick<Prisma.TransactionClient['cuotasPromocion'], 'findMany'> };

/**
 * Las promociones de cuotas activas de la cuenta. La categoría se resuelve en
 * cuotasDePromociones, en código. Sirve dentro de una transacción.
 */
export function cuotasPromocionesActivas(db: LectorDeCuotas, userId: string): Promise<CuotasPromocionParaAplicar[]> {
  return db.cuotasPromocion.findMany({
    where: { userId, activo: true },
    select: { id: true, categoria: true, recargoPorcentaje: true, planes: true, activo: true },
    orderBy: { id: 'asc' },
  });
}
