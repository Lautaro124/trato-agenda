import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import type { Request } from 'express';
import { Strategy } from 'passport-jwt';
import type { Env } from '../config/env.js';
import { AuthService } from './auth.service.js';
import type { MiembroDeSesion } from '../equipo/permisos.js';
import type { JwtPayload } from './auth.types.js';
import type { User } from '../generated/prisma/client.js';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    config: ConfigService<Env, true>,
    private readonly authService: AuthService,
  ) {
    const cookieName = config.get('SESSION_COOKIE_NAME', { infer: true });

    super({
      // La sesión viaja en cookie httpOnly, no en el header Authorization.
      jwtFromRequest: (req: Request): string | null =>
        (req.cookies as Record<string, string> | undefined)?.[cookieName] ?? null,
      ignoreExpiration: false,
      secretOrKey: config.get('JWT_SECRET', { infer: true }),
      passReqToCallback: true,
    });
  }

  async validate(req: Request & { miembro?: MiembroDeSesion | null }, payload: JwtPayload): Promise<User> {
    // Rechaza los tokens de un paso intermedio (se firman con el mismo secreto),
    // los de un usuario borrado y las sesiones cerradas por un cambio de
    // contraseña o un logout. La de un miembro del equipo devuelve la cuenta
    // del dueño y deja al miembro en la request: JwtAuthGuard chequea sus
    // permisos y `@CurrentUser()` sigue dando la cuenta sobre la que se actúa.
    const sesion = await this.authService.sesionDe(payload);
    if (!sesion) throw new UnauthorizedException('La sesión ya no es válida.');
    req.miembro = sesion.miembro;
    return sesion.user;
  }
}
