import { Body, Controller, Get, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { IsBoolean } from 'class-validator';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { User } from '../generated/prisma/client.js';
import { WhatsappService } from './whatsapp.service.js';
import type { WhatsappStatus } from './whatsapp.types.js';
import { LECTURA_COMUN, Seccion } from '../equipo/permisos.js';

export class PausarAutomatizacionDto {
  @IsBoolean()
  pausada!: boolean;
}

@Controller('whatsapp')
@UseGuards(JwtAuthGuard)
export class WhatsappController {
  constructor(private readonly whatsappService: WhatsappService) {}

  @Seccion(LECTURA_COMUN)
  @Get('status')
  status(@CurrentUser() user: User): Promise<WhatsappStatus> {
    return this.whatsappService.status(user.id);
  }

  /**
   * Pausa o reanuda las respuestas automáticas (LAU-110): la contingencia de
   * atención manual. WhatsApp sigue vinculado y Chats sigue andando.
   */
  @Post('automatizacion')
  @HttpCode(HttpStatus.OK)
  pausarAutomatizacion(@CurrentUser() user: User, @Body() dto: PausarAutomatizacionDto): Promise<WhatsappStatus> {
    return this.whatsappService.pausarAutomatizacion(user.id, dto.pausada);
  }

  @Post('unlink')
  @HttpCode(HttpStatus.NO_CONTENT)
  unlink(@CurrentUser() user: User): Promise<void> {
    return this.whatsappService.unlink(user.id);
  }
}
