import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { NotificacionesModule } from '../notificaciones/notificaciones.module.js';
import { MercadoPagoClient } from './mercadopago.client.js';
import { NotificacionesSuscripcionesService } from './notificaciones-suscripciones.service.js';
import { SubscriptionController } from './subscription.controller.js';
import { SubscriptionService } from './subscription.service.js';

@Module({
  // JwtAuthGuard necesita AuthModuleOptions de PassportModule en el árbol de DI.
  imports: [PassportModule.register({ session: false }), NotificacionesModule],
  controllers: [SubscriptionController],
  providers: [SubscriptionService, MercadoPagoClient, NotificacionesSuscripcionesService],
  // MercadoPagoClient también lo usa el módulo comercio (links de pago de cada comercio).
  exports: [SubscriptionService, MercadoPagoClient, NotificacionesSuscripcionesService],
})
export class SubscriptionModule {}
