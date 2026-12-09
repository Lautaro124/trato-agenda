import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../config/env.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { firmarBaja } from './baja-token.js';
import { NovedadesService } from './novedades.service.js';

const SECRETO = 'secreto-de-prueba-de-32-caracteres!!';
const VALORES: Partial<Env> = {
  JWT_SECRET: SECRETO,
  FRONTEND_URL: 'https://tratoagenda.com',
  API_PUBLIC_URL: 'https://api.tratoagenda.com',
};

function crear(extra: Partial<Env> = {}) {
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const prisma = { user: { updateMany } } as unknown as PrismaService;
  const valores = { ...VALORES, ...extra };
  const config = { get: (clave: keyof Env) => valores[clave] } as unknown as ConfigService<Env, true>;
  return { service: new NovedadesService(prisma, config), updateMany };
}

describe('NovedadesService', () => {
  it('acepta http sólo de la API y la web propias, y nunca en producción', () => {
    const local = { API_PUBLIC_URL: 'http://localhost:4000', FRONTEND_URL: 'http://localhost:3000/' };
    expect(crear({ ...local, NODE_ENV: 'development' }).service.origenesHttp()).toEqual([
      'http://localhost:4000',
      'http://localhost:3000',
    ]);
    expect(crear({ ...local, NODE_ENV: 'production' }).service.origenesHttp()).toEqual([]);
  });

  it('toma el logo de la web de este entorno', () => {
    expect(crear({ FRONTEND_URL: 'https://develop.tratoagenda.com/' }).service.urlLogo()).toBe(
      'https://develop.tratoagenda.com/email/logo-trato.png',
    );
  });

  it('arma los links de baja de la web y de la API con el token firmado', () => {
    const { service } = crear();
    const token = encodeURIComponent(firmarBaja('cuenta1', SECRETO));

    expect(service.urlsDeBaja('cuenta1')).toEqual({
      pagina: `https://tratoagenda.com/novedades/baja?t=${token}`,
      unClic: `https://api.tratoagenda.com/novedades/baja?t=${token}`,
    });
  });

  it('la baja marca la fecha sólo si no estaba dada, y la vuelta la borra', async () => {
    const { service, updateMany } = crear();
    const token = firmarBaja('cuenta1', SECRETO);

    await service.darDeBaja(token, '1.1.1.1');
    expect(updateMany).toHaveBeenLastCalledWith({
      where: { id: 'cuenta1', novedadesBajaAt: null },
      data: { novedadesBajaAt: expect.any(Date) },
    });

    await service.volverASuscribir(token, '1.1.1.1');
    expect(updateMany).toHaveBeenLastCalledWith({ where: { id: 'cuenta1' }, data: { novedadesBajaAt: null } });
  });

  it('un token inválido da 400 y no toca la base', async () => {
    const { service, updateMany } = crear();

    await expect(service.darDeBaja('cuenta1.firmafalsa', '1.1.1.1')).rejects.toMatchObject({ status: 400 });
    await expect(service.volverASuscribir(undefined, '1.1.1.1')).rejects.toMatchObject({ status: 400 });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('limita los pedidos por IP', async () => {
    const { service } = crear();
    const token = firmarBaja('cuenta1', SECRETO);

    for (let i = 0; i < 30; i++) await service.darDeBaja(token, '2.2.2.2');
    await expect(service.darDeBaja(token, '2.2.2.2')).rejects.toMatchObject({ status: 429 });
    await expect(service.darDeBaja(token, '3.3.3.3')).resolves.toBeUndefined();
  });
});
