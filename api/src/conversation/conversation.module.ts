import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { AgentsModule } from '../agents/agents.module.js';
import { CalendarModule } from '../calendar/calendar.module.js';
import { ComercioModule } from '../comercio/comercio.module.js';
import { CoberturaModule } from '../cobertura/cobertura.module.js';
import { EnviosModule } from '../envios/envios.module.js';
import { NotificacionesModule } from '../notificaciones/notificaciones.module.js';
import { PerformanceModule } from '../performance/performance.module.js';
import { SeguimientosModule } from '../seguimientos/seguimientos.module.js';
import { SoporteModule } from '../soporte/soporte.module.js';
import { DerivadorService } from './derivador.service.js';
import { SubscriptionModule } from '../subscription/subscription.module.js';
import { CheckpointerService } from './checkpointer.provider.js';
import { ConversationController } from './conversation.controller.js';
import { grafoProvider, grafoSoporteProvider, grafoVentasProvider } from './conversation.providers.js';
import { ProbadorEnviosController } from './probador-envios.controller.js';
import { ProbadorRecomendacionesController } from './probador-recomendaciones.controller.js';
import { ConversationService } from './conversation.service.js';
import { llmProvider } from './llm.provider.js';

@Module({
  // PassportModule: JwtAuthGuard del controller de prueba lo necesita en el árbol de DI.
  imports: [
    AgentsModule,
    CalendarModule,
    ComercioModule,
    CoberturaModule,
    EnviosModule,
    NotificacionesModule,
    PerformanceModule,
    SeguimientosModule,
    SoporteModule,
    SubscriptionModule,
    PassportModule.register({ session: false }),
  ],
  controllers: [ConversationController, ProbadorEnviosController, ProbadorRecomendacionesController],
  providers: [ConversationService, CheckpointerService, llmProvider, grafoProvider, grafoVentasProvider, grafoSoporteProvider, DerivadorService],
  // CheckpointerService se exporta para que el borrado de cuenta pueda limpiar
  // los threads de LangGraph, que están fuera del cascade de Prisma.
  exports: [ConversationService, CheckpointerService],
})
export class ConversationModule {}
