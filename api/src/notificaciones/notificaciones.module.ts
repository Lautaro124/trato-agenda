import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { EmailModule } from '../email/email.module.js';
import { NotificacionesController } from './notificaciones.controller.js';
import { PreferenciasEmailController } from './preferencias-email.controller.js';
import { NotificacionesService } from './notificaciones.service.js';

/** Avisos al dueño. No importa ningún módulo del dominio a propósito, sólo el de emails (ver NotificacionesService). */
@Module({
  // JwtAuthGuard necesita AuthModuleOptions de PassportModule en el árbol de DI.
  imports: [PassportModule.register({ session: false }), EmailModule],
  controllers: [NotificacionesController, PreferenciasEmailController],
  providers: [NotificacionesService],
  exports: [NotificacionesService],
})
export class NotificacionesModule {}
