import { Body, Controller, Get, HttpCode, HttpStatus, Post, Sse, UseGuards, type MessageEvent } from '@nestjs/common';
import { IsBoolean } from 'class-validator';
import type { Observable } from 'rxjs';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { SolicitarCodigoDto } from '../auth/whatsapp-auth.controller.js';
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

  @Post('link/start')
  @HttpCode(HttpStatus.ACCEPTED)
  startLink(@CurrentUser() user: User): Promise<void> {
    return this.whatsappService.startLink(user.id);
  }

  /** Vincular desde el mismo celular: devuelve el código para ingresar en WhatsApp. */
  @Post('link/codigo')
  @HttpCode(HttpStatus.OK)
  async pedirCodigo(@CurrentUser() user: User, @Body() dto: SolicitarCodigoDto): Promise<{ codigo: string }> {
    return { codigo: await this.whatsappService.pedirCodigo(user.id, dto.telefono) };
  }

  @Sse('link/stream')
  linkStream(@CurrentUser() user: User): Observable<MessageEvent> {
    return this.whatsappService.linkEvents$(user.id);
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
