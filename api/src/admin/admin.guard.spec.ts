import type { ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import type { Env } from '../config/env.js';
import { AdminGuard, esAdmin } from './admin.guard.js';

const ADMINS = ['dueno@tratoagenda.com'];

describe('esAdmin', () => {
  it('sólo el email de Google listado, sin importar mayúsculas', () => {
    expect(esAdmin({ email: 'Dueno@TratoAgenda.com', googleId: 'g1' }, ADMINS)).toBe(true);
    expect(esAdmin({ email: 'otro@tratoagenda.com', googleId: 'g2' }, ADMINS)).toBe(false);
  });

  it('una cuenta sin Google o una lista vacía nunca es admin', () => {
    expect(esAdmin({ email: 'dueno@tratoagenda.com', googleId: null }, ADMINS)).toBe(false);
    expect(esAdmin({ email: null, googleId: 'g1' }, ADMINS)).toBe(false);
    expect(esAdmin({ email: 'dueno@tratoagenda.com', googleId: 'g1' }, [])).toBe(false);
  });
});

describe('AdminGuard', () => {
  const guard = new AdminGuard({ get: () => ADMINS } as unknown as ConfigService<Env, true>);
  const contexto = (user: unknown) =>
    ({ switchToHttp: () => ({ getRequest: () => ({ user }) }) }) as unknown as ExecutionContext;

  it('deja pasar al admin y responde 404 a cualquier otro', () => {
    expect(guard.canActivate(contexto({ email: 'dueno@tratoagenda.com', googleId: 'g1' }))).toBe(true);
    expect(() => guard.canActivate(contexto({ email: 'otro@x.com', googleId: 'g2' }))).toThrow(
      expect.objectContaining({ status: 404 }),
    );
    expect(() => guard.canActivate(contexto(undefined))).toThrow(expect.objectContaining({ status: 404 }));
  });
});
