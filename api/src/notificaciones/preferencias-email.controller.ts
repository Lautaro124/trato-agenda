import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { IsBoolean, ValidateIf } from 'class-validator';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { User } from '../generated/prisma/client.js';
import { NotificacionesService, type PreferenciasDeEmail } from './notificaciones.service.js';

/** No es IsOptional: ése también deja pasar null, y las columnas no lo aceptan. */
const siViene = ValidateIf((_, valor) => valor !== undefined);

/** Body de `PUT /notificaciones/email`: sólo los grupos que cambian. */
export class ActualizarPreferenciasEmailDto {
  @siViene
  @IsBoolean()
  ventas?: boolean;

  @siViene
  @IsBoolean()
  clientes?: boolean;

  @siViene
  @IsBoolean()
  negocio?: boolean;
}

/**
 * Qué avisos llegan también por email, que se elige en Configuración. Aparte de
 * NotificacionesController porque es sólo del dueño: la campanita la ve todo el equipo.
 */
@Controller('notificaciones/email')
@UseGuards(JwtAuthGuard)
export class PreferenciasEmailController {
  constructor(private readonly notificaciones: NotificacionesService) {}

  @Get()
  leer(@CurrentUser() user: User): Promise<PreferenciasDeEmail> {
    return this.notificaciones.preferenciasDeEmail(user.id);
  }

  @Put()
  actualizar(@CurrentUser() user: User, @Body() dto: ActualizarPreferenciasEmailDto): Promise<PreferenciasDeEmail> {
    return this.notificaciones.actualizarPreferenciasDeEmail(user.id, dto);
  }
}
