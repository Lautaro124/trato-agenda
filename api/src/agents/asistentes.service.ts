import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { leerPreguntas, respuestasFiltro } from '../comercio/preguntas-pedido.rules.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TIPOS_INICIALES } from '../soporte/soporte.rules.js';
import { tieneReuniones } from './agente-para.js';
import { tieneProductos } from './asistentes-listos.js';
import { ASISTENTES, asistentesDe, normalizarAsistentes, porDefectoDe, type Asistente } from './asistentes.rules.js';

export type EstadoAsistente = {
  id: Asistente;
  activo: boolean;
  /** Lo que le falta cargar para poder atender; null si no le falta nada. */
  falta: 'productos' | 'reuniones' | null;
  /** Las respuestas de Preguntas que lo eligen. */
  respuestas: string[];
};

export type PanelAsistentes = { asistentes: EstadoAsistente[]; porDefecto: Asistente };

/** «Tus asistentes»: cuáles están prendidos y cuál atiende cuando no queda claro. */
@Injectable()
export class AsistentesService {
  constructor(private readonly prisma: PrismaService) {}

  async panel(userId: string): Promise<PanelAsistentes> {
    const [agent, filaPreguntas, conProductos] = await Promise.all([
      this.prisma.agent.findUnique({ where: { userId } }),
      this.prisma.configuracionPreguntas.findUnique({ where: { userId }, select: { preguntas: true } }),
      tieneProductos(this.prisma, userId),
    ]);
    if (!agent) throw new NotFoundException('Todavía no configuraste tu asistente.');
    const activos = asistentesDe(agent);
    const filtros = respuestasFiltro(leerPreguntas(filaPreguntas?.preguntas));
    const falta: Record<Asistente, EstadoAsistente['falta']> = {
      ventas: conProductos ? null : 'productos',
      agenda: tieneReuniones(agent) ? null : 'reuniones',
      soporte: null,
    };
    return {
      asistentes: ASISTENTES.map((id) => ({
        id,
        activo: activos.includes(id),
        falta: falta[id],
        respuestas: filtros.filter((filtro) => filtro.asistente === id).map((filtro) => filtro.opcion.texto),
      })),
      porDefecto: porDefectoDe(agent, activos),
    };
  }

  /** Prende y apaga. Soporte arranca con sus tipos de ticket de fábrica; apagarlo no los borra. */
  async guardar(userId: string, asistentes: string[], porDefecto: string | null): Promise<PanelAsistentes> {
    const resultado = normalizarAsistentes(asistentes, porDefecto);
    if ('error' in resultado) throw new BadRequestException(resultado.error);
    const existe = await this.prisma.agent.findUnique({ where: { userId }, select: { id: true } });
    if (!existe) throw new NotFoundException('Todavía no configuraste tu asistente.');
    const tipos = TIPOS_INICIALES as unknown as Prisma.InputJsonValue;
    await this.prisma.$transaction([
      this.prisma.agent.update({ where: { userId }, data: resultado }),
      ...(resultado.asistentes.includes('soporte')
        ? [this.prisma.configuracionSoporte.upsert({ where: { userId }, create: { userId, tipos }, update: {} })]
        : []),
    ]);
    return this.panel(userId);
  }
}
