import { Body, Controller, Get, HttpCode, Param, Post, Put, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsObject, IsOptional } from 'class-validator';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { User } from '../generated/prisma/client.js';
import {
  MAX_ELEMENTOS_CON_PROPIEDADES,
  MAX_RECOMENDACIONES,
  SIN_COINCIDENCIA,
  type ConfiguracionRecomendaciones,
  type SinCoincidencia,
} from './recomendaciones.rules.js';
import { RecomendacionesService } from './recomendaciones.service.js';
import { AprendizajeRecomendacionesService, type AprendizajePublico } from './aprendizaje-recomendaciones.service.js';
import { Seccion } from '../equipo/permisos.js';

export class GuardarRecomendacionesDto {
  /** La forma de cada una la valida normalizarConfiguracion (recomendaciones.rules.ts). */
  @IsArray()
  @ArrayMaxSize(MAX_RECOMENDACIONES)
  @IsObject({ each: true })
  recomendaciones!: Array<Record<string, unknown>>;

  @IsArray()
  @ArrayMaxSize(MAX_ELEMENTOS_CON_PROPIEDADES)
  @IsObject({ each: true })
  propiedades!: Array<Record<string, unknown>>;

  @IsOptional()
  @IsIn(SIN_COINCIDENCIA)
  sinCoincidencia?: SinCoincidencia;
}

export class AceptarSugerenciaDto {
  /** true: la regla se agrega activa; false: pausada, para revisarla o probarla antes. */
  @IsBoolean()
  activar!: boolean;
}

export class AutopilotoDto {
  /** true: las sugerencias con evidencia de sobra se activan solas (con tope por día) y se avisa. */
  @IsBoolean()
  activo!: boolean;
}

/** Recomendaciones y flujos de la cuenta (LAU-105). El probador está en conversation/. */
@Seccion('catalogo')
@Controller('recomendaciones')
@UseGuards(JwtAuthGuard)
export class RecomendacionesController {
  constructor(
    private readonly recomendaciones: RecomendacionesService,
    private readonly aprendizaje: AprendizajeRecomendacionesService,
  ) {}

  @Get()
  obtener(@CurrentUser() user: User): Promise<ConfiguracionRecomendaciones> {
    return this.recomendaciones.obtener(user.id);
  }

  @Put()
  guardar(@CurrentUser() user: User, @Body() dto: GuardarRecomendacionesDto): Promise<ConfiguracionRecomendaciones> {
    return this.recomendaciones.guardar(user.id, {
      recomendaciones: dto.recomendaciones,
      propiedades: dto.propiedades,
      sinCoincidencia: dto.sinCoincidencia ?? 'catalogo',
    });
  }

  /** Lo que se aprendió de los chats: sugerencias para aceptar y necesidades que todavía no alcanzan. */
  @Get('aprendizaje')
  aprendido(@CurrentUser() user: User): Promise<AprendizajePublico> {
    return this.aprendizaje.listar(user.id);
  }

  @Put('aprendizaje/autopiloto')
  autopiloto(@CurrentUser() user: User, @Body() dto: AutopilotoDto): Promise<AprendizajePublico> {
    return this.aprendizaje.cambiarAutopiloto(user.id, dto.activo);
  }

  @Post('aprendizaje/:id/aceptar')
  @HttpCode(200)
  aceptar(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: AceptarSugerenciaDto,
  ): Promise<{ configuracion: ConfiguracionRecomendaciones; reglaId: string }> {
    return this.aprendizaje.aceptar(user.id, id, dto.activar);
  }

  @Post('aprendizaje/:id/descartar')
  @HttpCode(204)
  descartar(@CurrentUser() user: User, @Param('id') id: string): Promise<void> {
    return this.aprendizaje.descartar(user.id, id);
  }
}
