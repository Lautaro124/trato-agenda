import { Body, Controller, GoneException, HttpCode, HttpStatus, Ip, Post, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Transform } from 'class-transformer';
import { IsString, Matches, MaxLength } from 'class-validator';
import type { Response } from 'express';
import { AgentsService } from '../agents/agents.service.js';
import type { Env } from '../config/env.js';
import type { User } from '../generated/prisma/client.js';
import { AuthService } from './auth.service.js';
import type { DestinoTrasLogin } from './auth.types.js';
import { CodigoAccesoService } from './codigo-acceso.service.js';
import { EmailRecuperacionService } from './email-recuperacion.service.js';
import { normalizarTelefono } from './telefono.js';
import { LoginWhatsappService } from './login-whatsapp.service.js';
import { ReglasDePassword } from './password.dto.js';
import { PASSWORD_MAX } from './password.js';
import { destinoTrasLogin, ponerCookieDeSesion } from './sesion.js';

const aTelefono = ({ value }: { value: unknown }) => (typeof value === 'string' ? normalizarTelefono(value) : value);

export class SolicitarCodigoDto {
  @Transform(aTelefono)
  @IsString()
  @Matches(/^\d{8,15}$/, { message: 'El número tiene que tener entre 8 y 15 dígitos, con código de país.' })
  telefono!: string;
}

export class LoginWhatsappDto extends SolicitarCodigoDto {
  @IsString()
  @MaxLength(PASSWORD_MAX)
  password!: string;
}

/** Recuperar: el código prueba que se tiene el WhatsApp y se elige una contraseña nueva. */
export class VerificarCodigoDto extends SolicitarCodigoDto {
  @IsString()
  @Matches(/^\d{6}$/, { message: 'El código tiene 6 dígitos.' })
  codigo!: string;

  @ReglasDePassword()
  nuevaPassword!: string;
}

/**
 * Las puertas de entrada sin Google de las cuentas creadas con WhatsApp: entrar
 * con número + contraseña (anda con WhatsApp desconectado) y recuperar la
 * contraseña con un código que llega al email de recuperación verificado. Son
 * públicas; los límites de abuso viven en los servicios.
 */
@Controller('auth/whatsapp')
export class WhatsappAuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly codigos: CodigoAccesoService,
    private readonly logins: LoginWhatsappService,
    private readonly emailsRecuperacion: EmailRecuperacionService,
    private readonly agentsService: AgentsService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /**
   * Crear la cuenta escaneando el QR quedó cerrado: las cuentas nuevas se crean
   * con Google y conectan WhatsApp Business por la API oficial.
   */
  @Post('alta')
  iniciarAlta(): never {
    throw new GoneException('Las cuentas nuevas se crean con Google y conectan WhatsApp Business desde Trato.');
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginWhatsappDto,
    @Ip() ip: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ destino: DestinoTrasLogin }> {
    const user = await this.logins.entrar(dto.telefono, dto.password, ip);
    return this.entrar(user, res);
  }

  /** Siempre 202: la respuesta no dice si el número tiene cuenta. */
  @Post('codigo')
  @HttpCode(HttpStatus.ACCEPTED)
  solicitarCodigo(@Body() dto: SolicitarCodigoDto, @Ip() ip: string): void {
    this.codigos.solicitar(dto.telefono, ip);
  }

  @Post('codigo/verificar')
  @HttpCode(HttpStatus.OK)
  async verificarCodigo(
    @Body() dto: VerificarCodigoDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ destino: DestinoTrasLogin }> {
    const { id } = await this.codigos.verificar(dto.telefono, dto.codigo);
    const user = await this.logins.guardar(id, dto.nuevaPassword);
    this.emailsRecuperacion.avisarCambioDePassword(user);
    return this.entrar(user, res);
  }

  private async entrar(user: User, res: Response): Promise<{ destino: DestinoTrasLogin }> {
    ponerCookieDeSesion(res, this.config, await this.authService.issueSessionToken(user));
    return { destino: await destinoTrasLogin(this.agentsService, user, this.config.get('ADMIN_EMAILS', { infer: true })) };
  }
}
