import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, UseGuards } from '@nestjs/common';
import { IsBoolean, IsIn, IsString, Length, MaxLength } from 'class-validator';
import { CurrentUser } from '../../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import type { User } from '../../generated/prisma/client.js';
import {
  ENVIOS,
  LARGO_MAX_ETIQUETA,
  LARGO_MAX_NOMBRE,
  LARGO_MAX_TEXTO,
  LARGO_MAX_VALOR,
  TIPOS_VARIABLE,
  type Envio,
  type TipoVariable,
  type VariablePropia,
} from './plantillas.rules.js';
import {
  PlantillasWhatsapp,
  type ConfiguracionPlantillas,
  type Personalizada,
  type PlantillaPublica,
} from './plantillas.service.js';
import { Seccion } from '../../equipo/permisos.js';

/** Un borrador puede estar incompleto: se valida entero al mandarlo a revisión. */
export class GuardarPlantillaDto {
  @IsString()
  @MaxLength(LARGO_MAX_NOMBRE)
  nombre!: string;

  @IsIn(ENVIOS)
  envio!: Envio;

  @IsString()
  @MaxLength(LARGO_MAX_TEXTO)
  texto!: string;
}

export class ActivarPlantillaDto {
  @IsBoolean()
  activa!: boolean;
}

export class DescartarPlantillaDto {
  @IsBoolean()
  descartada!: boolean;
}

export class CrearVariableDto {
  @IsString()
  @Length(1, LARGO_MAX_ETIQUETA)
  etiqueta!: string;

  @IsIn(TIPOS_VARIABLE)
  tipo!: TipoVariable;

  @IsString()
  @Length(1, LARGO_MAX_VALOR)
  valor!: string;
}

export class CambiarVariableDto {
  @IsString()
  @Length(1, LARGO_MAX_VALOR)
  valor!: string;
}

/** Las plantillas de WhatsApp de la cuenta. Todo del usuario autenticado. */
@Seccion('asistente')
@Controller('whatsapp/plantillas')
@UseGuards(JwtAuthGuard)
export class PlantillasController {
  constructor(private readonly plantillas: PlantillasWhatsapp) {}

  @Get()
  configuracion(@CurrentUser() user: User): Promise<ConfiguracionPlantillas> {
    return this.plantillas.configuracion(user.id);
  }

  @Post()
  crear(@CurrentUser() user: User, @Body() dto: GuardarPlantillaDto): Promise<PlantillaPublica> {
    return this.plantillas.crear(user.id, dto);
  }

  // Las variables van antes que `:id`, para que no las tome como un id.
  @Post('variables')
  crearVariable(@CurrentUser() user: User, @Body() dto: CrearVariableDto): Promise<VariablePropia> {
    return this.plantillas.crearVariable(user.id, dto);
  }

  @Put('variables/:clave')
  cambiarVariable(
    @CurrentUser() user: User,
    @Param('clave') clave: string,
    @Body() dto: CambiarVariableDto,
  ): Promise<VariablePropia> {
    return this.plantillas.cambiarVariable(user.id, clave, dto.valor);
  }

  @Delete('variables/:clave')
  @HttpCode(HttpStatus.NO_CONTENT)
  eliminarVariable(@CurrentUser() user: User, @Param('clave') clave: string): Promise<void> {
    return this.plantillas.eliminarVariable(user.id, clave);
  }

  @Put(':id')
  guardar(@CurrentUser() user: User, @Param('id') id: string, @Body() dto: GuardarPlantillaDto): Promise<PlantillaPublica> {
    return this.plantillas.guardar(user.id, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  eliminar(@CurrentUser() user: User, @Param('id') id: string): Promise<void> {
    return this.plantillas.eliminar(user.id, id);
  }

  /** La crea en la cuenta de Meta del dueño, para que la revisen. */
  @Post(':id/revision')
  @HttpCode(HttpStatus.OK)
  mandarARevision(@CurrentUser() user: User, @Param('id') id: string): Promise<PlantillaPublica> {
    return this.plantillas.mandarARevision(user.id, id);
  }

  /** Sólo las de Trato: el cambio se guarda como una propia nueva y la de Trato deja de usarse. */
  @Post(':id/personalizar')
  personalizar(@CurrentUser() user: User, @Param('id') id: string, @Body() dto: GuardarPlantillaDto): Promise<Personalizada> {
    return this.plantillas.personalizar(user.id, id, dto);
  }

  /** Sólo las de Trato: el dueño decide no usarla, o vuelve a usarla. */
  @Put(':id/descartada')
  descartar(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: DescartarPlantillaDto,
  ): Promise<{ descartada: boolean; activaPago: string | null }> {
    return this.plantillas.descartar(user.id, id, dto.descartada);
  }

  /** El dueño acepta usarla en el aviso de pago: Meta puede cobrarle cada mensaje. */
  @Put(':id/activa')
  activar(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: ActivarPlantillaDto,
  ): Promise<{ activaPago: string | null }> {
    return this.plantillas.activar(user.id, id, dto.activa);
  }
}
