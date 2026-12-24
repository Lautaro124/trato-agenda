import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { leerPanelGuardado, validarPanel, type PanelRendimiento } from './panel.rules.js';
import { SELECT_ASISTENTES, tieneAsistente } from '../agents/asistentes.rules.js';

/**
 * El panel de rendimiento a medida de cada cuenta: sus vistas y tarjetas. Es
 * de la cuenta (lo ve el equipo); sin nada guardado, la pantalla usa el panel
 * de fábrica.
 */
@Injectable()
export class PanelRendimientoService {
  constructor(private readonly prisma: PrismaService) {}

  async leer(userId: string): Promise<PanelRendimiento | null> {
    await this.exigirVentas(userId);
    const fila = await this.prisma.panelRendimiento.findUnique({ where: { userId }, select: { panel: true } });
    return fila ? leerPanelGuardado(fila.panel) : null;
  }

  /** Valida todo (lanza PanelInvalidoError) y reemplaza lo guardado. */
  async guardar(userId: string, vistas: unknown, activa: unknown): Promise<PanelRendimiento> {
    await this.exigirVentas(userId);
    const panel = validarPanel(vistas, activa);
    const valor = panel as unknown as Prisma.InputJsonValue;
    await this.prisma.panelRendimiento.upsert({
      where: { userId },
      create: { userId, panel: valor },
      update: { panel: valor },
    });
    return panel;
  }

  private async exigirVentas(userId: string): Promise<void> {
    const agent = await this.prisma.agent.findUnique({ where: { userId }, select: SELECT_ASISTENTES });
    if (!tieneAsistente(agent, 'ventas')) {
      throw new ConflictException('El rendimiento de productos es para las cuentas que venden.');
    }
  }
}
