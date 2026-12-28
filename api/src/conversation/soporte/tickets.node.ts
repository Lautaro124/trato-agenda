/**
 * Ejecuta lo que pide el asistente de soporte. Lo que un ticket necesita se
 * exige acá: el tipo tiene que ser de la cuenta, no puede faltar ningún dato y
 * la foto tiene que haber llegado de verdad por el chat.
 */
import { ToolMessage, type AIMessage } from '@langchain/core/messages';
import { Logger } from '@nestjs/common';
import { telefonoDeJid } from '../../comercio/ventas.rules.js';
import { avisoConsultaDerivada, avisoTicketAbierto } from '../../notificaciones/avisos.js';
import type { RetencionService } from '../../comercio/retencion.service.js';
import type { SuscripcionesClientesService } from '../../comercio/suscripciones-clientes.service.js';
import type { NotificacionesService } from '../../notificaciones/notificaciones.service.js';
import { datosDelTicket } from '../../soporte/soporte.rules.js';
import type { SoporteService } from '../../soporte/soporte.service.js';
import { imagenEnTextos } from '../imagenes-del-cliente.js';
import { llamadasDe, type OperacionPendiente } from '../graph/state.js';
import { darDeBaja, problemaDeBaja } from '../baja-de-suscripcion.js';
import {
  aceptarRetencion,
  ESQUEMA_ACEPTAR_RETENCION,
  ESQUEMA_OFRECER_RETENCION,
  HERRAMIENTA_ACEPTAR_RETENCION,
  HERRAMIENTA_OFRECER_RETENCION,
  ofrecerRetencion,
} from '../retencion-de-suscripcion.js';
import { ESQUEMA_BAJA, HERRAMIENTA_BAJA } from '../ventas/ventas-tools.js';
import { esquemaAbrirTicket, esquemaDerivar, HERRAMIENTA_DERIVAR, HERRAMIENTA_TICKET } from './soporte-tools.js';
import type { EstadoSoporteUpdate, EstadoSoporteValue } from './state.js';

/** Con tantos sin resolver en un chat, uno más no ayuda: se avisa que el equipo ya los tiene. */
export const MAX_ABIERTOS_POR_CHAT = 5;

/** Con esto empieza el resultado de un ticket que se abrió: corta desde dónde vale una foto y cuántos van por mensaje. */
export const TICKET_ABIERTO = 'Ticket abierto.';

export type DepsTickets = {
  soporte: Pick<SoporteService, 'abrir'>;
  notificaciones: Pick<NotificacionesService, 'avisar' | 'consultaRecienteDe'>;
  suscripciones?: Pick<SuscripcionesClientesService, 'cancelarDelCliente'>;
  retencion?: Pick<RetencionService, 'ofrecer' | 'aceptar'>;
};

/** La foto que mandó el cliente después del último ticket: la de un problema anterior no sirve para el nuevo. */
function fotoDelProblema(state: EstadoSoporteValue): string | null {
  const visibles = state.messages.slice(state.inicioVisible ?? 0);
  const ultimoTicket = visibles.findLastIndex((mensaje) => mensaje.getType() === 'tool' && String(mensaje.content).startsWith(TICKET_ABIERTO));
  return imagenEnTextos(
    visibles
      .slice(ultimoTicket + 1)
      .filter((mensaje) => mensaje.getType() === 'human' && typeof mensaje.content === 'string')
      .map((mensaje) => mensaje.content as string),
  );
}

export function crearNodoTickets(deps: DepsTickets) {
  const logger = new Logger('TicketsNode');

  async function abrirTicket(state: EstadoSoporteValue, args: unknown): Promise<string> {
    const leido = esquemaAbrirTicket.safeParse(args);
    if (!leido.success) return 'Los datos del ticket no son válidos: revisalos y volvé a intentar.';
    const { tipoId, resumen, datos, producto, otroProblema } = leido.data;
    const { tipos, abiertos, conversation } = state.contexto;
    const tipo = tipos.find((candidato) => candidato.id === tipoId);
    if (!tipo) return `No existe el tipo de ticket ${JSON.stringify(tipoId)}. Usá los ids de los tipos que atendés.`;
    if (state.messages.slice(state.indiceDesde ?? 0).some((mensaje) => String(mensaje.content).startsWith(TICKET_ABIERTO))) {
      return 'Ya abriste un ticket en este mensaje: contestale al cliente.';
    }
    if (abiertos.length >= MAX_ABIERTOS_POR_CHAT) {
      return 'Este cliente ya tiene varios tickets abiertos y el equipo los está viendo. No abras otro: decile que le escriben por este chat.';
    }
    if (!otroProblema && abiertos.some((ticket) => ticket.tipoId === tipo.id)) {
      return (
        'Ya hay un ticket abierto de ese tipo. Si es el mismo problema, no abras otro: decile que el equipo lo está viendo. ' +
        'Si es otro problema, volvé a llamarla con otroProblema en true.'
      );
    }
    const completos = datosDelTicket(tipo, datos, fotoDelProblema(state));
    if ('faltan' in completos) {
      return `Todavía no se puede abrir: falta ${completos.faltan.map((falta) => JSON.stringify(falta)).join(', ')}. Pedíselo al cliente.`;
    }
    if (state.esPropietario) {
      return (
        `${TICKET_ABIERTO} (Prueba: no se guarda.) ` +
        (tipo.alCompletar === 'pasar' ? 'Con un cliente real, la charla te pasa a vos. ' : 'Con un cliente real, te llega el aviso y el asistente sigue. ') +
        'Avisale que ya lo tiene el equipo y que le escriben por este chat.'
      );
    }

    state.cancelacion?.comprometer();
    const { pasada } = await deps.soporte.abrir(state.ownerUserId, {
      conversationId: conversation.id,
      tipo,
      resumen,
      datos: completos.datos,
      producto,
    });
    await deps.notificaciones
      .avisar(
        state.ownerUserId,
        avisoTicketAbierto({
          nombreCliente: conversation.nombreCliente,
          telefonoCliente: conversation.telefono ?? telefonoDeJid(state.remoteJid),
          tipo: tipo.nombre,
          resumen,
          pasada,
        }),
      )
      // El ticket ya está en Soporte: si el aviso falla, se ve igual ahí.
      .catch((error: unknown) => logger.error(`No se pudo avisar un ticket de la conversación ${conversation.id}: ${(error as Error).name}`));
    return pasada
      ? `${TICKET_ABIERTO} La charla pasa a una persona del equipo y éste es tu último mensaje: decile que ya tienen todo y que en un rato le escriben por este chat, sin preguntarle nada.`
      : `${TICKET_ABIERTO} Decile que el equipo ya lo está viendo y que le escriben por este chat. Vos seguís disponible si necesita algo más.`;
  }

  async function derivar(state: EstadoSoporteValue, args: unknown): Promise<string> {
    const leido = esquemaDerivar.safeParse(args);
    if (!leido.success) return 'Falta contar qué necesita el cliente.';
    const { conversation } = state.contexto;
    const decile = 'Decile al cliente que el equipo le responde por este chat.';
    if (await deps.notificaciones.consultaRecienteDe(state.ownerUserId, conversation.id)) {
      return `El equipo ya tiene un aviso reciente de este cliente. ${decile}`;
    }
    state.cancelacion?.comprometer();
    await deps.notificaciones.avisar(
      state.ownerUserId,
      avisoConsultaDerivada({
        conversationId: conversation.id,
        nombreCliente: conversation.nombreCliente,
        telefonoCliente: conversation.telefono ?? telefonoDeJid(state.remoteJid),
        resumen: leido.data.resumen,
        dePrueba: state.esPropietario,
      }),
    );
    return `Listo, le avisé al equipo. ${decile}`;
  }

  async function cancelarSuscripcion(state: EstadoSoporteValue, args: unknown): Promise<string> {
    const leido = ESQUEMA_BAJA.schema.safeParse(args);
    if (!leido.success) return 'Falta el id [suscripcion …] o si el cliente lo confirmó.';
    const problema = problemaDeBaja(state.contexto.suscripciones, leido.data);
    if (problema) return problema;
    state.cancelacion?.comprometer();
    return darDeBaja(deps.suscripciones, state.contexto.conversation.id, leido.data.suscripcionId.trim());
  }

  async function retener(state: EstadoSoporteValue, nombre: string, args: unknown): Promise<string> {
    if (!state.contexto.retencionActiva) return `La herramienta ${nombre} no está disponible.`;
    const ofrecer = nombre === HERRAMIENTA_OFRECER_RETENCION;
    const leido = (ofrecer ? ESQUEMA_OFRECER_RETENCION.schema : ESQUEMA_ACEPTAR_RETENCION.schema).safeParse(args);
    if (!leido.success) return 'Falta el id [suscripcion …] o el motivo.';
    const suscripcionId = leido.data.suscripcionId.trim();
    if (!state.contexto.suscripciones.some(({ id }) => id === suscripcionId)) {
      return 'Este cliente no tiene esa suscripción: usá el id [suscripcion …] de las suyas.';
    }
    const datos = { userId: state.ownerUserId, conversationId: state.contexto.conversation.id, suscripcionId };
    if (ofrecer) return ofrecerRetencion(deps.retencion, datos, String((leido.data as { motivo?: unknown }).motivo ?? 'otro'));
    state.cancelacion?.comprometer();
    return aceptarRetencion(deps.retencion, datos);
  }

  async function ejecutar(state: EstadoSoporteValue, { nombre, args }: OperacionPendiente): Promise<string> {
    if (nombre === HERRAMIENTA_OFRECER_RETENCION || nombre === HERRAMIENTA_ACEPTAR_RETENCION) return retener(state, nombre, args);
    if (nombre === HERRAMIENTA_TICKET) return abrirTicket(state, args);
    if (nombre === HERRAMIENTA_DERIVAR) return derivar(state, args);
    if (nombre === HERRAMIENTA_BAJA) return cancelarSuscripcion(state, args);
    return `La herramienta ${nombre} no existe.`;
  }

  return async (state: EstadoSoporteValue): Promise<EstadoSoporteUpdate> => {
    const mensajes: ToolMessage[] = [];
    // En orden y viendo las anteriores: dos pedidos de ticket en la misma respuesta no abren dos.
    for (const operacion of llamadasDe((state.messages.at(-1) as AIMessage).tool_calls)) {
      let content: string;
      try {
        content = await ejecutar({ ...state, messages: [...state.messages, ...mensajes] }, operacion);
      } catch (error) {
        logger.error(`Falló ${operacion.nombre} en la conversación ${state.contexto.conversation.id}: ${(error as Error).name}`);
        content = 'No se pudo hacer en este momento. Pedile disculpas y decile que lo intente de nuevo en un rato.';
      }
      mensajes.push(new ToolMessage({ content, tool_call_id: operacion.id, name: operacion.nombre }));
    }
    return { messages: mensajes };
  };
}
