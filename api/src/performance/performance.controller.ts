import { BadRequestException, Body, Controller, Get, Put, Query, UseGuards } from '@nestjs/common';
import { IsArray, IsString } from 'class-validator';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RangoInvalidoError } from '../comercio/historico.rules.js';
import type { User } from '../generated/prisma/client.js';
import { LecturaPerformanceService } from './lectura.service.js';
import { PanelInvalidoError, type PanelRendimiento } from './panel.rules.js';
import { PanelRendimientoService } from './panel.service.js';
import { FiltrosPerformanceQuery, type PerformancePublica } from './performance.types.js';
import { Seccion } from '../equipo/permisos.js';

/** Las vistas del panel: la forma de cada una se valida entera en panel.rules.ts. */
class GuardarPanelBody {
  @IsArray()
  vistas!: unknown[];

  @IsString()
  activa!: string;
}

/** El rendimiento de los productos y de los chats de una cuenta de ventas (LAU-30). */
@Seccion('rendimiento')
@Controller('performance')
export class PerformanceController {
  constructor(
    private readonly lectura: LecturaPerformanceService,
    private readonly panel: PanelRendimientoService,
  ) {}

  /** Conversión, etapas y productos de los chats nuevos del período. */
  @Get()
  @UseGuards(JwtAuthGuard)
  async leer(@CurrentUser() user: User, @Query() filtros: FiltrosPerformanceQuery): Promise<PerformancePublica> {
    try {
      return await this.lectura.leer(user.id, filtros);
    } catch (error) {
      if (error instanceof RangoInvalidoError) throw new BadRequestException(error.message);
      throw error;
    }
  }

  /** Cómo armó la cuenta su panel; `panel: null` si todavía usa el de fábrica. */
  @Get('panel')
  @UseGuards(JwtAuthGuard)
  async leerPanel(@CurrentUser() user: User): Promise<{ panel: PanelRendimiento | null }> {
    return { panel: await this.panel.leer(user.id) };
  }

  /** Guarda las vistas del panel (un miembro necesita "editar" en Rendimiento). */
  @Put('panel')
  @UseGuards(JwtAuthGuard)
  async guardarPanel(@CurrentUser() user: User, @Body() body: GuardarPanelBody): Promise<{ panel: PanelRendimiento }> {
    try {
      return { panel: await this.panel.guardar(user.id, body.vistas, body.activa) };
    } catch (error) {
      if (error instanceof PanelInvalidoError) throw new BadRequestException(error.message);
      throw error;
    }
  }
}
