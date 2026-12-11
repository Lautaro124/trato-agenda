import { BadRequestException, ConflictException, UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import type { Env } from '../config/env.js';
import type { EmailService } from '../email/email.service.js';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { EquipoService } from './equipo.service.js';

type Miembro = {
  id: string;
  userId: string;
  nombre: string;
  email: string;
  rol: string;
  passwordHash: string | null;
  sesionVersion: number;
  ultimoAccesoAt: Date | null;
  createdAt: Date;
};
type Invitacion = { id: string; miembroId: string; tokenHash: string; expiraAt: Date; usadaAt: Date | null };

/** Prisma en memoria con lo justo que usa EquipoService. */
function crear() {
  const miembros: Miembro[] = [];
  const invitaciones: Invitacion[] = [];
  const enviados: Array<{ para: string; texto: string }> = [];
  let n = 0;
  const coincide = <T extends object>(fila: T, where: Partial<Record<keyof T, unknown>>) =>
    Object.entries(where).every(([k, v]) => (fila as Record<string, unknown>)[k] === v);

  const prisma = {
    miembroEquipo: {
      count: ({ where }: { where: Partial<Miembro> }) => miembros.filter((m) => coincide(m, where)).length,
      create: ({ data }: { data: Pick<Miembro, 'userId' | 'nombre' | 'email' | 'rol'> }) => {
        if (miembros.some((m) => m.email === data.email)) {
          throw new Prisma.PrismaClientKnownRequestError('único', { code: 'P2002', clientVersion: 'test' });
        }
        const m: Miembro = { id: `m${++n}`, passwordHash: null, sesionVersion: 0, ultimoAccesoAt: null, createdAt: new Date(), ...data };
        miembros.push(m);
        return { ...m };
      },
      findUnique: ({ where }: { where: Partial<Miembro> }) => miembros.find((m) => coincide(m, where)) ?? null,
      findFirst: ({ where }: { where: Partial<Miembro> }) => miembros.find((m) => coincide(m, where)) ?? null,
      update: ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const m = miembros.find((x) => x.id === where.id)!;
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === 'object' && 'increment' in v) (m as Record<string, unknown>)[k] = (m[k as 'sesionVersion'] ?? 0) + (v as { increment: number }).increment;
          else (m as Record<string, unknown>)[k] = v;
        }
        return { ...m };
      },
    },
    invitacionEquipo: {
      deleteMany: ({ where }: { where: Partial<Invitacion> }) => {
        const quedan = invitaciones.filter((i) => !coincide(i, where));
        const count = invitaciones.length - quedan.length;
        invitaciones.splice(0, invitaciones.length, ...quedan);
        return { count };
      },
      create: ({ data }: { data: Omit<Invitacion, 'id' | 'usadaAt'> }) => {
        const i = { id: `i${++n}`, usadaAt: null, ...data };
        invitaciones.push(i);
        return i;
      },
      findUnique: ({ where }: { where: { tokenHash: string } }) => {
        const i = invitaciones.find((x) => x.tokenHash === where.tokenHash);
        if (!i) return null;
        const miembro = miembros.find((m) => m.id === i.miembroId)!;
        return { ...i, miembro: { ...miembro, user: { name: 'Lucía' } } };
      },
      updateMany: ({ where, data }: { where: Partial<Invitacion>; data: Partial<Invitacion> }) => {
        const filas = invitaciones.filter((i) => coincide(i, where));
        for (const i of filas) Object.assign(i, data);
        return { count: filas.length };
      },
    },
    $transaction: async (arg: unknown) => (typeof arg === 'function' ? (arg as (tx: unknown) => unknown)(prisma) : Promise.all(arg as unknown[])),
  };
  const emails = {
    disponible: () => true,
    enviar: async (e: { para: string; texto: string }) => {
      enviados.push(e);
      return true;
    },
  } as unknown as EmailService;
  const config = {
    get: (clave: string) => ({ FRONTEND_URL: 'https://app.test', NODE_ENV: 'test' })[clave],
  } as unknown as ConfigService<Env, true>;
  const servicio = new EquipoService(prisma as unknown as PrismaService, emails, config);
  return { servicio, miembros, invitaciones, enviados };
}

const DUENO = { id: 'dueno-1', name: 'Lucía' };
const tokenDe = (link: string) => link.split('#')[1]!;

describe('EquipoService', () => {
  it('invita con un link de un solo uso en el fragmento, y guarda sólo su hash', async () => {
    const { servicio, invitaciones, enviados } = crear();
    const r = await servicio.invitar(DUENO, { nombre: ' Ana ', email: 'Ana@Example.com', rol: 'ventas', enviarEmail: true });

    expect(r.miembro).toMatchObject({ nombre: 'Ana', email: 'ana@example.com', estado: 'pendiente' });
    expect(r.link).toMatch(/^https:\/\/app\.test\/invitacion#[\w-]{40,}$/);
    expect(invitaciones[0]!.tokenHash).not.toContain(tokenDe(r.link));
    expect(r.emailEnviado).toBe(true);
    expect(enviados[0]).toMatchObject({ para: 'ana@example.com' });
    expect(enviados[0]!.texto).toContain(r.link);
  });

  it('no repite un email entre equipos', async () => {
    const { servicio } = crear();
    await servicio.invitar(DUENO, { nombre: 'Ana', email: 'ana@example.com', rol: 'ventas', enviarEmail: false });
    await expect(
      servicio.invitar({ id: 'otro', name: null }, { nombre: 'Ana', email: 'ANA@example.com', rol: 'atencion', enviarEmail: false }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('el link deja elegir la contraseña una vez y después se entra con email', async () => {
    const { servicio, miembros } = crear();
    const { link } = await servicio.invitar(DUENO, { nombre: 'Ana', email: 'ana@example.com', rol: 'ventas', enviarEmail: false });

    await expect(servicio.verInvitacion(tokenDe(link), 'ip')).resolves.toEqual({ nombre: 'Ana', email: 'ana@example.com', cuenta: 'Lucía' });
    const miembro = await servicio.aceptarInvitacion(tokenDe(link), 'una-clave-larga', 'ip');
    expect(miembro.sesionVersion).toBe(1);
    expect(miembros[0]!.passwordHash).not.toBeNull();

    await expect(servicio.aceptarInvitacion(tokenDe(link), 'otra-clave-larga', 'ip')).rejects.toBeInstanceOf(BadRequestException);
    await expect(servicio.entrar('ANA@example.com', 'una-clave-larga', 'ip')).resolves.toMatchObject({ id: miembro.id });
    await expect(servicio.entrar('ana@example.com', 'mal', 'ip')).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(servicio.entrar('nadie@example.com', 'una-clave-larga', 'ip')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('sin contraseña elegida no se puede entrar', async () => {
    const { servicio } = crear();
    await servicio.invitar(DUENO, { nombre: 'Ana', email: 'ana@example.com', rol: 'ventas', enviarEmail: false });
    await expect(servicio.entrar('ana@example.com', '', 'ip')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('un link nuevo anula el anterior; uno vencido no sirve', async () => {
    const { servicio, invitaciones } = crear();
    const primero = await servicio.invitar(DUENO, { nombre: 'Ana', email: 'ana@example.com', rol: 'ventas', enviarEmail: false });
    const segundo = await servicio.regenerarLink(DUENO, primero.miembro.id, false);

    await expect(servicio.verInvitacion(tokenDe(primero.link), 'ip')).rejects.toBeInstanceOf(BadRequestException);
    invitaciones[0]!.expiraAt = new Date(Date.now() - 1000);
    await expect(servicio.verInvitacion(tokenDe(segundo.link), 'ip')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('el dueño sólo maneja a su propio equipo', async () => {
    const { servicio } = crear();
    const { miembro } = await servicio.invitar(DUENO, { nombre: 'Ana', email: 'ana@example.com', rol: 'ventas', enviarEmail: false });
    await expect(servicio.regenerarLink({ id: 'otro', name: null }, miembro.id, false)).rejects.toThrow('No encontramos');
    await expect(servicio.actualizar('otro', miembro.id, { rol: 'administracion' })).rejects.toThrow('No encontramos');
  });
});
