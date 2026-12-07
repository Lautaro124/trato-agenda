import { Body, Controller, HttpCode, HttpStatus, Ip, Post, Query } from '@nestjs/common';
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
}
