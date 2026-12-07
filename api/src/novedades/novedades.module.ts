import { Module } from '@nestjs/common';
import { NovedadesController } from './novedades.controller.js';
import { NovedadesService } from './novedades.service.js';

/** Emails de novedades del producto: plantilla y baja (ver plantilla.ts y baja-token.ts). */
@Module({
  controllers: [NovedadesController],
  providers: [NovedadesService],
  exports: [NovedadesService],
})
export class NovedadesModule {}
