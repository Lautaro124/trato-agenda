import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../config/env.js';
import type { EmailService } from '../email/email.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { avisoStock, type Aviso } from './avisos.js';
import { NotificacionesService } from './notificaciones.service.js';

const AVISO: Aviso = {
  tipo: 'venta_pagada',
  titulo: 'Venta pagada: $ 16.000',
  cuerpo: 'Juan (+5491122334455) pagó 2 × Mate.',
  enlace: '/ventas?venta=v-1',
  cuerpoEmail: 'Un cliente pagó 2 × Mate.',
};

const DUENO = {
  googleId: 'g-1' as string | null,
  email: 'dueno@example.com' as string | null,
  emailRecuperacion: null as string | null,
  emailVentas: true,
  emailClientes: true,
  emailNegocio: false,
};

function crear(datos: Partial<typeof DUENO> = {}) {
  const user = { ...DUENO, ...datos };
  const findUniqueOrThrow = vi.fn().mockResolvedValue(user);
  const update = vi.fn().mockResolvedValue(user);
  const enviar = vi.fn().mockResolvedValue(true);
  const sinRepetidos = vi.fn().mockResolvedValue({ id: 'n-0' });
  const prisma = {
    notificacion: { create: vi.fn().mockResolvedValue({ id: 'n-1' }), findFirst: sinRepetidos },
    user: { findUniqueOrThrow, update },
  } as unknown as PrismaService;
  const servicio = new NotificacionesService(
    prisma,
    { enviar, disponible: () => true } as unknown as EmailService,
    { get: () => 'https://trato.test' } as unknown as ConfigService<Env, true>,
  );
  return { servicio, enviar, findUniqueOrThrow, update, sinRepetidos };
}

/** El email sale sin que `avisar` lo espere. */
const alTerminar = () => new Promise((resolve) => setImmediate(resolve));

describe('NotificacionesService: avisos por email', () => {
  it('manda la versión sin datos del cliente, con el link al pedido', async () => {
    const { servicio, enviar } = crear({ emailRecuperacion: 'otro@example.com' });
    await servicio.avisar('u-1', AVISO);
    await alTerminar();
    expect(enviar).toHaveBeenCalledExactlyOnceWith({
      para: 'dueno@example.com',
      asunto: 'Venta pagada: $ 16.000',
      texto: 'Un cliente pagó 2 × Mate.\n\nVelo en Trato: https://trato.test/ventas?venta=v-1\n\nElegí qué avisos recibir por email: https://trato.test/cuenta#notificaciones',
    });
  });

  it('una cuenta de WhatsApp lo recibe en su email de recuperación, no en el que escribió para pagar', async () => {
    const { servicio, enviar } = crear({ googleId: null, email: 'pagos@example.com', emailRecuperacion: 'recupero@example.com' });
    await servicio.avisar('u-1', AVISO);
    await alTerminar();
    expect(enviar).toHaveBeenCalledWith(expect.objectContaining({ para: 'recupero@example.com' }));
  });

  it('no manda nada sin un email verificado, si el aviso no va por email o si ya había uno igual sin leer', async () => {
    const sinEmail = crear({ googleId: null, email: 'pagos@example.com' });
    await sinEmail.servicio.avisar('u-1', AVISO);
    const { servicio, enviar } = crear();
    await servicio.avisar('u-1', { ...AVISO, cuerpoEmail: undefined });
    await servicio.avisar('u-1', { ...AVISO, clave: 'repetida' });
    await alTerminar();
    expect(sinEmail.enviar).not.toHaveBeenCalled();
    expect(enviar).not.toHaveBeenCalled();
  });

  it('ni un SMTP colgado ni una base caída frenan el aviso del panel', async () => {
    const colgado = crear();
    colgado.enviar.mockReturnValue(new Promise(() => {}));
    await expect(colgado.servicio.avisar('u-1', AVISO)).resolves.toEqual({ id: 'n-1' });
    const caida = crear();
    caida.findUniqueOrThrow.mockRejectedValue(new Error('caída'));
    await expect(caida.servicio.avisar('u-1', AVISO)).resolves.toEqual({ id: 'n-1' });
    await alTerminar();
    expect(caida.enviar).not.toHaveBeenCalled();
  });

  it('respeta lo que el dueño prendió, y lo que no tiene grupo no sale nunca', async () => {
    const { servicio, enviar, sinRepetidos } = crear({ emailVentas: false });
    sinRepetidos.mockResolvedValue(null);
    await servicio.avisar('u-1', AVISO);
    await servicio.avisar('u-1', avisoStock({ productoId: 'p-1', nombreProducto: 'Mate', stock: 0 }));
    await servicio.avisar('u-1', { ...AVISO, tipo: 'recomendacion_activada' });
    await alTerminar();
    expect(enviar).not.toHaveBeenCalled();

    const conStock = crear({ emailNegocio: true });
    conStock.sinRepetidos.mockResolvedValue(null);
    await conStock.servicio.avisar('u-1', avisoStock({ productoId: 'p-1', nombreProducto: 'Mate', stock: 0 }));
    await alTerminar();
    expect(conStock.enviar).toHaveBeenCalledWith(expect.objectContaining({ asunto: 'Sin stock: Mate' }));
  });

  it('las preferencias dicen adónde llegan y se cambian de a una', async () => {
    const { servicio, update } = crear();
    await expect(servicio.preferenciasDeEmail('u-1')).resolves.toEqual({
      disponible: true,
      destino: 'dueno@example.com',
      ventas: true,
      clientes: true,
      negocio: false,
    });
    await servicio.actualizarPreferenciasDeEmail('u-1', { negocio: true });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'u-1' }, data: { emailNegocio: true } }));
  });
});
