import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { User } from '../generated/prisma/client.js';
import { EtiquetasService } from './etiquetas.service.js';
import type { EtiquetaTrato } from './etiquetas.rules.js';
import { CrearEtiquetaDto, EditarEtiquetaDto, EtiquetasTratoDto, type EtiquetaChatPublica } from './etiquetas.types.js';
import { Seccion } from '../equipo/permisos.js';

/** Las etiquetas manuales de chats del usuario autenticado. Ponerlas en un chat está en `/chats/:id/etiquetas`. */
@Seccion('chats')
@Controller('etiquetas')
@UseGuards(JwtAuthGuard)
export class EtiquetasController {
  constructor(private readonly etiquetas: EtiquetasService) {}

  @Get()
  listar(@CurrentUser() user: User): Promise<EtiquetaChatPublica[]> {
    return this.etiquetas.listar(user.id);
  }

  /** Qué etiquetas automáticas de Trato muestra la lista de chats (además de Todos, Vos y Bot). */
  @Get('trato')
  trato(@CurrentUser() user: User): Promise<EtiquetaTrato[]> {
    return this.etiquetas.trato(user.id);
  }

  @Put('trato')
  guardarTrato(@CurrentUser() user: User, @Body() dto: EtiquetasTratoDto): Promise<EtiquetaTrato[]> {
    return this.etiquetas.guardarTrato(user.id, dto.activas);
  }

  @Post()
  crear(@CurrentUser() user: User, @Body() dto: CrearEtiquetaDto): Promise<EtiquetaChatPublica> {
    return this.etiquetas.crear(user.id, dto);
  }

  @Patch(':id')
  editar(@CurrentUser() user: User, @Param('id') id: string, @Body() dto: EditarEtiquetaDto): Promise<EtiquetaChatPublica> {
    return this.etiquetas.editar(user.id, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  borrar(@CurrentUser() user: User, @Param('id') id: string): Promise<void> {
    return this.etiquetas.borrar(user.id, id);
  }
}
