import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../config/env.js';
import type { EmailService } from '../email/email.service.js';
import type { NovedadesService } from '../novedades/novedades.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AdminNovedadesService, DESTINATARIOS, MIEMBROS_DESTINATARIOS } from './admin-novedades.service.js';

const API = 'https://api.tratoagenda.com';
const COMPLETA = {
  asunto: 'Novedades',
  preheader: 'Resumen',
  titulo: 'Título',
  intro: 'Intro',
  novedades: [{ titulo: 'Una', descripcion: 'Texto' }],
};
const ADMIN = { id: 'admin1', name: 'Lautaro', email: 'admin@tratoagenda.com' };

function fila(contenido: object, estado = 'borrador') {
  const fecha = new Date('2026-12-07T12:00:00Z');
  return { id: 'ed1', estado, contenido, total: 0, enviados: 0, fallidos: 0, envioIniciadoAt: null, envioTerminadoAt: null, createdAt: fecha, updatedAt: fecha };
}

type Persona = { id: string; email: string | null };

function crear({
  contenido = COMPLETA as object,
  estado = 'borrador',
  disponible = true,
  usuarios = [
    { id: 'u1', email: 'ana@gmail.com' },
    { id: 'u2', email: 'luis@gmail.com' },
  ] as Persona[],
  miembros = [] as Persona[],
} = {}) {
  const tx = {
    edicionNovedades: {
      updateMany: vi.fn().mockResolvedValue({ count: estado === 'borrador' ? 1 : 0 }),
      update: vi.fn().mockResolvedValue({}),
    },
    user: { findMany: vi.fn().mockResolvedValue(usuarios) },
    miembroEquipo: { findMany: vi.fn().mockResolvedValue(miembros) },
    envioNovedad: { createMany: vi.fn().mockResolvedValue({ count: usuarios.length }) },
  };
  const prisma = {
    user: tx.user,
    miembroEquipo: tx.miembroEquipo,
    edicionNovedades: { findUnique: vi.fn().mockResolvedValue(fila(contenido, estado)) },
    $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  } as unknown as PrismaService;
  const enviar = vi.fn().mockResolvedValue(true);
  const emails = { enviar, disponible: () => disponible } as unknown as EmailService;
  const novedades = { origenesHttp: () => [], urlLogo: () => 'https://tratoagenda.com/email/logo-trato.png', urlsDeBaja: ({ id }: { id: string }) => ({ pagina: `https://tratoagenda.com/novedades/baja?t=${id}`, unClic: `${API}/novedades/baja?t=${id}` }) };
  const config = { get: () => API } as unknown as ConfigService<Env, true>;
  return { service: new AdminNovedadesService(prisma, config, emails, novedades as unknown as NovedadesService), tx, enviar };
}

describe('AdminNovedadesService', () => {
  it('la vista previa de un borrador vacío muestra textos de muestra en vez de fallar', () => {
    const { service } = crear();
    const { html } = service.vistaPrevia({}, ADMIN);
    expect(html).toContain('Tu primera novedad');
    expect(html).toContain('Hola, Lautaro:');
  });

  it('la prueba va sólo al admin, marcada, con su link de baja y el encabezado de un clic', async () => {
    const { service, enviar } = crear();
    await service.prueba('ed1', ADMIN);

    expect(enviar).toHaveBeenCalledTimes(1);
    expect(enviar.mock.calls[0]?.[0]).toMatchObject({
      para: 'admin@tratoagenda.com',
      asunto: '[Prueba] Novedades',
      encabezados: { 'List-Unsubscribe': `<${API}/novedades/baja?t=admin1>` },
    });
  });

  it('no manda una edición incompleta ni sin SMTP', async () => {
    await expect(crear({ contenido: { ...COMPLETA, asunto: '' } }).service.prueba('ed1', ADMIN)).rejects.toMatchObject({
      status: 422,
    });
    await expect(crear({ disponible: false }).service.enviar('ed1')).rejects.toMatchObject({ status: 503 });
  });

  it('enviar encola a los destinatarios una sola vez y fija el total', async () => {
    const { service, tx } = crear();
    await service.enviar('ed1');

    expect(tx.edicionNovedades.updateMany).toHaveBeenCalledWith({
      where: { id: 'ed1', estado: 'borrador' },
      data: { estado: 'enviando', envioIniciadoAt: expect.any(Date) },
    });
    expect(tx.user.findMany).toHaveBeenCalledWith({ where: DESTINATARIOS, select: { id: true, email: true } });
    expect(tx.envioNovedad.createMany).toHaveBeenCalledWith({
      data: [
        { edicionId: 'ed1', userId: 'u1' },
        { edicionId: 'ed1', userId: 'u2' },
      ],
      skipDuplicates: true,
    });
    expect(tx.edicionNovedades.update).toHaveBeenCalledWith({ where: { id: 'ed1' }, data: { total: 2 } });
  });

  it('encola también a los miembros de equipo, sin repetir a quien ya la recibe como cuenta', async () => {
    const { service, tx } = crear({
      usuarios: [{ id: 'u1', email: 'Ana@gmail.com' }],
      miembros: [
        { id: 'm1', email: 'ana@gmail.com' },
        { id: 'm2', email: 'beto@equipo.com' },
      ],
    });
    await service.enviar('ed1');

    expect(tx.miembroEquipo.findMany).toHaveBeenCalledWith({ where: MIEMBROS_DESTINATARIOS, select: { id: true, email: true } });
    expect(tx.envioNovedad.createMany).toHaveBeenCalledWith({
      data: [
        { edicionId: 'ed1', userId: 'u1' },
        { edicionId: 'ed1', miembroId: 'm2' },
      ],
      skipDuplicates: true,
    });
    expect(tx.edicionNovedades.update).toHaveBeenCalledWith({ where: { id: 'ed1' }, data: { total: 2 } });
    await expect(service.destinatarios()).resolves.toEqual({ total: 2 });
  });

  it('una edición que ya salió no se vuelve a encolar', async () => {
    const { service, tx } = crear({ estado: 'enviada' });
    await expect(service.enviar('ed1')).rejects.toMatchObject({ status: 409 });
    expect(tx.envioNovedad.createMany).not.toHaveBeenCalled();
  });

  it('los destinatarios son cuentas de Google y miembros con acceso, que no se dieron de baja', () => {
    expect(DESTINATARIOS).toEqual({ email: { not: null }, googleId: { not: null }, novedadesBajaAt: null });
    expect(MIEMBROS_DESTINATARIOS).toEqual({ passwordHash: { not: null }, novedadesBajaAt: null });
  });
});
