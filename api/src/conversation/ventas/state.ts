/**
 * Estado del grafo de ventas. Mismo criterio que el de agenda (graph/state.ts):
 * todo lo que no es historial es `UntrackedValue`, se recalcula en cada mensaje
 * y no va al checkpoint.
 */
import { MessagesValue, StateSchema, UntrackedValue } from '@langchain/langgraph';
import { z } from 'zod';
import type { CondicionesPago } from '../../comercio/condiciones-pago.rules.js';
import type { SuscripcionConCobros } from '../../comercio/suscripciones-clientes.service.js';
import type { PreguntaPedido } from '../../comercio/preguntas-pedido.rules.js';
import type { Conversation } from '../../generated/prisma/client.js';
import type { Cancelacion } from '../cancelacion.js';
import type { Equipo } from '../derivacion.rules.js';
import type { AgentConUser, OperacionPendiente } from '../graph/state.js';

/** Lo que `cargar_contexto_ventas` deja listo para el resto del grafo. */
export type ContextoVentas = {
  agent: AgentConUser;
  conversation: Conversation;
  bloqueSistema: string;
  /** Si el comercio conectó Mercado Pago: define el medio de pago por defecto de crear_pedido. */
  mpConectado: boolean;
  /** Cuotas y descuento en efectivo del comercio (LAU-34): lo que puede ofrecer y cotizar. */
  condicionesPago: CondicionesPago;
  /** Módulo de envíos activo y el comercio hace envíos (LAU-102): se ofrece consultar_envio. */
  enviosActivo: boolean;
  /** Cuenta de servicios con algún lugar de cobertura marcado: se ofrece consultar_cobertura. */
  coberturaActiva?: boolean;
  /** Alguna pregunta del pedido tiene imágenes (LAU-100): se ofrece enviar_imagenes_pregunta. */
  preguntasConImagenes?: boolean;
  /** Las preguntas del pedido de la cuenta (LAU-100): la validación exige haberlas hecho antes de avanzar el pedido. */
  preguntas?: PreguntaPedido[];
  /** Alguna respuesta tiene algo definido por el comercio: se ofrece registrar_respuesta. */
  preguntasConReaccion?: boolean;
  /** La cuenta tiene recomendaciones activas (LAU-105): se ofrece consultar_recomendacion. */
  recomendacionesActivas?: boolean;
  /** La cuenta activó una plantilla de seguimiento: se ofrecen programar_seguimiento y cancelar_seguimiento. */
  seguimientoActivo?: boolean;
  /** Tiene suscripciones y Mercado Pago conectado: se ofrece contratar_suscripcion. */
  cobraSuscripciones?: boolean;
  /** Las de este cliente que todavía pueden cobrar: con alguna se ofrece cancelar_suscripcion. */
  suscripcionesDelChat?: SuscripcionConCobros[];
  /** La cuenta negocia antes de dar de baja y el cliente tiene alguna activa: se ofrecen las de retención. */
  retencionActiva?: boolean;
  /** Las suscripciones activas del catálogo: al elegir una, salen las preguntas del pedido. */
  suscripciones?: Array<{ id: string; nombre: string }>;
};

/** Lo que dejaron las reacciones a las respuestas del cliente en esta vuelta (registrar_respuesta). */
export type ReaccionesDeLaVuelta = {
  /** Preguntas ya resueltas: una reacción no corre dos veces. */
  hechas: string[];
  /** Textos fijos del comercio que tienen que llegar tal cual (`verificar_respuesta` lo garantiza). */
  textos: string[];
  /** La charla ya es de una persona: el asistente se despide y no hace nada más. */
  derivada: boolean;
  /** Textos fijos que ya le muestran al cliente los productos de la acción: la lista no sale otra vez. */
  listados: string[];
};

export const SIN_REACCIONES: ReaccionesDeLaVuelta = { hechas: [], textos: [], derivada: false, listados: [] };

export const EstadoVentas = new StateSchema({
  messages: MessagesValue,
  ownerUserId: z.string(),
  remoteJid: z.string(),
  esPropietario: z.boolean().default(false),
  contexto: new UntrackedValue<ContextoVentas>(undefined, { guard: false }),
  pendientes: new UntrackedValue<OperacionPendiente[]>(undefined, { guard: false }),
  indiceDesde: new UntrackedValue<number>(undefined, { guard: false }),
  /** Primer índice de `messages` que ve el modelo en esta vuelta (ventana-historial.ts). */
  inicioVisible: new UntrackedValue<number>(undefined, { guard: false }),
  /**
   * Lo que `verificar_respuesta` le pide al modelo que corrija (precios que no
   * salen del catálogo). Vacía = la respuesta todavía no se rechazó en esta vuelta.
   */
  correccion: new UntrackedValue<string>(undefined, { guard: false }),
  reacciones: new UntrackedValue<ReaccionesDeLaVuelta>(undefined, { guard: false }),
  /** Con varios asistentes prendidos (derivacion.rules.ts). Sin esto, la cuenta tiene uno solo. */
  equipo: new UntrackedValue<Equipo>(undefined, { guard: false }),
  /** La vuelta que se puede descartar si el cliente manda otro mensaje (cancelacion.ts). Sólo por WhatsApp. */
  cancelacion: new UntrackedValue<Cancelacion>(undefined, { guard: false }),
});

export type EstadoVentasValue = typeof EstadoVentas.State;
export type EstadoVentasUpdate = typeof EstadoVentas.Update;
