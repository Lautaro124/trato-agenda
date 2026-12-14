import { ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthGuard, AuthGuardAuthenticateOptions } from '@nestjs/passport';
import type { Request, Response } from 'express';
import type { AuthenticateOptionsGoogle } from 'passport-google-oauth20';
import type { Env } from '../../config/env.js';
import { opcionesDeCookie } from '../cookie.js';
import { COOKIE_CONECTAR, COOKIE_CONSENTIR, SEGUNDOS_CONSENTIR } from '../cookies-de-paso.js';
import type { InfoGoogle, ResultadoConexionGoogle } from '../google.strategy.js';

export type RequestConConexion = Request & {
  conexionGoogle?: ResultadoConexionGoogle;
  /** El callback tiene que mandar de vuelta a Google a consentir. */
  reconsentirGoogle?: boolean;
};

@Injectable()
export class GoogleAuthGuard extends AuthGuard('google') {
  constructor(private readonly config: ConfigService<Env, true>) {
    super();
  }

  /**
   * `prompt: consent` es lo que garantiza un refresh token nuevo, pero cada
   * vez que se muestra Google le manda al titular una alerta de seguridad.
   * Por eso sólo se fuerza al conectar Google a una cuenta existente o cuando
   * el callback detectó que el token guardado falta o ya no sirve
   * (`?consentir=1`). El login común sólo deja elegir la cuenta y reusa el
   * token guardado. `accessType: offline` va siempre: sin eso Google nunca
   * devuelve refresh token, ni siquiera en el primer consentimiento.
   */
  getAuthenticateOptions(context: ExecutionContext): AuthGuardAuthenticateOptions {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const cookies = req.cookies as Record<string, string> | undefined;
    const reconsentir = req.query?.consentir === '1';

    if (reconsentir) {
      http.getResponse<Response>().cookie(COOKIE_CONSENTIR, '1', {
        ...opcionesDeCookie(this.config),
        maxAge: SEGUNDOS_CONSENTIR * 1000,
      });
    }

    const opciones: AuthenticateOptionsGoogle = {
      accessType: 'offline',
      prompt: reconsentir || cookies?.[COOKIE_CONECTAR] ? 'consent' : 'select_account',
    };
    return opciones as AuthGuardAuthenticateOptions;
  }

  /** Deja a mano del controller el resultado de conectar Google a una cuenta. */
  handleRequest<TUser>(
    err: unknown,
    user: TUser,
    info: InfoGoogle | undefined,
    context: ExecutionContext,
  ): TUser {
    const req = context.switchToHttp().getRequest<RequestConConexion>();
    if (!err && info?.reconsentir) {
      req.reconsentirGoogle = true;
      return null as TUser;
    }
    req.conexionGoogle = info?.conexion;
    return super.handleRequest(err, user, info, context);
  }
}
