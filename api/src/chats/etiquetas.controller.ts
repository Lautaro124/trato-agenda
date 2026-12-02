import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { User } from '../generated/prisma/client.js';
import { EtiquetasService } from './etiquetas.service.js';
import { CrearEtiquetaDto, EditarEtiquetaDto, type EtiquetaChatPublica } from './etiquetas.types.js';

/** Las etiquetas manuales de chats del usuario autenticado. Ponerlas en un chat está en `/chats/:id/etiquetas`. */
@Controller('etiquetas')
@UseGuards(JwtAuthGuard)
export class EtiquetasController {
  constructor(private readonly etiquetas: EtiquetasService) {}

  @Get()
  listar(@CurrentUser() user: User): Promise<EtiquetaChatPublica[]> {
    return this.etiquetas.listar(user.id);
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
