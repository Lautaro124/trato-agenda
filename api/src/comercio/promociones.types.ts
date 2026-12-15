import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsObject, IsOptional, IsString, MaxLength, ValidateIf, ValidateNested } from 'class-validator';
import { DescuentoProductoDto } from './descuentos.types.js';

/** Productos que se pueden cambiar de una vez desde Promociones y cuotas. */
export const MAX_PRODUCTOS_A_LA_VEZ = 100;

/**
 * Body de `PUT /promociones/productos`: las mismas cuotas o el mismo descuento
 * propios para varios productos. Igual que en el editor del producto, null
 * los quita y ausente no los toca.
 */
export class AplicarAProductosDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_PRODUCTOS_A_LA_VEZ)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  productoIds!: string[];

  /** CuotasProducto; la forma la valida normalizarCuotasProducto con cada producto. */
  @IsOptional()
  @ValidateIf((_, valor) => valor !== null)
  @IsObject()
  cuotas?: Record<string, unknown> | null;

  @IsOptional()
  @ValidateIf((_, valor) => valor !== null)
  @ValidateNested()
  @Type(() => DescuentoProductoDto)
  descuento?: DescuentoProductoDto | null;
}
