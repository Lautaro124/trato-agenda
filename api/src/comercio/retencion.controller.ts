import { BadRequestException, Body, Controller, Get, Put, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { Seccion } from '../equipo/permisos.js';
import type { User } from '../generated/prisma/client.js';
import { CATALOGO_MOTIVOS, MAX_COBROS, MAX_ESCALONES, MAX_PORCENTAJE, MOTIVOS_RETENCION, type ConfigRetencion } from './retencion.rules.js';
import { ConfigRetencionInvalidaError, RetencionService, type ResumenRetencion } from './retencion.service.js';

type RetencionPublica = {
  config: ConfigRetencion;
  motivos: Array<{ clave: string; nombre: string; preguntas: string[]; regla: string | null }>;
  limites: { maxPorcentaje: number; maxCobros: number; maxEscalones: number };
};

const DIAS_RESUMEN = [30, 90] as const;

/** Las rebajas para retener suscriptores que quieren darse de baja. */
@Controller('retencion')
@UseGuards(JwtAuthGuard)
export class RetencionController {
  constructor(private readonly retencion: RetencionService) {}

  @Get()
  @Seccion('catalogo')
  async leer(@CurrentUser() user: User): Promise<RetencionPublica> {
    return this.publica(await this.retencion.leer(user.id));
  }

  /** El body se valida entero en normalizarConfigRetencion. */
  @Put()
  @Seccion('catalogo')
  async guardar(@CurrentUser() user: User, @Body() body: unknown): Promise<RetencionPublica> {
    try {
      return this.publica(await this.retencion.guardar(user.id, body));
    } catch (error) {
      if (error instanceof ConfigRetencionInvalidaError) throw new BadRequestException(error.message);
      throw error;
    }
  }

  @Get('resumen')
  @Seccion('rendimiento')
  resumen(@CurrentUser() user: User, @Query('dias') dias?: string): Promise<ResumenRetencion> {
    const leidos = Number(dias ?? 30);
    if (!(DIAS_RESUMEN as readonly number[]).includes(leidos)) throw new BadRequestException('El período tiene que ser de 30 o 90 días.');
    return this.retencion.resumen(user.id, leidos);
  }

  private publica(config: ConfigRetencion): RetencionPublica {
    return {
      config,
      motivos: MOTIVOS_RETENCION.map((clave) => ({
        clave,
        nombre: CATALOGO_MOTIVOS[clave].nombre,
        preguntas: CATALOGO_MOTIVOS[clave].preguntas,
        regla: CATALOGO_MOTIVOS[clave].regla ?? null,
      })),
      limites: { maxPorcentaje: MAX_PORCENTAJE, maxCobros: MAX_COBROS, maxEscalones: MAX_ESCALONES },
    };
  }
}
