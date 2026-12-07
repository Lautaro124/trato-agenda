import { Body, Controller, Get, Header, HttpCode, HttpStatus, Ip, Param, Post, Query, StreamableFile } from '@nestjs/common';
import { NovedadesService } from './novedades.service.js';

type ConToken = { t?: unknown };

/**
 * Sin sesión: los autentica el token firmado del link. Sólo POST, para que el
 * prefetch de links de algunos clientes de correo no dé de baja a nadie.
 *
 * `POST /novedades/baja?t=` es también el destino de `List-Unsubscribe`: Gmail
 * y otros mandan ahí la baja en un clic (RFC 8058) con el token en la URL y
 * `List-Unsubscribe=One-Click` como formulario, sin `Origin`. La web manda el
 * token en el cuerpo.
 */
@Controller('novedades')
export class NovedadesController {
  constructor(private readonly novedades: NovedadesService) {}

  @Post('baja')
  @HttpCode(HttpStatus.NO_CONTENT)
  async baja(@Query('t') tUrl: unknown, @Body() cuerpo: ConToken | undefined, @Ip() ip: string): Promise<void> {
    await this.novedades.darDeBaja(cuerpo?.t ?? tUrl, ip);
  }

  @Post('alta')
  @HttpCode(HttpStatus.NO_CONTENT)
  async alta(@Body() cuerpo: ConToken | undefined, @Ip() ip: string): Promise<void> {
    await this.novedades.volverASuscribir(cuerpo?.t, ip);
  }

  /**
   * Capturas de los emails: sin sesión, porque las cargan los clientes de
   * correo. El id es un cuid y una imagen nueva es otro id: cache larga.
   */
  @Get('imagenes/:id')
  @Header('Cache-Control', 'public, max-age=31536000, immutable')
  @Header('Cross-Origin-Resource-Policy', 'cross-origin')
  async imagen(@Param('id') id: string): Promise<StreamableFile> {
    const datos = await this.novedades.imagen(id);
    return new StreamableFile(datos, { type: 'image/jpeg', length: datos.length });
  }
}
