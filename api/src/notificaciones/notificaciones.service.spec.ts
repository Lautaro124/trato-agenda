import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../config/env.js';
import type { EmailService } from '../email/email.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { Aviso } from './avisos.js';
import { NotificacionesService } from './notificaciones.service.js';

const AVISO: Aviso = {
  tipo: 'venta_pagada',
  titulo: 'Venta pagada: $ 16.000',
  cuerpo: 'Juan (+5491122334455) pagó 2 × Mate.',
  enlace: '/ventas?venta=v-1',
  cuerpoEmail: 'Un cliente pagó 2 × Mate.',
};

function crear(user: { email: string | null; emailRecuperacion: string | null } | null) {
  const findUnique = vi.fn().mockResolvedValue(user);
  const enviar = vi.fn().mockResolvedValue(true);
  const prisma = {
    notificacion: { create: vi.fn().mockResolvedValue({ id: 'n-1' }), findFirst: vi.fn().mockResolvedValue({ id: 'n-0' }) },
    user: { findUnique },
  } as unknown as PrismaService;
  const servicio = new NotificacionesService(
    prisma,
    { enviar } as unknown as EmailService,
    { get: () => 'https://trato.test' } as unknown as ConfigService<Env, true>,
  );
  return { servicio, enviar, findUnique };
}

/** El email sale sin que `avisar` lo espere. */
const alTerminar = () => new Promise((resolve) => setImmediate(resolve));

describe('NotificacionesService: avisos por email', () => {
  it('manda la versión sin datos del cliente, con el link al pedido', async () => {
    const { servicio, enviar } = crear({ email: 'dueno@example.com', emailRecuperacion: 'otro@example.com' });
    await servicio.avisar('u-1', AVISO);
    await alTerminar();
    expect(enviar).toHaveBeenCalledExactlyOnceWith({
      para: 'dueno@example.com',
      asunto: 'Venta pagada: $ 16.000',
      texto: 'Un cliente pagó 2 × Mate.\n\nVelo en Trato: https://trato.test/ventas?venta=v-1',
    });
  });

  it('una cuenta de WhatsApp lo recibe en su email de recuperación', async () => {
    const { servicio, enviar } = crear({ email: null, emailRecuperacion: 'recupero@example.com' });
    await servicio.avisar('u-1', AVISO);
    await alTerminar();
    expect(enviar).toHaveBeenCalledWith(expect.objectContaining({ para: 'recupero@example.com' }));
  });

  it('no manda nada sin email, si el aviso no va por email o si ya había uno igual sin leer', async () => {
    const sinEmail = crear({ email: null, emailRecuperacion: null });
    await sinEmail.servicio.avisar('u-1', AVISO);
    const { servicio, enviar } = crear({ email: 'dueno@example.com', emailRecuperacion: null });
    await servicio.avisar('u-1', { ...AVISO, cuerpoEmail: undefined });
    await servicio.avisar('u-1', { ...AVISO, clave: 'repetida' });
    await alTerminar();
    expect(sinEmail.enviar).not.toHaveBeenCalled();
    expect(enviar).not.toHaveBeenCalled();
  });

  it('ni un SMTP colgado ni una base caída frenan el aviso del panel', async () => {
    const colgado = crear({ email: 'dueno@example.com', emailRecuperacion: null });
    colgado.enviar.mockReturnValue(new Promise(() => {}));
    await expect(colgado.servicio.avisar('u-1', AVISO)).resolves.toEqual({ id: 'n-1' });
    const caida = crear(null);
    caida.findUnique.mockRejectedValue(new Error('caída'));
    await expect(caida.servicio.avisar('u-1', AVISO)).resolves.toEqual({ id: 'n-1' });
    await alTerminar();
    expect(caida.enviar).not.toHaveBeenCalled();
  });
});
