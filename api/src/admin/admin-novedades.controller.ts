import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  UnprocessableEntityException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { MAX_BYTES_SUBIDA } from '../comercio/imagenes.rules.js';
import type { User } from '../generated/prisma/client.js';
import type { EmailRenderizado } from '../novedades/plantilla.js';
import { AdminGuard } from './admin.guard.js';
import { AdminNovedadesService, type DetalleEdicion, type ResumenEdicion } from './admin-novedades.service.js';

const SUBIDA = FileInterceptor('imagen', { limits: { fileSize: MAX_BYTES_SUBIDA, files: 1, fields: 0, parts: 1 } });

/**
 * El contenido llega como JSON libre a propósito: lo valida y normaliza
 * normalizarContenido (novedades.rules.ts), que es la regla de verdad.
 */
type ConContenido = { contenido?: unknown };

/** Panel de administrador de los emails de novedades. Sólo ADMIN_EMAILS. */
@Controller('admin/novedades')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminNovedadesController {
  constructor(private readonly novedades: AdminNovedadesService) {}

  @Get()
  async listar(): Promise<{ ediciones: ResumenEdicion[] }> {
    return { ediciones: await this.novedades.listar() };
  }

  @Get('destinatarios')
  destinatarios(): Promise<{ total: number }> {
    return this.novedades.destinatarios();
  }

  @Post()
  crear(@Body() cuerpo: ConContenido | undefined): Promise<DetalleEdicion> {
    return this.novedades.crear(cuerpo?.contenido);
  }

  @Post('vista-previa')
  @HttpCode(HttpStatus.OK)
  vistaPrevia(@CurrentUser() user: User, @Body() cuerpo: ConContenido | undefined): EmailRenderizado {
    return this.novedades.vistaPrevia(cuerpo?.contenido, user);
  }

  /** Recomprimida: nunca se guarda el archivo tal como llegó. */
  @Post('imagenes')
  @UseInterceptors(SUBIDA)
  subirImagen(@UploadedFile() archivo: { buffer: Buffer } | undefined): Promise<{ id: string; url: string }> {
    if (!archivo) throw new UnprocessableEntityException('Falta la imagen.');
    return this.novedades.subirImagen(archivo.buffer);
  }

  @Get(':id')
  obtener(@Param('id') id: string): Promise<DetalleEdicion> {
    return this.novedades.obtener(id);
  }

  @Put(':id')
  guardar(@Param('id') id: string, @Body() cuerpo: ConContenido | undefined): Promise<DetalleEdicion> {
    return this.novedades.guardar(id, cuerpo?.contenido);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  borrar(@Param('id') id: string): Promise<void> {
    return this.novedades.borrar(id);
  }

  @Post(':id/prueba')
  @HttpCode(HttpStatus.NO_CONTENT)
  prueba(@CurrentUser() user: User, @Param('id') id: string): Promise<void> {
    return this.novedades.prueba(id, user);
  }

  @Post(':id/enviar')
  @HttpCode(HttpStatus.OK)
  enviar(@Param('id') id: string): Promise<DetalleEdicion> {
    return this.novedades.enviar(id);
  }

  @Post(':id/cancelar')
  @HttpCode(HttpStatus.OK)
  cancelar(@Param('id') id: string): Promise<DetalleEdicion> {
    return this.novedades.cancelar(id);
  }
}
