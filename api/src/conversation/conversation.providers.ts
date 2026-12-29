/** Providers del runtime conversacional: el modelo, el checkpointer y el grafo compilado. */
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { ConfigService } from '@nestjs/config';
import { OpenRouterClient } from '../agents/openrouter.client.js';
import { CalendarService } from '../calendar/calendar.service.js';
import { BusquedaService } from '../comercio/busqueda.service.js';
import { DecisionesClient } from '../comercio/decisiones.client.js';
import type { Env } from '../config/env.js';
import { HistoricoVentasService } from '../comercio/historico.service.js';
import { CoberturaService } from '../cobertura/cobertura.service.js';
import { EnviosService } from '../envios/envios.service.js';
import { ImagenesService } from '../comercio/imagenes.service.js';
import { PreguntasService } from '../comercio/preguntas.service.js';
import { RecomendacionesService } from '../comercio/recomendaciones.service.js';
import { SugerenciasService } from '../comercio/sugerencias.service.js';
import { RetencionService } from '../comercio/retencion.service.js';
import { SuscripcionesClientesService } from '../comercio/suscripciones-clientes.service.js';
import { VentasService } from '../comercio/ventas.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CheckpointerService } from './checkpointer.provider.js';
import { construirGrafo, type GrafoConversacion } from './graph/graph.factory.js';
import { LLM_CONVERSACION } from './llm.provider.js';
import { RegistroPerformanceService } from '../performance/registro.service.js';
import { SeguimientosService } from '../seguimientos/seguimientos.service.js';
import { SoporteService } from '../soporte/soporte.service.js';
import { construirGrafoSoporte, type GrafoSoporte } from './soporte/grafo-soporte.factory.js';
import { construirGrafoVentas, type GrafoVentas } from './ventas/grafo-ventas.factory.js';

export type { GrafoConversacion, GrafoSoporte, GrafoVentas };

export const GRAFO_CONVERSACION = 'GRAFO_CONVERSACION';
export const GRAFO_VENTAS = 'GRAFO_VENTAS';
export const GRAFO_SOPORTE = 'GRAFO_SOPORTE';

/** El grafo se compila una sola vez, al levantar el módulo. */
export const grafoProvider = {
  provide: GRAFO_CONVERSACION,
  inject: [PrismaService, CalendarService, OpenRouterClient, LLM_CONVERSACION, CheckpointerService, ConfigService],
  useFactory: (
    prisma: PrismaService,
    calendarService: CalendarService,
    openRouter: OpenRouterClient,
    llm: BaseChatModel,
    checkpointer: CheckpointerService,
    config: ConfigService<Env, true>,
  ): GrafoConversacion =>
    construirGrafo({
      prisma,
      calendarService,
      openRouter,
      llm,
      checkpointer: checkpointer.saver,
      ventanaHistorialMs: config.get('HISTORIAL_IA_VENTANA_MS', { infer: true }),
    }),
};

/** El grafo del asistente de ventas, con el mismo modelo y el mismo checkpointer. */
export const grafoVentasProvider = {
  provide: GRAFO_VENTAS,
  inject: [
    PrismaService,
    BusquedaService,
    SugerenciasService,
    VentasService,
    NotificacionesService,
    HistoricoVentasService,
    ImagenesService,
    OpenRouterClient,
    LLM_CONVERSACION,
    CheckpointerService,
    ConfigService,
    DecisionesClient,
    RegistroPerformanceService,
    EnviosService,
    CoberturaService,
    PreguntasService,
    RecomendacionesService,
    SeguimientosService,
    SuscripcionesClientesService,
    RetencionService,
  ],
  useFactory: (
    prisma: PrismaService,
    busqueda: BusquedaService,
    sugerencias: SugerenciasService,
    ventas: VentasService,
    notificaciones: NotificacionesService,
    historico: HistoricoVentasService,
    imagenes: ImagenesService,
    openRouter: OpenRouterClient,
    llm: BaseChatModel,
    checkpointer: CheckpointerService,
    config: ConfigService<Env, true>,
    decisiones: DecisionesClient,
    registro: RegistroPerformanceService,
    envios: EnviosService,
    cobertura: CoberturaService,
    preguntas: PreguntasService,
    recomendaciones: RecomendacionesService,
    seguimientos: SeguimientosService,
    suscripciones: SuscripcionesClientesService,
    retencion: RetencionService,
  ): GrafoVentas =>
    construirGrafoVentas({
      prisma,
      busqueda,
      sugerencias,
      ventas,
      notificaciones,
      historico,
      imagenes,
      openRouter,
      llm,
      checkpointer: checkpointer.saver,
      ventanaHistorialMs: config.get('HISTORIAL_IA_VENTANA_MS', { infer: true }),
      decisiones,
      registro,
      envios,
      cobertura,
      preguntas,
      recomendaciones,
      seguimientos,
      suscripciones,
      retencion,
    }),
};

/** El grafo del asistente de soporte, con el mismo modelo y el mismo checkpointer. */
export const grafoSoporteProvider = {
  provide: GRAFO_SOPORTE,
  inject: [PrismaService, SoporteService, NotificacionesService, OpenRouterClient, LLM_CONVERSACION, CheckpointerService, ConfigService, RegistroPerformanceService, SuscripcionesClientesService, RetencionService],
  useFactory: (
    prisma: PrismaService,
    soporte: SoporteService,
    notificaciones: NotificacionesService,
    openRouter: OpenRouterClient,
    llm: BaseChatModel,
    checkpointer: CheckpointerService,
    config: ConfigService<Env, true>,
    registro: RegistroPerformanceService,
    suscripciones: SuscripcionesClientesService,
    retencion: RetencionService,
  ): GrafoSoporte =>
    construirGrafoSoporte({
      prisma,
      soporte,
      suscripciones,
      retencion,
      registro,
      notificaciones,
      openRouter,
      llm,
      checkpointer: checkpointer.saver,
      ventanaHistorialMs: config.get('HISTORIAL_IA_VENTANA_MS', { infer: true }),
    }),
};
