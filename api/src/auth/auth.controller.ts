import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Logger, Post, Req, Res, UseGuards } from '@nestjs/common';
import { IsEmail, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { esAdmin } from '../admin/admin.guard.js';
import { AgentsService } from '../agents/agents.service.js';
import { CALENDARIO_GOOGLE, CalendarService } from '../calendar/calendar.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.service.js';
import { CuentaService } from './cuenta.service.js';
import { EmailRecuperacionService } from './email-recuperacion.service.js';
import { aUsuarioPublico, aUsuarioPublicoDeMiembro, type UsuarioPublico } from './auth.types.js';
import { nombreCookie, opcionesDeCookie } from './cookie.js';
import { COOKIE_CONECTAR, COOKIE_CONSENTIR, SEGUNDOS_CONECTAR } from './cookies-de-paso.js';
import { CurrentMiembro, CurrentUser } from './current-user.decorator.js';
import { GoogleAuthGuard, type RequestConConexion } from './guards/google-auth.guard.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { LoginWhatsappService } from './login-whatsapp.service.js';
import { PASSWORD_MAX } from './password.js';
import { destinoTrasLogin, ponerCookieDeSesion } from './sesion.js';
import { ReglasDePassword } from './password.dto.js';
import { MarcarTutorialesDto } from './tutoriales.js';
import type { User } from '../generated/prisma/client.js';
import type { Env } from '../config/env.js';
import { CUALQUIER_MIEMBRO, Seccion, type MiembroDeSesion } from '../equipo/permisos.js';

export class CambiarPasswordDto {
  @ReglasDePassword()
  nueva!: string;

  /** Obligatoria sólo si la cuenta ya tiene contraseña. */
  @IsOptional()
  @IsString()
  @MaxLength(PASSWORD_MAX)
  actual?: string;
}

export class SolicitarEmailRecuperacionDto {
  @IsEmail({}, { message: 'Revisá el email.' })
  @MaxLength(254)
  email!: string;

  /** La actual: una sesión robada sola no alcanza para redirigir la recuperación. */
  @IsString()
  @MaxLength(PASSWORD_MAX)
  password!: string;
}

export class ConfirmarEmailRecuperacionDto {
  @IsString()
  @Matches(/^\d{6}$/, { message: 'El código tiene 6 dígitos.' })
  codigo!: string;
}

/** Lo que /cuenta lee de `?google=` al volver de conectar Google. */
type ResultadoEnCuenta = 'conectado' | 'google_en_uso' | 'migracion_incompleta';

@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly authService: AuthService,
    private readonly cuentaService: CuentaService,
    private readonly agentsService: AgentsService,
    private readonly calendarService: CalendarService,
    private readonly logins: LoginWhatsappService,
    private readonly emailsRecuperacion: EmailRecuperacionService,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /**
   * Arranca el flujo: el guard redirige a Google. Con `?consentir=1` fuerza la
   * pantalla de consentimiento (ver GoogleAuthGuard).
   */
  @Get('google')
  @UseGuards(GoogleAuthGuard)
  google(): void {}

  /**
   * Una cuenta ya logueada (típicamente creada con WhatsApp) suma su Google
   * Calendar: deja una cookie corta que el callback reconoce y va al mismo
   * consentimiento que el login.
   */
  @Get('google/conectar')
  @UseGuards(JwtAuthGuard)
  async conectarGoogle(@CurrentUser() user: User, @Res() res: Response): Promise<void> {
    const token = await this.authService.emitirTokenDePaso(user.id, 'conectar', SEGUNDOS_CONECTAR);
    res.cookie(COOKIE_CONECTAR, token, { ...opcionesDeCookie(this.config), maxAge: SEGUNDOS_CONECTAR * 1000 });
    res.redirect('/auth/google');
  }

  /** Vuelta de Google: firmamos la sesión, la dejamos en cookie y volvemos al front. */
  @Get('google/callback')
  @UseGuards(GoogleAuthGuard)
  async googleCallback(
    @CurrentUser() user: User,
    @Req() req: RequestConConexion,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    if (req.reconsentirGoogle) {
      // El token guardado falta o ya no sirve: otra vuelta, esta vez consintiendo.
      res.redirect('/auth/google?consentir=1');
      return;
    }

    res.clearCookie(COOKIE_CONSENTIR, opcionesDeCookie(this.config));
    ponerCookieDeSesion(res, this.config, await this.authService.issueSessionToken(user));
    const frontendUrl = this.config.get('FRONTEND_URL', { infer: true });

    if (req.conexionGoogle) {
      res.clearCookie(COOKIE_CONECTAR, opcionesDeCookie(this.config));
      const resultado = req.conexionGoogle === 'conectado' ? await this.pasarAGoogle(user) : req.conexionGoogle;
      res.redirect(`${frontendUrl}/cuenta?google=${resultado}`);
      return;
    }

    res.redirect(`${frontendUrl}${await destinoTrasLogin(this.agentsService, user, this.config.get('ADMIN_EMAILS', { infer: true }))}`);
  }

  @Seccion(CUALQUIER_MIEMBRO)
  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser() user: User, @CurrentMiembro() miembro: MiembroDeSesion | null): Promise<UsuarioPublico> {
    if (miembro) return aUsuarioPublicoDeMiembro(user, await this.agentsService.findByUserId(user.id), miembro);
    return aUsuarioPublico(user, await this.agentsService.findByUserId(user.id), {
      emailDisponible: this.emailsRecuperacion.disponible(),
      esAdmin: esAdmin(user, this.config.get('ADMIN_EMAILS', { infer: true })),
    });
  }

  /**
   * Sumar o cambiar el email de recuperación (LAU-109): pide la contraseña
   * actual y manda un código a la dirección nueva. No queda guardado hasta
   * confirmarlo.
   */
  @Post('email-recuperacion')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.ACCEPTED)
  async solicitarEmailRecuperacion(
    @CurrentUser() user: User,
    @Body() dto: SolicitarEmailRecuperacionDto,
  ): Promise<void> {
    await this.emailsRecuperacion.solicitar(user, dto.email, dto.password);
  }

  @Post('email-recuperacion/confirmar')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async confirmarEmailRecuperacion(
    @CurrentUser() user: User,
    @Body() dto: ConfirmarEmailRecuperacionDto,
  ): Promise<{ emailRecuperacion: string | null }> {
    const actualizado = await this.emailsRecuperacion.confirmar(user, dto.codigo);
    return { emailRecuperacion: actualizado.emailRecuperacion };
  }

  /**
   * Poner (después del QR) o cambiar la contraseña de una cuenta con WhatsApp.
   * Cierra las demás sesiones; ésta sigue con una cookie nueva.
   */
  @Post('password')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  async cambiarPassword(
    @CurrentUser() user: User,
    @Body() dto: CambiarPasswordDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const actualizado = await this.logins.cambiarPassword(user, dto.nueva, dto.actual);
    if (user.passwordHash) this.emailsRecuperacion.avisarCambioDePassword(actualizado);
    ponerCookieDeSesion(res, this.config, await this.authService.issueSessionToken(actualizado));
  }

  /**
   * Marca recorridos guiados como vistos (al terminarlos o saltearlos). Suma
   * sin duplicar en un solo UPDATE: dos pestañas que cierran a la vez no se
   * pisan la lista.
   */
  @Seccion(CUALQUIER_MIEMBRO)
  @Post('tutoriales')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  async marcarTutoriales(@CurrentUser() user: User, @Body() dto: MarcarTutorialesDto): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE "User"
      SET "tutorialesVistos" = ARRAY(SELECT DISTINCT unnest("tutorialesVistos" || ${dto.claves}::text[]))
      WHERE id = ${user.id}`;
  }

  /** Cierra la sesión en todos los dispositivos, no sólo en éste. */
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.authService.cerrarSesiones((req.cookies as Record<string, string> | undefined)?.[nombreCookie(this.config)]);
    res.clearCookie(nombreCookie(this.config), opcionesDeCookie(this.config));
    res.clearCookie(COOKIE_CONECTAR, opcionesDeCookie(this.config));
  }

  /**
   * Baja de cuenta: revoca el acceso a Google y borra todos los datos. No tiene
   * vuelta atrás, así que el front pide confirmación escrita antes de llamar.
   * `chequeoDeOrigen` ya corta cualquier DELETE que no venga del front.
   */
  @Delete('me')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  async eliminarCuenta(
    @CurrentUser() user: User,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.cuentaService.eliminar(user);
    res.clearCookie(nombreCookie(this.config), opcionesDeCookie(this.config));
  }

  /**
   * Copia la agenda local a Google y recién si no quedó nada pendiente cambia
   * `calendario`: con un corte a mitad, la cuenta sigue en local (con lo que
   * falta) y reintenta la próxima vez que conecte.
   */
  private async pasarAGoogle(user: User): Promise<ResultadoEnCuenta> {
    if (user.calendario === CALENDARIO_GOOGLE) return 'conectado';
    const { migrados, pendientes } = await this.calendarService.migrarLocalAGoogle(user);
    this.logger.log(`Google conectado para ${user.id}: ${migrados} eventos copiados, ${pendientes} pendientes.`);
    if (pendientes > 0) return 'migracion_incompleta';
    await this.prisma.user.update({ where: { id: user.id }, data: { calendario: CALENDARIO_GOOGLE } });
    return 'conectado';
  }
}
