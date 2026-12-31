import { BadRequestException, Body, Controller, Get, Put, Query, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { Seccion } from '../equipo/permisos.js';
import type { User } from '../generated/prisma/client.js';
import type { Ubicacion } from '../envios/geo/catalogo.js';
import {
  ACCIONES_SIN_MARCAR,
  ESTADOS_COBERTURA,
  LARGO_MAX_BASE,
  LARGO_MAX_NOMBRE_ZONA,
  LARGO_MAX_PROXIMAMENTE,
  MAX_LUGARES,
  NIVELES_COBERTURA,
  type AccionSinMarcar,
  type EstadoCobertura,
  type NivelCobertura,
} from './cobertura.rules.js';
import { CoberturaInvalidaError, CoberturaService, type BarrioMapa, type CoberturaVista } from './cobertura.service.js';
import type { DireccionEncontrada } from './geo/georef-direcciones.js';
import { MAX_VERTICES, MAX_ZONAS, type FormaZona, type Punto } from './geo/zonas.js';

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

/** La forma la valida validarZonas (cobertura.rules.ts): adentro de Argentina, topes de puntos y radio. */
export class ZonaDto {
  @IsString()
  @MaxLength(LARGO_MAX_NOMBRE_ZONA * 2)
  nombre!: string;

  @IsIn(ESTADOS_COBERTURA)
  estado!: EstadoCobertura;

  @IsIn(['poligono', 'radio'])
  tipo!: 'poligono' | 'radio';

  @ValidateIf((o: ZonaDto) => o.tipo === 'poligono')
  @IsArray()
  @ArrayMinSize(3)
  @ArrayMaxSize(MAX_VERTICES)
  @IsArray({ each: true })
  @ArrayMinSize(2, { each: true })
  @ArrayMaxSize(2, { each: true })
  // Que cada par sea [lon, lat] numérico y adentro de Argentina lo revisa validarForma.
  puntos?: number[][];

  @ValidateIf((o: ZonaDto) => o.tipo === 'radio')
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(2)
  @IsNumber({ allowNaN: false, allowInfinity: false }, { each: true })
  centro?: number[];

  @ValidateIf((o: ZonaDto) => o.tipo === 'radio')
  @IsInt()
  radioMetros?: number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(LARGO_MAX_BASE * 2)
  base?: string | null;
}

function formaDeDto(z: ZonaDto): FormaZona {
  if (z.tipo === 'radio') {
    return { tipo: 'radio', centro: (z.centro ?? []) as unknown as Punto, radioMetros: z.radioMetros ?? 0 };
  }
  return { tipo: 'poligono', puntos: (z.puntos ?? []) as unknown as Punto[] };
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

  /** Opcional para que un panel viejo abierto no borre las zonas al guardar. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_ZONAS)
  @ValidateNested({ each: true })
  @Type(() => ZonaDto)
  zonas?: ZonaDto[];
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
      const zonas =
        dto.zonas?.map((z) => ({ nombre: z.nombre, estado: z.estado, forma: formaDeDto(z), base: z.base ?? null })) ??
        (await this.cobertura.obtener(user.id)).zonas;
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
        zonas,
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

  /** Los contornos de los barrios de la Ciudad para el mapa. */
  @Get('barrios')
  barrios(): BarrioMapa[] {
    return this.cobertura.barrios();
  }

  /** Ubica una dirección o una esquina (la base de un radio, un punto de una zona), en la provincia elegida si viene. */
  @Get('direcciones')
  async direcciones(@CurrentUser() user: User, @Query('q') q: unknown, @Query('provincia') provincia: unknown): Promise<DireccionEncontrada[]> {
    const provinciaId = typeof provincia === 'string' && /^\d{2}$/.test(provincia) ? provincia : null;
    try {
      return await this.cobertura.direcciones(user.id, typeof q === 'string' ? q : '', provinciaId);
    } catch (error) {
      if (error instanceof CoberturaInvalidaError) throw new BadRequestException(error.message);
      throw error;
    }
  }
}
