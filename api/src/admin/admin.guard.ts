import { type CanActivate, type ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type { Env } from '../config/env.js';
import type { User } from '../generated/prisma/client.js';

/**
 * Si la cuenta puede entrar al panel de administrador: su email de Google está
 * en ADMIN_EMAILS. Exige `googleId` porque sólo ese email lo verificó Google:
 * una cuenta de WhatsApp no tiene `email`, y el de recuperación nunca cuenta.
 */
export function esAdmin(user: Pick<User, 'email' | 'googleId'>, adminEmails: readonly string[]): boolean {
  if (!user.email || !user.googleId || adminEmails.length === 0) return false;
  return adminEmails.includes(user.email.toLowerCase());
}

/**
 * Va siempre después de JwtAuthGuard. Responde 404 y no 403: quien no es
 * admin no tiene por qué saber que el panel existe.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly config: ConfigService<Env, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest<Request & { user?: User }>().user;
    if (!user || !esAdmin(user, this.config.get('ADMIN_EMAILS', { infer: true }))) {
      throw new NotFoundException();
    }
    return true;
  }
}
