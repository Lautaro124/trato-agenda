import {
  ConflictException,
  Controller,
  DefaultValuePipe,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { Seccion } from '../equipo/permisos.js';
import type { User } from '../generated/prisma/client.js';
import {
  SuscripcionesClientesService,
  SuscripcionRechazadaError,
  SUSCRIPTORES_POR_PAGINA,
  type SuscripcionConCobros,
} from './suscripciones-clientes.service.js';
import { precioContratado, type EstadoSuscripcionCliente } from './suscripciones-clientes.rules.js';

/** Lo que ve el dueño de un suscriptor. Sin el email ni los ids de Mercado Pago. */
export type SuscriptorPublico = {
  id: string;
  estado: EstadoSuscripcionCliente;
  nombreProducto: string;
  /** Ya escrito, con cada cuánto se cobra. */
  precio: string;
  nombreCliente: string | null;
  telefonoCliente: string | null;
  cobros: number | null;
  cobrosHechos: number;
  proximoCobroAt: Date | null;
  finalizadaAt: Date | null;
  createdAt: Date;
  /** Contratada desde el banco de pruebas del Home: Mercado Pago la cobra igual. */
  dePrueba: boolean;
  /** false si la cobra una cuenta de Mercado Pago que ya no está conectada: acá no se puede leer ni cancelar. */
  conectada: boolean;
};

export type ListadoSuscriptores = {
  suscripciones: SuscriptorPublico[];
  total: number;
  activas: number;
  pagina: number;
  porPagina: number;
};

function aPublico(suscripcion: SuscripcionConCobros, mpUserId: string | null): SuscriptorPublico {
  return {
    id: suscripcion.id,
    estado: suscripcion.estado as EstadoSuscripcionCliente,
    nombreProducto: suscripcion.nombreProducto,
    precio: precioContratado(suscripcion),
    nombreCliente: suscripcion.nombreCliente,
    telefonoCliente: suscripcion.telefonoCliente,
    cobros: suscripcion.cobros,
    cobrosHechos: suscripcion._count.ventas,
    proximoCobroAt: suscripcion.proximoCobroAt,
    finalizadaAt: suscripcion.finalizadaAt,
    createdAt: suscripcion.createdAt,
    dePrueba: suscripcion.dePrueba,
    conectada: suscripcion.mpUserId === mpUserId,
  };
}

/** Las suscripciones que los clientes contrataron por el chat. */
@Seccion('ventas')
@Controller('suscripciones-clientes')
@UseGuards(JwtAuthGuard)
export class SuscripcionesClientesController {
  constructor(private readonly suscripciones: SuscripcionesClientesService) {}

  @Get()
  async listar(
    @CurrentUser() user: User,
    @Query('pagina', new DefaultValuePipe(1), ParseIntPipe) pagina: number,
  ): Promise<ListadoSuscriptores> {
    const actual = Math.min(Math.max(pagina, 1), 10_000);
    const { suscripciones, total, activas, mpUserId } = await this.suscripciones.listar(user.id, actual);
    return {
      suscripciones: suscripciones.map((suscripcion) => aPublico(suscripcion, mpUserId)),
      total,
      activas,
      pagina: actual,
      porPagina: SUSCRIPTORES_POR_PAGINA,
    };
  }

  /** Mercado Pago deja de cobrarle a ese cliente. No tiene vuelta atrás. */
  @Post(':id/cancelar')
  async cancelar(@CurrentUser() user: User, @Param('id') id: string): Promise<{ cancelada: true }> {
    try {
      if (!(await this.suscripciones.cancelarDelDueno(user.id, id))) {
        throw new NotFoundException('No hay una suscripción activa con ese id.');
      }
      return { cancelada: true };
    } catch (error) {
      if (error instanceof SuscripcionRechazadaError) throw new ConflictException(error.message);
      throw error;
    }
  }
}
