import type { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { describe, expect, it } from 'vitest';
import { AuthService } from '../auth/auth.service.js';
import type { JwtPayload } from '../auth/auth.types.js';
import type { Env } from '../config/env.js';
import type { PrismaService } from '../prisma/prisma.service.js';

const DUENO = { id: 'dueno-1', sesionVersion: 0, name: 'Dueño' };

function crear(permisosGuardados?: unknown) {
  const miembro = {
    id: 'miembro-1',
    userId: DUENO.id,
    nombre: 'Ana',
    email: 'ana@example.com',
    rol: 'ventas',
    passwordHash: 'hash',
    sesionVersion: 1,
    user: DUENO,
  };
  const prisma = {
    user: { findUnique: ({ where }: { where: { id: string } }) => (where.id === DUENO.id ? { ...DUENO } : null) },
    miembroEquipo: {
      findUnique: ({ where }: { where: { id: string } }) => (where.id === miembro.id ? { ...miembro } : null),
      updateMany: ({ where }: { where: { id: string; userId: string; sesionVersion: number } }) => {
        if (where.id !== miembro.id || where.userId !== miembro.userId || where.sesionVersion !== miembro.sesionVersion) {
          return { count: 0 };
        }
        miembro.sesionVersion += 1;
        return { count: 1 };
      },
    },
    permisosRolEquipo: {
      findUnique: () => (permisosGuardados === undefined ? null : { permisos: permisosGuardados }),
    },
  } as unknown as PrismaService;
  const config = { get: () => undefined } as unknown as ConfigService<Env, true>;
  const jwt = new JwtService({ secret: 'secreto-de-prueba', signOptions: { expiresIn: '7d' } });
  const auth = new AuthService(prisma, jwt, config);
  const sesion = async (payload: JwtPayload) => auth.sesionDe(payload);
  return { auth, jwt, miembro, sesion };
}

describe('sesión de un miembro del equipo', () => {
  it('actúa sobre la cuenta del dueño con los permisos de su rol', async () => {
    const { sesion } = crear();
    const resultado = await sesion({ sub: DUENO.id, mid: 'miembro-1', sv: 1 });
    expect(resultado?.user.id).toBe(DUENO.id);
    expect(resultado?.miembro).toMatchObject({ id: 'miembro-1', rol: 'ventas', permisos: { ventas: 'editar' } });
  });

  it('los permisos que guardó el dueño pisan a los del rol', async () => {
    const { sesion } = crear({ chats: 'ver' });
    const resultado = await sesion({ sub: DUENO.id, mid: 'miembro-1', sv: 1 });
    expect(resultado?.miembro?.permisos).toEqual({ chats: 'ver' });
  });

  it('se rechaza con otra cuenta, otra versión, sin versión o sin contraseña', async () => {
    const { sesion, miembro } = crear();
    await expect(sesion({ sub: 'otra-cuenta', mid: 'miembro-1', sv: 1 })).resolves.toBeNull();
    await expect(sesion({ sub: DUENO.id, mid: 'miembro-1', sv: 0 })).resolves.toBeNull();
    await expect(sesion({ sub: DUENO.id, mid: 'miembro-1' })).resolves.toBeNull();
    await expect(sesion({ sub: DUENO.id, mid: 'otro', sv: 1 })).resolves.toBeNull();
    await expect(sesion({ sub: DUENO.id, mid: 'miembro-1', sv: 1, tipo: 'conectar' })).resolves.toBeNull();
    miembro.passwordHash = null as never;
    await expect(sesion({ sub: DUENO.id, mid: 'miembro-1', sv: 1 })).resolves.toBeNull();
  });

  it('nunca vale como sesión del dueño (lo que usa conectar Google)', async () => {
    const { auth } = crear();
    await expect(auth.usuarioDeSesion({ sub: DUENO.id, mid: 'miembro-1', sv: 0 })).resolves.toBeNull();
  });

  it('el logout de un miembro cierra sus sesiones, no las del dueño', async () => {
    const { auth, miembro, sesion } = crear();
    const token = await auth.emitirSesionDeMiembro(miembro);
    await auth.cerrarSesiones(token);
    expect(miembro.sesionVersion).toBe(2);
    expect(DUENO.sesionVersion).toBe(0);
    await expect(sesion({ sub: DUENO.id, mid: 'miembro-1', sv: 1 })).resolves.toBeNull();
  });
});
