import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  filaDeCobroManual,
  leerCondiciones,
  normalizarCondiciones,
  type CondicionesPago,
} from './condiciones-pago.rules.js';
import { SELECT_ASISTENTES, tieneAsistente } from '../agents/asistentes.rules.js';

export class CondicionesInvalidasError extends Error {}

/**
 * Descuento en efectivo y forma de cobro de un comercio (LAU-34): /cuenta en
 * la web. Las cuotas son de cada producto (productos.service.ts).
 * Sólo para cuentas de ventas (409 si no); todo por `userId`.
 */
@Injectable()
export class CondicionesPagoService {
  constructor(private readonly prisma: PrismaService) {}

  async obtener(userId: string): Promise<CondicionesPago> {
    await this.exigirVentas(userId);
    return this.condiciones(userId);
  }

  /** Las guardadas, para el asistente. */
  async condiciones(userId: string): Promise<CondicionesPago> {
    return leerCondiciones(await this.prisma.condicionesPago.findUnique({ where: { userId } }));
  }

  /**
   * Cada pantalla guarda lo suyo (el descuento en Productos, el cobro en
   * Cuenta): lo que no viene en la entrada se deja como estaba.
   */
  async guardar(
    userId: string,
    entrada: { descuentoEfectivoPorcentaje?: unknown; cobroManual?: unknown; ofreceLink?: unknown },
  ): Promise<CondicionesPago> {
    await this.exigirVentas(userId);
    const actuales = await this.condiciones(userId);
    const resultado = normalizarCondiciones({
      descuentoEfectivoPorcentaje:
        entrada.descuentoEfectivoPorcentaje === undefined
          ? actuales.descuentoEfectivoPorcentaje
          : entrada.descuentoEfectivoPorcentaje,
      cobroManual: entrada.cobroManual === undefined ? actuales.cobroManual : entrada.cobroManual,
      ofreceLink: entrada.ofreceLink === undefined ? actuales.ofreceLink : entrada.ofreceLink,
    });
    if ('error' in resultado) throw new CondicionesInvalidasError(resultado.error);
    const datos = {
      descuentoEfectivoPorcentaje: resultado.condiciones.descuentoEfectivoPorcentaje,
      ...filaDeCobroManual(resultado.condiciones.cobroManual),
      ofreceLink: resultado.condiciones.ofreceLink,
    };
    await this.prisma.condicionesPago.upsert({ where: { userId }, create: { userId, ...datos }, update: datos });
    return resultado.condiciones;
  }

  private async exigirVentas(userId: string): Promise<void> {
    const agent = await this.prisma.agent.findUnique({ where: { userId }, select: SELECT_ASISTENTES });
    if (!tieneAsistente(agent, 'ventas')) {
      throw new ConflictException('Las formas de pago son para las cuentas que venden.');
    }
  }
}
