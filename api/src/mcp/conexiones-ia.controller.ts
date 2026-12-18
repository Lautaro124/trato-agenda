import { Controller, Delete, Get, HttpCode, HttpStatus, NotFoundException, Param, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { User } from '../generated/prisma/client.js';
import { OAuthService, type ConexionPublica } from './oauth.service.js';

/** Las apps de IA conectadas, para la tarjeta de Configuración. Sólo el dueño (sin `@Seccion`). */
@Controller('conexiones-ia')
@UseGuards(JwtAuthGuard)
export class ConexionesIaController {
  constructor(private readonly oauth: OAuthService) {}

  @Get()
  async listar(@CurrentUser() user: User): Promise<{ urlMcp: string; conexiones: ConexionPublica[] }> {
    return { urlMcp: this.oauth.urlMcp, conexiones: await this.oauth.listarConexiones(user.id) };
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async desconectar(@CurrentUser() user: User, @Param('id') id: string): Promise<void> {
    if (!(await this.oauth.desconectar(user.id, id))) throw new NotFoundException('Esa conexión ya no existe.');
  }
}
