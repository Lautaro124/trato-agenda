import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Ip,
  Param,
  Patch,
  Post,
  Put,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsIn, IsObject, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import type { Response } from 'express';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ReglasDePassword } from '../auth/password.dto.js';
import { PASSWORD_MAX } from '../auth/password.js';
import { AuthService } from '../auth/auth.service.js';
import { ponerCookieDeSesion } from '../auth/sesion.js';
import type { Env } from '../config/env.js';
import type { User } from '../generated/prisma/client.js';
import { EquipoService, type LinkDeAcceso, type MiembroPublico, type RolPublico } from './equipo.service.js';
import { CLAVES_ROL, esRol, type Permisos, type RolEquipo } from './permisos.js';

const recortar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class InvitarMiembroDto {
  @Transform(recortar)
  @IsString()
  @MinLength(1, { message: 'Poné el nombre.' })
  @MaxLength(80)
  nombre!: string;

  @Transform(recortar)
  @IsEmail({}, { message: 'Revisá el email.' })
  @MaxLength(254)
  email!: string;

  @IsIn(CLAVES_ROL, { message: 'Elegí un rol.' })
  rol!: RolEquipo;

  @IsOptional()
  @IsBoolean()
  enviarEmail?: boolean;
}

export class ActualizarMiembroDto {
  @IsOptional()
  @Transform(recortar)
  @IsString()
  @MinLength(1, { message: 'Poné el nombre.' })
  @MaxLength(80)
  nombre?: string;

  @IsOptional()
  @IsIn(CLAVES_ROL, { message: 'Elegí un rol.' })
  rol?: RolEquipo;
}

export class RegenerarLinkDto {
  @IsOptional()
  @IsBoolean()
  enviarEmail?: boolean;
}

export class PermisosRolDto {
  /** { [seccion]: "ver" | "editar" }: lo desconocido se descarta al guardar. */
  @IsObject()
  permisos!: Record<string, unknown>;
}

export class TokenInvitacionDto {
  @IsString()
  @MinLength(20)
  @MaxLength(100)
  token!: string;
}

export class AceptarInvitacionDto extends TokenInvitacionDto {
  @ReglasDePassword()
  password!: string;
}

export class LoginMiembroDto {
  @Transform(recortar)
  @IsEmail({}, { message: 'Revisá el email.' })
  @MaxLength(254)
  email!: string;

  @IsString()
  @MaxLength(PASSWORD_MAX)
  password!: string;
}

function rolValidoOFalla(rol: string): RolEquipo {
  if (!esRol(rol)) throw new BadRequestException('Ese rol no existe.');
  return rol;
}

/**
 * Lo administra sólo el dueño: el controlador no tiene `@Seccion`, así que
 * JwtAuthGuard rechaza a cualquier miembro del equipo.
 */
@Controller('equipo')
@UseGuards(JwtAuthGuard)
export class EquipoController {
  constructor(private readonly equipo: EquipoService) {}

  @Get()
  async listar(
    @CurrentUser() user: User,
  ): Promise<{ miembros: MiembroPublico[]; roles: RolPublico[]; emailDisponible: boolean }> {
    return { ...(await this.equipo.listar(user.id)), emailDisponible: this.equipo.emailDisponible() };
  }

  @Post('miembros')
  invitar(@CurrentUser() user: User, @Body() dto: InvitarMiembroDto): Promise<{ miembro: MiembroPublico } & LinkDeAcceso> {
    return this.equipo.invitar(user, { ...dto, enviarEmail: dto.enviarEmail ?? false });
  }

  @Patch('miembros/:id')
  actualizar(@CurrentUser() user: User, @Param('id') id: string, @Body() dto: ActualizarMiembroDto): Promise<MiembroPublico> {
    return this.equipo.actualizar(user.id, id, dto);
  }

  @Delete('miembros/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  quitar(@CurrentUser() user: User, @Param('id') id: string): Promise<void> {
    return this.equipo.quitar(user.id, id);
  }

  @Post('miembros/:id/link')
  regenerarLink(@CurrentUser() user: User, @Param('id') id: string, @Body() dto: RegenerarLinkDto): Promise<LinkDeAcceso> {
    return this.equipo.regenerarLink(user, id, dto.enviarEmail ?? false);
  }

  @Put('roles/:rol')
  async guardarRol(@CurrentUser() user: User, @Param('rol') rol: string, @Body() dto: PermisosRolDto): Promise<{ permisos: Permisos }> {
    return { permisos: await this.equipo.guardarPermisosDeRol(user.id, rolValidoOFalla(rol), dto.permisos) };
  }

  @Delete('roles/:rol')
  async restaurarRol(@CurrentUser() user: User, @Param('rol') rol: string): Promise<{ permisos: Permisos }> {
    return { permisos: await this.equipo.restaurarRol(user.id, rolValidoOFalla(rol)) };
  }
}

/**
 * Las puertas públicas de los empleados: ver y usar el link de acceso, y
 * entrar con email + contraseña. El token va en el cuerpo, nunca en la URL.
 */
@Controller('equipo/acceso')
export class AccesoEquipoController {
  constructor(
    private readonly equipo: EquipoService,
    private readonly authService: AuthService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Post('invitacion')
  @HttpCode(HttpStatus.OK)
  verInvitacion(@Body() dto: TokenInvitacionDto, @Ip() ip: string): Promise<{ nombre: string; email: string; cuenta: string | null }> {
    return this.equipo.verInvitacion(dto.token, ip);
  }

  @Post('invitacion/aceptar')
  @HttpCode(HttpStatus.OK)
  async aceptar(
    @Body() dto: AceptarInvitacionDto,
    @Ip() ip: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ destino: '/inicio' }> {
    const miembro = await this.equipo.aceptarInvitacion(dto.token, dto.password, ip);
    ponerCookieDeSesion(res, this.config, await this.authService.emitirSesionDeMiembro(miembro));
    return { destino: '/inicio' };
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginMiembroDto,
    @Ip() ip: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ destino: '/inicio' }> {
    const miembro = await this.equipo.entrar(dto.email, dto.password, ip);
    ponerCookieDeSesion(res, this.config, await this.authService.emitirSesionDeMiembro(miembro));
    return { destino: '/inicio' };
  }
}
