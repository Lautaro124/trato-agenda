import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MAX_CUOTAS_PROMOCIONES, normalizarCuotasPromocion } from './condiciones-pago.rules.js';
import {
  aCuotasPromocionPublica,
  type CuotasPromocionDto,
  type CuotasPromocionPublica,
} from './cuotas-promociones.types.js';

/**
 * Las cuotas de todo el catálogo o de una categoría. Las cuotas propias de
 * cada producto se guardan con el producto (ProductosService) y no pasan por
 * acá. Todo por `userId`: una cuenta nunca toca las de otra.
 */
@Injectable()
export class CuotasPromocionesService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(userId: string): Promise<CuotasPromocionPublica[]> {
    const filas = await this.prisma.cuotasPromocion.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return filas.map(aCuotasPromocionPublica);
  }

  async crear(userId: string, dto: CuotasPromocionDto): Promise<CuotasPromocionPublica> {
    const datos = desdeDto(dto);
    const cantidad = await this.prisma.cuotasPromocion.count({ where: { userId } });
    if (cantidad >= MAX_CUOTAS_PROMOCIONES) {
      throw new ConflictException(`Llegaste al máximo de ${MAX_CUOTAS_PROMOCIONES} planes de cuotas: borrá alguno que ya no uses.`);
    }
    return aCuotasPromocionPublica(await this.prisma.cuotasPromocion.create({ data: { userId, ...datos } }));
  }

  actualizar(userId: string, id: string, dto: CuotasPromocionDto): Promise<CuotasPromocionPublica> {
    return this.escribirPropia(userId, id, desdeDto(dto));
  }

  activar(userId: string, id: string, activo: boolean): Promise<CuotasPromocionPublica> {
    return this.escribirPropia(userId, id, { activo });
  }

  async eliminar(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.cuotasPromocion.deleteMany({ where: { id, userId } });
    if (count === 0) throw new NotFoundException('No existe ese plan de cuotas.');
  }

  /** El filtro por cuenta va en la misma escritura. */
  private async escribirPropia(
    userId: string,
    id: string,
    data: Prisma.CuotasPromocionUpdateManyMutationInput,
  ): Promise<CuotasPromocionPublica> {
    const { count } = await this.prisma.cuotasPromocion.updateMany({ where: { id, userId }, data });
    if (count === 0) throw new NotFoundException('No existe ese plan de cuotas.');
    return aCuotasPromocionPublica(await this.prisma.cuotasPromocion.findUniqueOrThrow({ where: { id } }));
  }
}

function desdeDto(dto: CuotasPromocionDto) {
  const valida = normalizarCuotasPromocion(dto);
  if ('error' in valida) throw new BadRequestException(valida.error);
  return {
    categoria: dto.categoria?.trim() || null,
    recargoPorcentaje: valida.recargoPorcentaje,
    planes: valida.planes,
    activo: dto.activo ?? true,
  };
}
