import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { SentryGlobalFilter, SentryModule } from '@sentry/nestjs/setup';
import { AgentsModule } from './agents/agents.module.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { CalendarModule } from './calendar/calendar.module.js';
import { ChatsModule } from './chats/chats.module.js';
import { ComercioModule } from './comercio/comercio.module.js';
import { CoberturaModule } from './cobertura/cobertura.module.js';
import { EnviosModule } from './envios/envios.module.js';
import { HorarioAtencionModule } from './horario-atencion/horario-atencion.module.js';
import { ImportacionModule } from './importacion/importacion.module.js';
import { validateEnv } from './config/env.js';
import { ConversationModule } from './conversation/conversation.module.js';
import { McpModule } from './mcp/mcp.module.js';
import { MejorasModule } from './mejoras/mejoras.module.js';
import { EquipoModule } from './equipo/equipo.module.js';
import { NotificacionesModule } from './notificaciones/notificaciones.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RetentionModule } from './retention/retention.module.js';
import { NovedadesModule } from './novedades/novedades.module.js';
import { AdminModule } from './admin/admin.module.js';
import { SoporteModule } from './soporte/soporte.module.js';
import { SubscriptionModule } from './subscription/subscription.module.js';
import { WhatsappModule } from './whatsapp/whatsapp.module.js';

@Module({
  imports: [
    // Primero, como pide Sentry: su interceptor nombra las transacciones por ruta.
    SentryModule.forRoot(),
    ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnv }),
    PrismaModule,
    AuthModule,
    AgentsModule,
    CalendarModule,
    ComercioModule,
    CoberturaModule,
    EnviosModule,
    ImportacionModule,
    ConversationModule,
    SoporteModule,
    NotificacionesModule,
    EquipoModule,
    MejorasModule,
    SubscriptionModule,
    HorarioAtencionModule,
    WhatsappModule,
    ChatsModule,
    RetentionModule,
    NovedadesModule,
    AdminModule,
    McpModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Reporta a Sentry lo que no es HttpException (los 4xx de negocio no) y
    // después responde igual que el filtro por defecto de Nest.
    { provide: APP_FILTER, useClass: SentryGlobalFilter },
  ],
})
export class AppModule {}
