import { Module } from '@nestjs/common';
import { ComercioModule } from '../comercio/comercio.module.js';
import { PerformanceModule } from '../performance/performance.module.js';
import { SeguimientosModule } from '../seguimientos/seguimientos.module.js';
import { WhatsappModule } from '../whatsapp/whatsapp.module.js';
import { ChatsController } from './chats.controller.js';
import { ChatsService } from './chats.service.js';
import { EtiquetasController } from './etiquetas.controller.js';
import { EtiquetasService } from './etiquetas.service.js';

@Module({
  imports: [WhatsappModule, ComercioModule, PerformanceModule, SeguimientosModule],
  controllers: [ChatsController, EtiquetasController],
  providers: [ChatsService, EtiquetasService],
})
export class ChatsModule {}
