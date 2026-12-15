import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { User } from '../generated/prisma/client.js';
import { Seccion } from '../equipo/permisos.js';
import { CuotasPromocionesService } from './cuotas-promociones.service.js';
import {
  ActivarCuotasPromocionDto,
  CuotasPromocionDto,
  type CuotasPromocionPublica,
} from './cuotas-promociones.types.js';

/** Cuotas de todo el catálogo o de una categoría, scopeadas al usuario de la sesión. */
@Seccion('catalogo')
@Controller('cuotas-promociones')
@UseGuards(JwtAuthGuard)
export class CuotasPromocionesController {
  constructor(private readonly cuotas: CuotasPromocionesService) {}

  @Get()
  listar(@CurrentUser() user: User): Promise<CuotasPromocionPublica[]> {
    return this.cuotas.listar(user.id);
  }

  @Post()
  crear(@CurrentUser() user: User, @Body() dto: CuotasPromocionDto): Promise<CuotasPromocionPublica> {
    return this.cuotas.crear(user.id, dto);
  }

  @Put(':id')
  actualizar(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: CuotasPromocionDto,
  ): Promise<CuotasPromocionPublica> {
    return this.cuotas.actualizar(user.id, id, dto);
  }

  @Patch(':id')
  activar(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: ActivarCuotasPromocionDto,
  ): Promise<CuotasPromocionPublica> {
    return this.cuotas.activar(user.id, id, dto.activo);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  eliminar(@CurrentUser() user: User, @Param('id') id: string): Promise<void> {
    return this.cuotas.eliminar(user.id, id);
  }
}
