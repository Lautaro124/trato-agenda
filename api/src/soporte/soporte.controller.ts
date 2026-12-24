import { Body, Controller, Get, HttpCode, HttpStatus, Param, Put, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { Seccion } from '../equipo/permisos.js';
import type { User } from '../generated/prisma/client.js';
import type { TipoTicket } from './soporte.rules.js';
import { SoporteService } from './soporte.service.js';
import { CambiarEstadoTicketDto, GuardarTiposTicketDto, ListarTicketsDto, type TicketPublico } from './soporte.types.js';

/** Los tickets del asistente de soporte: sus tipos y los que ya abrió. */
@Seccion('soporte')
@Controller('soporte')
@UseGuards(JwtAuthGuard)
export class SoporteController {
  constructor(private readonly soporte: SoporteService) {}

  @Get('tipos')
  async tipos(@CurrentUser() user: User): Promise<{ tipos: TipoTicket[] }> {
    return { tipos: await this.soporte.tipos(user.id) };
  }

  @Put('tipos')
  async guardarTipos(@CurrentUser() user: User, @Body() dto: GuardarTiposTicketDto): Promise<{ tipos: TipoTicket[] }> {
    return { tipos: await this.soporte.guardarTipos(user.id, dto.tipos) };
  }

  @Get('tickets')
  listar(@CurrentUser() user: User, @Query() { estado }: ListarTicketsDto): Promise<{ tickets: TicketPublico[]; abiertos: number }> {
    return this.soporte.listar(user.id, estado);
  }

  @Put('tickets/:id/estado')
  @HttpCode(HttpStatus.NO_CONTENT)
  cambiarEstado(@CurrentUser() user: User, @Param('id') id: string, @Body() dto: CambiarEstadoTicketDto): Promise<void> {
    return this.soporte.cambiarEstado(user.id, id, dto.estado);
  }
}
