import type { RetencionService } from '../../comercio/retencion.service.js';
import type { SuscripcionesClientesService } from '../../comercio/suscripciones-clientes.service.js';
import { puedeRetener } from '../retencion-de-suscripcion.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { RegistroPerformanceService } from '../../performance/registro.service.js';
import type { SoporteService } from '../../soporte/soporte.service.js';
import { bloqueEquipo } from '../derivacion.rules.js';
import { bloqueAtencionHumana, ultimaAtencionHumana } from '../graph/atencion-humana.js';
import { bloquePreguntasDeInicio, cargarPreguntasDeInicio } from '../graph/preguntas-inicio.js';
import { yaSePresento } from '../graph/saludo.js';
import type { AgentConUser } from '../graph/state.js';
import { prepararHistorial, VENTANA_POR_DEFECTO_MS } from '../graph/ventana-historial.js';
import { formatearPedidos } from '../ventas/reglas-ventas.js';
import { promptDeSoporte } from './reglas-soporte.js';
import type { EstadoSoporteUpdate, EstadoSoporteValue } from './state.js';

export type DepsContextoSoporte = {
  prisma: PrismaService;
  soporte: Pick<SoporteService, 'tipos' | 'abiertosDe'>;
  /** Las suscripciones que contrató por el chat. */
  suscripciones?: Pick<SuscripcionesClientesService, 'vivasDeConversacion'>;
  /** Retención de suscripciones. Sin él (evals), se dan de baja sin ofertas. */
  retencion?: Pick<RetencionService, 'activa'>;
  /** Las métricas de Rendimiento. */
  registro?: Pick<RegistroPerformanceService, 'tocarSoporte'>;
  /** Hasta cuánto para atrás ve el modelo el historial (HISTORIAL_IA_VENTANA). Por defecto, 14 días. */
  ventanaHistorialMs?: number;
};

/** Primer nodo, todo código: los tipos de ticket, los pedidos y los tickets del chat, y el system prompt. */
export function crearNodoCargarContextoSoporte(deps: DepsContextoSoporte) {
  return async (state: EstadoSoporteValue): Promise<EstadoSoporteUpdate> => {
    const { ownerUserId: userId, remoteJid } = state;
    const agent = (await deps.prisma.agent.findUnique({ where: { userId }, include: { user: true } })) as AgentConUser | null;
    if (!agent) throw new Error(`El usuario ${userId} no tiene un Agent configurado.`);

    const ventanaMs = deps.ventanaHistorialMs ?? VENTANA_POR_DEFECTO_MS;
    const historial = prepararHistorial(state.messages, new Date(), ventanaMs);
    const guardada = await deps.prisma.conversation.findUniqueOrThrow({ where: { userId_remoteJid: { userId, remoteJid } } });
    // El banco de pruebas del Home no cuenta para Rendimiento.
    if (!state.esPropietario) await deps.registro?.tocarSoporte(userId, guardada.id);
    // Mismo criterio que los otros: con historial fuera de la ventana, tampoco el resumen.
    const conversation = historial.hayHistorialOculto ? { ...guardada, resumen: null } : guardada;

    const [tipos, abiertos, pedidos, devolucion, suscripciones] = await Promise.all([
      deps.soporte.tipos(userId),
      deps.soporte.abiertosDe(conversation.id),
      deps.prisma.venta.findMany({
        where: { conversationId: conversation.id, suscripcionClienteId: null },
        include: { items: true },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      ultimaAtencionHumana(deps.prisma, guardada, new Date(Date.now() - ventanaMs)),
      deps.suscripciones?.vivasDeConversacion(conversation.id) ?? [],
    ]);
    const retencionActiva = puedeRetener(suscripciones, (await deps.retencion?.activa(userId)) === true);
    // Con un ticket abierto ya se sabe por qué escribe.
    const preguntasDeInicio = abiertos.length > 0 ? [] : await cargarPreguntasDeInicio(deps.prisma, agent, state.messages, state.equipo);
    const prompt = promptDeSoporte({
      agent,
      conversation,
      esPropietario: state.esPropietario,
      yaSePresento: yaSePresento(historial.visibles),
      tipos,
      abiertos,
      pedidos: formatearPedidos(pedidos),
      suscripciones,
      retencionActiva,
    });
    const atencionHumana = bloqueAtencionHumana(devolucion);

    return {
      ...(historial.marcado ? { messages: [historial.marcado] } : {}),
      contexto: {
        agent,
        conversation,
        tipos,
        abiertos,
        suscripciones,
        retencionActiva,
        preguntasDeInicio,
        bloqueSistema:
          prompt +
          bloqueEquipo(state.equipo) +
          bloquePreguntasDeInicio(preguntasDeInicio) +
          (atencionHumana ? `\n\n${atencionHumana}` : ''),
      },
      indiceDesde: Math.max(state.messages.length - 1, 0),
      inicioVisible: historial.inicio,
      correccion: '',
    };
  };
}
