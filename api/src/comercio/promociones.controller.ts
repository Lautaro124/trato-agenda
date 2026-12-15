import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { User } from '../generated/prisma/client.js';
import { Seccion } from '../equipo/permisos.js';
import { PromocionesService, type ResumenPromociones } from './promociones.service.js';
import { AplicarAProductosDto } from './promociones.types.js';

/** El resumen de la pantalla de promociones y cuotas, scopeado al usuario de la sesión. */
@Seccion('catalogo')
@Controller('promociones')
@UseGuards(JwtAuthGuard)
export class PromocionesController {
  constructor(private readonly promociones: PromocionesService) {}

  @Get()
  resumen(@CurrentUser() user: User): Promise<ResumenPromociones> {
    return this.promociones.resumen(user.id);
  }

  /** Las mismas cuotas o el mismo descuento para los productos elegidos. */
  @Put('productos')
  aplicarAProductos(@CurrentUser() user: User, @Body() dto: AplicarAProductosDto): Promise<{ actualizados: number }> {
    return this.promociones.aplicarAProductos(user.id, dto);
  }
}
