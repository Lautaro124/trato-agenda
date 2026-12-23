import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { monedaDe, type Moneda } from './catalogo.rules.js';
import { describirCuotas, leerCondiciones, leerCuotasProducto, normalizarCuotasProducto } from './condiciones-pago.rules.js';
import { aCuotasPromocionPublica, type CuotasPromocionPublica } from './cuotas-promociones.types.js';
import { aDescuentoPublico, type DescuentoPublico } from './descuentos.types.js';
import { descuentoDesdeDto, type DescuentoAGuardar } from './productos.service.js';
import type { AplicarAProductosDto } from './promociones.types.js';

/** Productos con descuento o cuotas propios que lista el resumen; el resto se cuenta. */
export const MAX_PRODUCTOS_RESUMEN = 100;

/** Un producto con descuento o cuotas propios, como lo lista la pantalla. */
export type ProductoConCondiciones = {
  id: string;
  nombre: string;
  precioCentavos: number;
  moneda: Moneda;
  /** Su descuento propio (activo o pausado), o null. */
  descuento: Pick<DescuentoPublico, 'etiqueta' | 'activo' | 'hasta'> | null;
  /** "3 o 6 cuotas sin interés", o null si no tiene cuotas propias válidas. */
  cuotas: string | null;
};

/** Una zona de envío que tiene envío gratis desde un monto (se configura en Envíos). */
export type EnvioGratis = { zonaId: string; nombre: string; gratisDesdeCentavos: number; moneda: Moneda; activa: boolean };

/** Lo que muestra la pantalla de promociones y cuotas, en una sola lectura. */
export type ResumenPromociones = {
  promociones: DescuentoPublico[];
  cuotas: CuotasPromocionPublica[];
  /** El descuento por pagar en efectivo (condiciones de pago), o null. */
  efectivoPorcentaje: number | null;
  productos: ProductoConCondiciones[];
  /** Productos con descuento o cuotas propios que no entraron en MAX_PRODUCTOS_RESUMEN. */
  productosRestantes: number;
  enviosGratis: EnvioGratis[];
};

/**
 * La pantalla de promociones y cuotas: junta lo que ya se guarda en otros
 * lados (promos, cuotas de catálogo, efectivo, lo propio de cada producto y
 * el envío gratis de las zonas) para verlo en un solo lugar. Sólo lee; cada
 * cosa se edita con su endpoint. Todo por `userId`.
 */
@Injectable()
export class PromocionesService {
  constructor(private readonly prisma: PrismaService) {}

  async resumen(userId: string): Promise<ResumenPromociones> {
    const conCondiciones: Prisma.ProductoWhereInput = {
      userId,
      activo: true,
      OR: [{ descuento: { isNot: null } }, { NOT: { cuotas: { equals: Prisma.DbNull } } }],
    };
    const [promociones, cuotas, condiciones, productos, totalProductos, zonas, envios] = await Promise.all([
      this.prisma.descuento.findMany({ where: { userId, productoId: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
      this.prisma.cuotasPromocion.findMany({ where: { userId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
      this.prisma.condicionesPago.findUnique({ where: { userId } }),
      this.prisma.producto.findMany({
        where: conCondiciones,
        select: { id: true, nombre: true, precioCentavos: true, moneda: true, cuotas: true, descuento: true },
        orderBy: [{ nombre: 'asc' }, { id: 'asc' }],
        take: MAX_PRODUCTOS_RESUMEN,
      }),
      this.prisma.producto.count({ where: conCondiciones }),
      this.prisma.zonaEnvio.findMany({
        where: { userId, gratisDesdeCentavos: { not: null } },
        select: { id: true, nombre: true, gratisDesdeCentavos: true, activa: true },
        orderBy: [{ nombre: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.configuracionEnvios.findUnique({ where: { userId }, select: { moneda: true } }),
    ]);
    return {
      promociones: promociones.map((descuento) => aDescuentoPublico(descuento)),
      cuotas: cuotas.map(aCuotasPromocionPublica),
      efectivoPorcentaje: leerCondiciones(condiciones).descuentoEfectivoPorcentaje,
      productos: productos.map((producto) => {
        const moneda = monedaDe(producto.moneda);
        const propias = leerCuotasProducto(producto.cuotas, producto.precioCentavos, moneda);
        const descuento = producto.descuento ? aDescuentoPublico(producto.descuento, moneda) : null;
        return {
          id: producto.id,
          nombre: producto.nombre,
          precioCentavos: producto.precioCentavos,
          moneda,
          descuento: descuento && { etiqueta: descuento.etiqueta, activo: descuento.activo, hasta: descuento.hasta },
          cuotas: propias ? describirCuotas(propias, moneda) : null,
        };
      }),
      productosRestantes: Math.max(totalProductos - MAX_PRODUCTOS_RESUMEN, 0),
      enviosGratis: zonas.map((zona) => ({
        zonaId: zona.id,
        nombre: zona.nombre,
        gratisDesdeCentavos: zona.gratisDesdeCentavos as number,
        moneda: monedaDe(envios?.moneda),
        activa: zona.activa,
      })),
    };
  }
  /**
   * Pone las mismas cuotas o el mismo descuento como propios de varios
   * productos (los que el dueño elige en la pantalla). Se guarda igual que
   * desde el editor de cada producto: null los quita, ausente no los toca.
   * Todo o nada: si un producto no es de la cuenta o no admite las cuotas
   * (dólares), no se cambia ninguno.
   */
  aplicarAProductos(userId: string, dto: AplicarAProductosDto): Promise<{ actualizados: number }> {
    if (dto.cuotas === undefined && dto.descuento === undefined) {
      throw new BadRequestException('Elegí cuotas o un descuento para aplicar.');
    }
    const ids = [...new Set(dto.productoIds)];
    const descuento = dto.descuento === undefined ? undefined : dto.descuento && descuentoDesdeDto(dto.descuento);
    return this.prisma.$transaction(async (tx) => {
      const productos = await tx.producto.findMany({
        where: { userId, id: { in: ids } },
        select: { id: true, nombre: true, precioCentavos: true, moneda: true, suscripcion: true },
      });
      if (productos.length !== ids.length) throw new NotFoundException('Algún producto ya no existe.');
      const suscripcion = productos.find((producto) => producto.suscripcion !== null);
      if (suscripcion) throw new BadRequestException(`${suscripcion.nombre}: una suscripción no lleva cuotas ni descuento.`);
      for (const producto of productos) {
        if (dto.cuotas !== undefined) {
          const resultado = normalizarCuotasProducto(dto.cuotas, producto.precioCentavos, monedaDe(producto.moneda));
          if ('error' in resultado) throw new BadRequestException(`${producto.nombre}: ${resultado.error}`);
          await tx.producto.updateMany({
            where: { id: producto.id, userId },
            data: { cuotas: resultado.cuotas ?? Prisma.DbNull },
          });
        }
        if (descuento !== undefined) await guardarDescuentoPropio(tx, userId, producto, descuento);
      }
      return { actualizados: productos.length };
    });
  }
}

/** El descuento propio de un producto: null lo borra; un monto no puede comerse el precio. */
async function guardarDescuentoPropio(
  tx: Prisma.TransactionClient,
  userId: string,
  producto: { id: string; nombre: string; precioCentavos: number },
  descuento: DescuentoAGuardar | null,
): Promise<void> {
  if (descuento === null) {
    await tx.descuento.deleteMany({ where: { productoId: producto.id, userId } });
    return;
  }
  if (descuento.tipo === 'monto' && descuento.valor >= producto.precioCentavos) {
    throw new BadRequestException(`${producto.nombre}: el descuento es igual o mayor que el precio.`);
  }
  await tx.descuento.upsert({
    where: { productoId: producto.id },
    create: { userId, productoId: producto.id, ...descuento },
    update: descuento,
  });
}
