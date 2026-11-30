import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { ComercioModule } from '../comercio/comercio.module.js';
import { ConversationModule } from '../conversation/conversation.module.js';
import { HorarioAtencionModule } from '../horario-atencion/horario-atencion.module.js';
import { NotificacionesModule } from '../notificaciones/notificaciones.module.js';
import { SubscriptionModule } from '../subscription/subscription.module.js';
import { AsistenteController } from './asistente.controller.js';
import { AvisosPorWhatsapp } from './avisos-por-whatsapp.js';
import { AvisosDePago } from './cloud/avisos-de-pago.service.js';
import { BaileysProveedor } from './baileys/baileys.proveedor.js';
import { CloudController, CloudWebhookController } from './cloud/cloud.controller.js';
import { CloudProveedor } from './cloud/cloud.proveedor.js';
import { GraphClient } from './cloud/graph.client.js';
import { CanalesWhatsapp } from './proveedor/canales.service.js';
import { WhatsappController } from './whatsapp.controller.js';
import { TranscripcionClient } from './transcripcion.client.js';
import { WhatsappService } from './whatsapp.service.js';

@Module({
  // JwtAuthGuard (AuthGuard('jwt')) necesita AuthModuleOptions de PassportModule
  // en el árbol de DI de este módulo, igual que en AuthModule.
  imports: [
    PassportModule.register({ session: false }),
    ConversationModule,
    SubscriptionModule,
    HorarioAtencionModule,
    NotificacionesModule,
    // Las fotos de productos que manda el asistente de ventas.
    ComercioModule,
  ],
  // Exportado para la baja de cuenta, que necesita cerrar la conexión del comercio.
  exports: [WhatsappService],
  controllers: [WhatsappController, AsistenteController, CloudController, CloudWebhookController],
  providers: [
    WhatsappService,
    BaileysProveedor,
    CloudProveedor,
    GraphClient,
    CanalesWhatsapp,
    AvisosPorWhatsapp,
    AvisosDePago,
    TranscripcionClient,
  ],
})
export class WhatsappModule {}
