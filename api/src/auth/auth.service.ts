import { ConflictException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service.js';
import type { User } from '../generated/prisma/client.js';
import type { Env } from '../config/env.js';
import { permisosDeRol, type MiembroDeSesion } from '../equipo/permisos.js';
import type { JwtPayload, PerfilGoogle } from './auth.types.js';
import { SCOPE_CALENDARIO, verificarRefreshTokenDeGoogle } from './google-refresh.js';
import { decryptToken, encryptToken } from './token-crypto.js';
import { esGoogleIdDev, googleIdDev } from './usuario-dev.js';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /**
   * Crea o actualiza al usuario que volvió de Google.
   * Google sólo manda refresh_token en el primer consentimiento: si esta vez
   * no vino, se conserva el que ya estaba guardado.
   */
  async validateGoogleUser(perfil: PerfilGoogle): Promise<User> {
    const refreshCifrado = perfil.refreshToken
      ? encryptToken(perfil.refreshToken, this.config.get('TOKEN_ENCRYPTION_KEY', { infer: true }))
      : undefined;

    if (!refreshCifrado) {
      // Se loguea el googleId y no el email: es igual de útil para depurar y
      // no deja datos de la cuenta de Google en los logs.
      this.logger.warn(
        `Google no devolvió refresh token para ${perfil.googleId}; se mantiene el anterior si existía.`,
      );
    }

    return this.prisma.user.upsert({
      where: { googleId: perfil.googleId },
      create: {
        googleId: perfil.googleId,
        email: perfil.email,
        name: perfil.name,
        avatarUrl: perfil.avatarUrl,
        googleRefreshToken: refreshCifrado,
      },
      update: {
        email: perfil.email,
        name: perfil.name,
        avatarUrl: perfil.avatarUrl,
        ...(refreshCifrado ? { googleRefreshToken: refreshCifrado } : {}),
      },
    });
  }

  /**
   * Para un login que volvió de Google sin refresh token: ¿hay que pedir el
   * consentimiento de nuevo? Sí si la cuenta no existe o no tiene token, o si
   * Google dice que el guardado ya no sirve. Con Google sin responder no se
   * fuerza nada: el login sigue con lo que hay.
   */
  async necesitaConsentimientoGoogle(googleId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { googleId },
      select: { googleRefreshToken: true },
    });
    if (!user?.googleRefreshToken) return true;

    let refreshToken: string;
    try {
      refreshToken = decryptToken(user.googleRefreshToken, this.config.get('TOKEN_ENCRYPTION_KEY', { infer: true }));
    } catch {
      return true;
    }

    const estado = await verificarRefreshTokenDeGoogle(
      refreshToken,
      {
        clientId: this.config.get('GOOGLE_CLIENT_ID', { infer: true }),
        clientSecret: this.config.get('GOOGLE_CLIENT_SECRET', { infer: true }),
      },
      SCOPE_CALENDARIO,
    );
    return estado === 'requiere_consentimiento';
  }

  /**
   * Un titular que ya tiene cuenta (típicamente creada con WhatsApp) conecta
   * su Google Calendar. No cambia `calendario`: eso recién pasa cuando la
   * agenda local terminó de copiarse (ver `CalendarService.migrarLocalAGoogle`).
   * El email de Google sólo se adopta si la cuenta no tenía uno y nadie más lo usa.
   */
  async conectarGoogle(userId: string, perfil: PerfilGoogle): Promise<User> {
    const [user, otroPorGoogle, otroPorEmail] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: userId } }),
      this.prisma.user.findUnique({ where: { googleId: perfil.googleId }, select: { id: true } }),
      this.prisma.user.findUnique({ where: { email: perfil.email }, select: { id: true } }),
    ]);
    if (otroPorGoogle && otroPorGoogle.id !== userId) {
      throw new ConflictException('Esa cuenta de Google ya es de otro usuario de Trato.');
    }
    if (!perfil.refreshToken && !user.googleRefreshToken) {
      throw new UnauthorizedException('Google no devolvió acceso al calendario.');
    }

    const adoptaEmail = !user.email && (!otroPorEmail || otroPorEmail.id === userId);
    return this.prisma.user.update({
      where: { id: userId },
      data: {
        googleId: perfil.googleId,
        ...(adoptaEmail ? { email: perfil.email } : {}),
        name: user.name ?? perfil.name,
        avatarUrl: user.avatarUrl ?? perfil.avatarUrl,
        ...(perfil.refreshToken
          ? { googleRefreshToken: encryptToken(perfil.refreshToken, this.config.get('TOKEN_ENCRYPTION_KEY', { infer: true })) }
          : {}),
      },
    });
  }

  /**
   * Usuario del login de desarrollo: sin refresh token de Google y con la
   * agenda local. Con email se reconoce por el prefijo "dev:" de `googleId`;
   * con teléfono imita una cuenta creada con WhatsApp (sin Google). Nunca pisa
   * a un usuario real: ni uno de Google con ese email ni uno con ese número y
   * una sesión de WhatsApp de verdad.
   */
  async upsertUsuarioDev(email: string, telefono?: string): Promise<User> {
    if (telefono) return this.upsertUsuarioDevPorTelefono(telefono);

    const existente = await this.prisma.user.findUnique({ where: { email } });
    if (existente && !esGoogleIdDev(existente.googleId)) {
      throw new ConflictException('Ese email ya es de un usuario de Google: usá otro para el login de desarrollo.');
    }

    return this.prisma.user.upsert({
      where: { googleId: googleIdDev(email) },
      create: { googleId: googleIdDev(email), email, name: 'Usuario dev', calendario: 'local' },
      update: {},
    });
  }

  private async upsertUsuarioDevPorTelefono(telefono: string): Promise<User> {
    const existente = await this.prisma.user.findUnique({
      where: { phoneNumber: telefono },
      include: { whatsappCloud: { select: { userId: true } } },
    });
    if (existente?.whatsappCloud || (existente && existente.googleId && !esGoogleIdDev(existente.googleId))) {
      throw new ConflictException('Ese número ya es de una cuenta real: usá otro para el login de desarrollo.');
    }
    if (existente) {
      const { whatsappCloud: _cuenta, ...user } = existente;
      return user;
    }
    // Imita una cuenta de antes de la API oficial creada con WhatsApp (entra con número y contraseña).
    return this.prisma.user.create({
      data: { phoneNumber: telefono, name: 'Usuario dev', calendario: 'local' },
    });
  }


  findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  /** JWT propio que después viaja en la cookie httpOnly. */
  issueSessionToken(user: User): Promise<string> {
    const payload: JwtPayload = { sub: user.id, email: user.email, sv: user.sesionVersion };
    return this.jwt.signAsync(payload);
  }

  /**
   * El usuario de una sesión ya verificada (firma y vencimiento), o null si no
   * es una sesión, el usuario no existe o la versión quedó vieja: un cambio de
   * contraseña o un logout la sube y deja afuera a todas las sesiones previas.
   */
  async usuarioDeSesion(payload: JwtPayload): Promise<User | null> {
    // La de un miembro no es la sesión del dueño: sólo la acepta `sesionDe`.
    if (payload.tipo || payload.mid !== undefined) return null;
    const user = await this.findById(payload.sub);
    return user?.sesionVersion === (payload.sv ?? 0) ? user : null;
  }

  /**
   * La sesión de la request: la del dueño o la de un miembro del equipo. La de
   * un miembro devuelve la cuenta del dueño (sobre la que actúa) y sus
   * permisos; vale mientras siga en esa cuenta, con contraseña y con la misma
   * versión de sesión. Los permisos se leen en cada request: un cambio del
   * dueño corre en el momento.
   */
  async sesionDe(payload: JwtPayload): Promise<{ user: User; miembro: MiembroDeSesion | null } | null> {
    if (payload.mid === undefined) {
      const user = await this.usuarioDeSesion(payload);
      return user ? { user, miembro: null } : null;
    }
    if (payload.tipo || payload.sv === undefined) return null;
    const miembro = await this.prisma.miembroEquipo.findUnique({
      where: { id: payload.mid },
      include: { user: true },
    });
    if (
      !miembro ||
      miembro.userId !== payload.sub ||
      miembro.passwordHash === null ||
      miembro.sesionVersion !== payload.sv
    ) {
      return null;
    }
    const guardados = await this.prisma.permisosRolEquipo.findUnique({
      where: { userId_rol: { userId: miembro.userId, rol: miembro.rol } },
    });
    return {
      user: miembro.user,
      miembro: {
        id: miembro.id,
        nombre: miembro.nombre,
        email: miembro.email,
        rol: miembro.rol,
        permisos: permisosDeRol(miembro.rol, guardados?.permisos),
      },
    };
  }

  /** Sesión de un miembro: firmada como la del dueño, con `mid` y la versión del miembro. */
  emitirSesionDeMiembro(miembro: { id: string; userId: string; sesionVersion: number }): Promise<string> {
    const payload: JwtPayload = { sub: miembro.userId, mid: miembro.id, sv: miembro.sesionVersion };
    return this.jwt.signAsync(payload);
  }

  /** Como `usuarioDeSesion`, pero desde el token crudo de la cookie. */
  async verificarSesion(token: string | undefined): Promise<User | null> {
    const payload = await this.verificarFirma(token);
    return payload ? this.usuarioDeSesion(payload) : null;
  }

  /**
   * Logout: cierra todas las sesiones de la cuenta, no sólo la de este
   * navegador. Sólo una sesión vigente puede hacerlo; si no, una cookie ya
   * invalidada serviría para echar al dueño una y otra vez.
   */
  async cerrarSesiones(token: string | undefined): Promise<void> {
    const payload = await this.verificarFirma(token);
    if (!payload || payload.tipo) return;
    if (payload.mid !== undefined) {
      // Un miembro cierra sus sesiones, no las del dueño.
      await this.prisma.miembroEquipo.updateMany({
        where: { id: payload.mid, userId: payload.sub, sesionVersion: payload.sv ?? -1 },
        data: { sesionVersion: { increment: 1 } },
      });
      return;
    }
    await this.prisma.user.updateMany({
      where: { id: payload.sub, sesionVersion: payload.sv ?? 0 },
      data: { sesionVersion: { increment: 1 } },
    });
  }

  /** Token corto de un paso intermedio (conectar Google). */
  emitirTokenDePaso(userId: string, tipo: 'conectar', segundos: number): Promise<string> {
    const payload: JwtPayload = { sub: userId, tipo };
    return this.jwt.signAsync(payload, { expiresIn: segundos });
  }

  /** Devuelve el `userId` de un token de paso válido del tipo esperado, o null. */
  async verificarTokenDePaso(token: string | undefined, tipo: Exclude<JwtPayload['tipo'], undefined>): Promise<string | null> {
    const payload = await this.verificarFirma(token);
    return payload?.tipo === tipo ? payload.sub : null;
  }

  private async verificarFirma(token: string | undefined): Promise<JwtPayload | null> {
    if (!token) return null;
    try {
      return await this.jwt.verifyAsync<JwtPayload>(token);
    } catch {
      return null;
    }
  }
}
