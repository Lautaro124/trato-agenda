import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { MiembroDeSesion } from '../equipo/permisos.js';
import type { User } from '../generated/prisma/client.js';

/** Devuelve el usuario que Passport dejó en la request. */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): User => {
  const request = ctx.switchToHttp().getRequest<Request & { user: User }>();
  return request.user;
});

/** El miembro del equipo de la sesión, o null si es el dueño (ver `AuthService.sesionDe`). */
export const CurrentMiembro = createParamDecorator((_data: unknown, ctx: ExecutionContext): MiembroDeSesion | null => {
  const request = ctx.switchToHttp().getRequest<Request & { miembro?: MiembroDeSesion | null }>();
  return request.miembro ?? null;
});
