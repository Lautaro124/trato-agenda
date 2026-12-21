import { Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentMiembro, CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { MiembroDeSesion } from '../equipo/permisos.js';
import type { User } from '../generated/prisma/client.js';
import { AprobacionesService, type DetalleAprobacion } from './aprobaciones.service.js';

/**
 * La pantalla `/confirmar/:id` de la web: el dueño confirma o rechaza un
 * cambio que pidió una app de IA sin confirmación nativa. Con la cookie de
 * sesión (los POST pasan por el chequeo de origen) y sin `@Seccion`: sólo el
 * dueño. El servicio vuelve a filtrar por `userId` y rechaza a los miembros.
 */
@Controller('mcp-aprobaciones')
@UseGuards(JwtAuthGuard)
export class AprobacionesMcpController {
  constructor(private readonly aprobaciones: AprobacionesService) {}

  @Get(':id')
  detalle(
    @CurrentUser() user: User,
    @CurrentMiembro() miembro: MiembroDeSesion | null,
    @Param('id') id: string,
  ): Promise<DetalleAprobacion> {
    return this.aprobaciones.detalle(user.id, miembro !== null, id);
  }

  @Post(':id/aprobar')
  aprobar(
    @CurrentUser() user: User,
    @CurrentMiembro() miembro: MiembroDeSesion | null,
    @Param('id') id: string,
  ): Promise<DetalleAprobacion> {
    return this.aprobaciones.aprobar(user.id, miembro !== null, id);
  }

  @Post(':id/rechazar')
  rechazar(
    @CurrentUser() user: User,
    @CurrentMiembro() miembro: MiembroDeSesion | null,
    @Param('id') id: string,
  ): Promise<DetalleAprobacion> {
    return this.aprobaciones.rechazar(user.id, miembro !== null, id);
  }
}
