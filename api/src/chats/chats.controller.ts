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
  Sse,
  UnprocessableEntityException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  type MessageEvent,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Observable } from 'rxjs';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { User } from '../generated/prisma/client.js';
import { MAX_BYTES_ADJUNTO } from './adjuntos.rules.js';
import { ChatsService } from './chats.service.js';
import {
  CambiarAtencionDto,
  CambiarTratoDto,
  EnviarAdjuntoDto,
  LinkSuscripcionDto,
  EnviarMensajeDto,
  EnviarPlantillaDto,
  type CambioDeAtencion,
  type ChatResumen,
  type DetalleChat,
  type FichaChat,
  type IndicadoresChats,
  type ListaChats,
  type MensajeChat,
  type SuscripcionDelChat,
} from './chats.types.js';
import { EtiquetarChatDto } from './etiquetas.types.js';
import { Seccion } from '../equipo/permisos.js';

/** Una foto o un documento y sus tres campos de texto (`texto`, `nombre`, `clave`). */
const SUBIDA_ADJUNTO = FileInterceptor('archivo', {
  limits: { fileSize: MAX_BYTES_ADJUNTO, files: 1, fields: 3, parts: 4, fieldSize: 8 * 1024 },
});

/** Módulo de Chats (LAU-81). Todo del usuario autenticado. */
@Seccion('chats')
@Controller('chats')
@UseGuards(JwtAuthGuard)
export class ChatsController {
  constructor(private readonly chats: ChatsService) {}

  @Get()
  listar(@CurrentUser() user: User): Promise<ListaChats> {
    return this.chats.listar(user.id);
  }

  /** Avisa que algo cambió en los chats de la cuenta; la web vuelve a pedir la lista y el chat abierto. */
  @Sse('eventos')
  eventos(@CurrentUser() user: User): Observable<MessageEvent> {
    return this.chats.eventos$(user.id);
  }

  /** Los indicadores rápidos de Inicio (antes que `:id`, para que no lo tome como un id). */
  @Get('indicadores')
  indicadores(@CurrentUser() user: User): Promise<IndicadoresChats> {
    return this.chats.indicadores(user.id);
  }

  @Get(':id')
  detalle(@CurrentUser() user: User, @Param('id') id: string): Promise<DetalleChat> {
    return this.chats.detalle(user.id, id);
  }

  /** "Tomar el control" o "Devolver al bot". */
  @Post(':id/atencion')
  @HttpCode(HttpStatus.OK)
  atencion(@CurrentUser() user: User, @Param('id') id: string, @Body() dto: CambiarAtencionDto): Promise<CambioDeAtencion> {
    return this.chats.cambiarAtencion(user.id, id, dto);
  }

  /** Resumen, productos de interés con sus precios y el último pedido del chat. */
  @Get(':id/ficha')
  ficha(@CurrentUser() user: User, @Param('id') id: string): Promise<FichaChat> {
    return this.chats.ficha(user.id, id);
  }

  /** "Trato hecho", "Pagado" o "Cancelado", marcado por el dueño. */
  @Post(':id/trato')
  @HttpCode(HttpStatus.OK)
  trato(@CurrentUser() user: User, @Param('id') id: string, @Body() dto: CambiarTratoDto): Promise<ChatResumen> {
    return this.chats.cambiarTrato(user.id, id, dto);
  }

  /** El link de Mercado Pago para que el cliente del chat contrate una suscripción. No se lo manda: lo copia el dueño. */
  @Post(':id/suscripciones')
  linkSuscripcion(@CurrentUser() user: User, @Param('id') id: string, @Body() dto: LinkSuscripcionDto): Promise<SuscripcionDelChat> {
    return this.chats.linkSuscripcion(user.id, id, dto);
  }

  /** Las etiquetas manuales del chat: reemplaza las que tenía. */
  @Put(':id/etiquetas')
  etiquetar(@CurrentUser() user: User, @Param('id') id: string, @Body() dto: EtiquetarChatDto): Promise<ChatResumen> {
    return this.chats.etiquetar(user.id, id, dto);
  }

  /** Un mensaje del dueño al cliente, por su WhatsApp. */
  @Post(':id/mensajes')
  enviar(@CurrentUser() user: User, @Param('id') id: string, @Body() dto: EnviarMensajeDto): Promise<MensajeChat> {
    return this.chats.enviar(user.id, id, dto);
  }

  /** Una foto o un documento con pie. El archivo se valida y sale por WhatsApp; no se guarda. */
  @Post(':id/adjuntos')
  @UseInterceptors(SUBIDA_ADJUNTO)
  enviarAdjunto(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: EnviarAdjuntoDto,
    @UploadedFile() archivo: { buffer: Buffer } | undefined,
  ): Promise<MensajeChat> {
    if (!archivo) throw new UnprocessableEntityException('Falta el archivo.');
    return this.chats.enviarAdjunto(user.id, id, dto, archivo);
  }

  /** Una plantilla aprobada por Meta: lo único que sale pasadas 24 h desde el último mensaje del cliente. */
  @Post(':id/plantillas')
  enviarPlantilla(@CurrentUser() user: User, @Param('id') id: string, @Body() dto: EnviarPlantillaDto): Promise<MensajeChat> {
    return this.chats.enviarPlantilla(user.id, id, dto);
  }

  /** Cancela el mensaje para retomar que espera su hora. */
  @Delete(':id/seguimiento')
  cancelarSeguimiento(@CurrentUser() user: User, @Param('id') id: string): Promise<DetalleChat> {
    return this.chats.cancelarSeguimiento(user.id, id);
  }
}
