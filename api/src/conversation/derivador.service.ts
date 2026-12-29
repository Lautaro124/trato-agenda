import { HumanMessage, type BaseMessage } from '@langchain/core/messages';
import { Injectable, Logger } from '@nestjs/common';
import { asistentesListos, type AgenteAEvaluar } from '../agents/asistentes-listos.js';
import { asistentesDe, porDefectoDe, type Asistente } from '../agents/asistentes.rules.js';
import { DecisionesClient } from '../comercio/decisiones.client.js';
import { leerPreguntas, respuestasFiltro, type RespuestaFiltro } from '../comercio/preguntas-pedido.rules.js';
import type { Conversation } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  armarEquipo,
  asignacionVigente,
  leerFiltroElegido,
  pedidoDeDerivacion,
  respuestaExacta,
  respuestaSegunJev,
  type Equipo,
} from './derivacion.rules.js';

/** Quiénes pueden atender: con uno solo prendido no hace falta mirar nada más. Nunca vacío. */
export async function candidatosDe(
  prisma: Pick<PrismaService, 'producto' | 'configuracionSoporte'>,
  userId: string,
  agent: AgenteAEvaluar,
): Promise<Asistente[]> {
  const activos = asistentesDe(agent);
  if (activos.length === 1) return activos;
  const listos = await asistentesListos(prisma, userId, agent);
  // Sin ninguno listo a un cliente no se le contesta (whatsapp.service.ts); el dueño puede probar igual el principal.
  return listos.length > 0 ? listos : [porDefectoDe(agent, activos)];
}

/** Elige qué asistente atiende cada mensaje (derivacion.rules.ts) y lo recuerda en la conversación. */
@Injectable()
export class DerivadorService {
  private readonly logger = new Logger(DerivadorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly decisiones: DecisionesClient,
  ) {}

  async derivar(
    agent: AgenteAEvaluar,
    conversation: Conversation,
    listos: Asistente[],
    previos: BaseMessage[],
    texto: string,
  ): Promise<Equipo> {
    const [filaPreguntas, abiertos, ultimoResuelto] = await Promise.all([
      this.prisma.configuracionPreguntas.findUnique({ where: { userId: conversation.userId }, select: { preguntas: true } }),
      this.prisma.ticket.count({ where: { conversationId: conversation.id, estado: 'abierto' } }),
      this.prisma.ticket.findFirst({
        where: { conversationId: conversation.id, estado: 'resuelto' },
        orderBy: { resueltoAt: 'desc' },
        select: { resueltoAt: true },
      }),
    ]);
    // Una respuesta que lleva a un asistente apagado (o sin lo que necesita) no deriva a nadie.
    const filtros = respuestasFiltro(leerPreguntas(filaPreguntas?.preguntas)).filter(({ asistente }) => listos.includes(asistente));
    const tickets = { abiertos, ultimoResueltoAt: ultimoResuelto?.resueltoAt ?? null };
    const vigente = asignacionVigente(conversation, listos, tickets, new Date());
    return armarEquipo({
      listos,
      vigente,
      porDefecto: porDefectoDe(agent, listos),
      elegida: await this.elegir(filtros, conversation, previos, texto, vigente),
      filtros,
      guardado: leerFiltroElegido(conversation.filtroElegido),
    });
  }

  /** Un fallo de Jev no frena la respuesta: sigue el que venía o el de por defecto. */
  private async elegir(
    filtros: RespuestaFiltro[],
    conversation: Conversation,
    previos: BaseMessage[],
    texto: string,
    vigente: Asistente | null,
  ): Promise<RespuestaFiltro | null> {
    const dichos = previos.filter((mensaje) => mensaje.getType() === 'ai' && typeof mensaje.content === 'string' && mensaje.content.trim());
    const exacta = respuestaExacta(filtros, texto, (dichos.at(-1)?.content as string | undefined) ?? null);
    if (exacta || !this.decisiones.configurado) return exacta;
    const pedido = pedidoDeDerivacion(filtros, [...previos, new HumanMessage(texto)], conversation.nombreCliente);
    if (!pedido) return null;
    try {
      return respuestaSegunJev(filtros, await this.decisiones.probabilidades(pedido), vigente);
    } catch (error) {
      this.logger.error(`No se pudo decidir qué asistente atiende la conversación ${conversation.id}: ${(error as Error).message}`);
      return null;
    }
  }

  /**
   * Quién atendió, para el próximo mensaje. Se guarda al terminar y no antes:
   * una vuelta descartada no cuenta. Si durante la vuelta el chat ya se pasó a
   * otro (registrar_respuesta), eso vale. Nunca rompe la respuesta al cliente.
   */
  async recordar(conversation: Conversation, equipo: Equipo): Promise<void> {
    const { filtro } = equipo;
    try {
      await this.prisma.conversation.updateMany({
        where: { id: conversation.id, asistente: conversation.asistente, asistenteAt: conversation.asistenteAt },
        data: {
          asistente: equipo.actual,
          asistenteAt: new Date(),
          ...(filtro ? { filtroElegido: { preguntaId: filtro.preguntaId, opcionId: filtro.opcionId } } : {}),
        },
      });
    } catch (error) {
      this.logger.error(`No se pudo guardar quién atiende la conversación ${conversation.id}: ${(error as Error).name}`);
    }
  }
}
