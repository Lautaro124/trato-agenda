import { Module } from '@nestjs/common';
import { SeguimientosService } from './seguimientos.service.js';

/** Seguimientos de compras postergadas (base). El envío vive en WhatsappModule. */
@Module({
  providers: [SeguimientosService],
  exports: [SeguimientosService],
})
export class SeguimientosModule {}
