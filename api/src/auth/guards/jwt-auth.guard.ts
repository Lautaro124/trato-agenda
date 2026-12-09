import { type ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import {
  ACCESO_MIEMBROS,
  miembroPuede,
  type AccesoMiembros,
  type MiembroDeSesion,
} from '../../equipo/permisos.js';

/**
 * Exige una sesión válida. Si es de un miembro del equipo, además exige que el
 * endpoint esté abierto a miembros (`@Seccion`) y que su rol lo permita: sin
 * marca, el endpoint es sólo del dueño.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  override async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!(await (super.canActivate(context) as Promise<boolean>))) return false;
    const req = context.switchToHttp().getRequest<Request & { miembro?: MiembroDeSesion | null }>();
    if (!req.miembro) return true;
    const acceso = this.reflector.getAllAndOverride<AccesoMiembros | undefined>(ACCESO_MIEMBROS, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!miembroPuede(acceso, req.miembro.permisos, req.method)) {
      throw new ForbiddenException('Tu rol no tiene acceso a esto. Pedíselo al dueño de la cuenta.');
    }
    return true;
  }
}
