import { BadRequestException, Body, Controller, Get, Put, Query, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, Matches, MaxLength, ValidateIf, ValidateNested } from 'class-validator';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { Seccion } from '../equipo/permisos.js';
import type { User } from '../generated/prisma/client.js';
import type { Ubicacion } from '../envios/geo/catalogo.js';
import {
  ACCIONES_SIN_MARCAR,
  ESTADOS_COBERTURA,
  LARGO_MAX_PROXIMAMENTE,
  MAX_LUGARES,
  NIVELES_COBERTURA,
  type AccionSinMarcar,
  type EstadoCobertura,
  type NivelCobertura,
} from './cobertura.rules.js';
import { CoberturaInvalidaError, CoberturaService, type CoberturaVista } from './cobertura.service.js';

const ID_GEOREF = /^\d{2,12}$/;

export class LugarDto {
  @IsIn(NIVELES_COBERTURA)
  nivel!: NivelCobertura;

  @Matches(ID_GEOREF)
  provinciaId!: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(ID_GEOREF)
  localidadId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(/^\d{4}$/)
  cp?: string | null;

  @IsIn(ESTADOS_COBERTURA)
  estado!: EstadoCobertura;
}

/** Los topes y tipos; la forma completa la valida validarCobertura (cobertura.rules.ts). */
export class CoberturaDto {
  @IsIn(ACCIONES_SIN_MARCAR)
  sinMarcar!: AccionSinMarcar;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(LARGO_MAX_PROXIMAMENTE * 2)
  proximamenteDesde?: string | null;

  @IsArray()
  @ArrayMaxSize(MAX_LUGARES)
  @ValidateNested({ each: true })
  @Type(() => LugarDto)
  lugares!: LugarDto[];
}

/** Cobertura de las cuentas que venden servicios. */
@Seccion('catalogo')
@Controller('cobertura')
@UseGuards(JwtAuthGuard)
export class CoberturaController {
  constructor(private readonly cobertura: CoberturaService) {}

  @Get()
  obtener(@CurrentUser() user: User): Promise<CoberturaVista> {
    return this.cobertura.obtener(user.id);
  }

  @Put()
  async guardar(@CurrentUser() user: User, @Body() dto: CoberturaDto): Promise<CoberturaVista> {
    try {
      return await this.cobertura.guardar(
        user.id,
        { sinMarcar: dto.sinMarcar, proximamenteDesde: dto.proximamenteDesde ?? null },
        dto.lugares.map((l) => ({
          nivel: l.nivel,
          provinciaId: l.provinciaId,
          localidadId: l.localidadId ?? null,
          cp: l.cp ?? null,
          estado: l.estado,
        })),
      );
    } catch (error) {
      if (error instanceof CoberturaInvalidaError) throw new BadRequestException(error.message);
      throw error;
    }
  }

  @Get('ubicaciones')
  ubicaciones(@Query('q') q: unknown): Ubicacion[] {
    return this.cobertura.ubicaciones(typeof q === 'string' ? q : '');
  }
}
