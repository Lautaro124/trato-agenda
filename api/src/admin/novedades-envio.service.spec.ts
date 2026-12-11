import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../config/env.js';
import type { EmailService } from '../email/email.service.js';
import type { NovedadesService } from '../novedades/novedades.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { NovedadesEnvioService } from './novedades-envio.service.js';

const API = 'https://api.tratoagenda.com';

function urlsDeBajaFalsas({ tipo, id }: { tipo: string; id: string }) {
  const t = `${tipo === 'miembro' ? 'm_' : ''}${id}`;
  return { pagina: `https://tratoagenda.com/novedades/baja?t=${t}`, unClic: `${API}/novedades/baja?t=${t}` };
}
const CONTENIDO = {
  asunto: 'Novedades',
  preheader: 'Resumen',
  titulo: 'Título',
  intro: 'Intro',
  novedades: [{ titulo: 'Una', descripcion: 'Texto' }],
};

type Usuario = { id: string; name: string | null; email: string | null; googleId: string | null; novedadesBajaAt: Date | null };
type Miembro = { id: string; nombre: string; email: string; passwordHash: string | null; novedadesBajaAt: Date | null };
type Envio = { id: string; userId?: string; miembroId?: string; estado: string; enviadoAt: Date | null; createdAt: number };

/** Prisma en memoria con lo justo que usa el servicio. */
function escenario(usuarios: Usuario[], { maxPorDia = 1500, enviadosAntes = 0, miembros = [] as Miembro[] } = {}) {
  const edicion = {
    id: 'ed1',
    estado: 'enviando',
    total: usuarios.length + miembros.length,
    enviados: 0,
    fallidos: 0,
    envioTerminadoAt: null as Date | null,
  };
  const envios: Envio[] = [
    ...usuarios.map((u, i) => ({ id: `e${i}`, userId: u.id, estado: 'pendiente', enviadoAt: null, createdAt: i })),
    ...miembros.map((m, i) => ({ id: `m${i}`, miembroId: m.id, estado: 'pendiente', enviadoAt: null, createdAt: usuarios.length + i })),
  ];
  for (let i = 0; i < enviadosAntes; i++) {
    envios.push({ id: `viejo${i}`, userId: `viejo${i}`, estado: 'enviado', enviadoAt: new Date(), createdAt: -1 });
  }
  const aplicar = (data: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(data)) {
      const actual = (edicion as Record<string, unknown>)[k] as number;
      if (v && typeof v === 'object' && 'increment' in v) (edicion as Record<string, unknown>)[k] = actual + (v.increment as number);
      else if (v && typeof v === 'object' && 'decrement' in v) (edicion as Record<string, unknown>)[k] = actual - (v.decrement as number);
      else (edicion as Record<string, unknown>)[k] = v;
    }
  };
  const prisma = {
    edicionNovedades: {
      findFirst: vi.fn(async () => (edicion.estado === 'enviando' ? { id: edicion.id, contenido: CONTENIDO } : null)),
      count: vi.fn(async ({ where }: { where: { estado: string } }) => (edicion.estado === where.estado ? 1 : 0)),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => aplicar(data)),
      updateMany: vi.fn(async ({ where, data }: { where: { estado: string }; data: Record<string, unknown> }) => {
        if (edicion.estado !== where.estado) return { count: 0 };
        aplicar(data);
        return { count: 1 };
      }),
    },
    envioNovedad: {
      count: vi.fn(async ({ where }: { where: { estado: string; edicionId?: string } }) =>
        envios.filter((e) => e.estado === where.estado && (where.edicionId ? !e.id.startsWith('viejo') : true)).length,
      ),
      findMany: vi.fn(async ({ take }: { take: number }) =>
        envios
          .filter((e) => e.estado === 'pendiente')
          .slice(0, take)
          .map((e) => ({
            id: e.id,
            user: usuarios.find((u) => u.id === e.userId) ?? null,
            miembro: miembros.find((m) => m.id === e.miembroId) ?? null,
          })),
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<Envio> }) =>
        Object.assign(envios.find((e) => e.id === where.id) as Envio, data),
      ),
    },
    $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  } as unknown as PrismaService;

  const enviar = vi.fn().mockResolvedValue(true);
  const config = { get: (k: keyof Env) => ({ API_PUBLIC_URL: API, NOVEDADES_MAX_POR_DIA: maxPorDia })[k as 'API_PUBLIC_URL'] };
  const novedades = { origenesHttp: () => [], urlLogo: () => 'https://tratoagenda.com/email/logo-trato.png', urlsDeBaja: urlsDeBajaFalsas };
  const service = new NovedadesEnvioService(
    prisma,
    config as unknown as ConfigService<Env, true>,
    { enviar } as unknown as EmailService,
    novedades as unknown as NovedadesService,
  );
  return { service, edicion, envios, enviar, barrer: () => service.barrer(() => new Date(), 0) };
}

const miembro = (id: string, extra: Partial<Miembro> = {}): Miembro => ({
  id,
  nombre: 'Beto Gómez',
  email: `${id}@equipo.com`,
  passwordHash: 'scrypt$hash',
  novedadesBajaAt: null,
  ...extra,
});

const usuario = (id: string, extra: Partial<Usuario> = {}): Usuario => ({
  id,
  name: 'Ana López',
  email: `${id}@ejemplo.com`,
  googleId: `g-${id}`,
  novedadesBajaAt: null,
  ...extra,
});

describe('NovedadesEnvioService', () => {
  it('manda a cada cuenta con su link de baja y el encabezado de un clic, y termina la edición', async () => {
    const { edicion, envios, enviar, barrer } = escenario([usuario('a'), usuario('b')]);

    await barrer();

    expect(enviar).toHaveBeenCalledTimes(2);
    const mail = enviar.mock.calls[0]?.[0] as { para: string; html: string; encabezados: Record<string, string> };
    expect(mail.para).toBe('a@ejemplo.com');
    expect(mail.html).toContain('Hola, Ana:');
    expect(mail.html).toContain('https://tratoagenda.com/novedades/baja?t=a');
    expect(mail.encabezados).toEqual({
      'List-Unsubscribe': `<${API}/novedades/baja?t=a>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
    expect(envios.map((e) => e.estado)).toEqual(['enviado', 'enviado']);
    expect(edicion).toMatchObject({ estado: 'enviada', enviados: 2, fallidos: 0 });
  });

  it('se saltea a quien se dio de baja o perdió el email, sin contarlo en el total', async () => {
    const { edicion, envios, enviar, barrer } = escenario([
      usuario('a', { novedadesBajaAt: new Date() }),
      usuario('b', { email: null }),
      usuario('c'),
    ]);

    await barrer();

    expect(enviar).toHaveBeenCalledTimes(1);
    expect(envios.map((e) => e.estado)).toEqual(['omitido', 'omitido', 'enviado']);
    expect(edicion).toMatchObject({ estado: 'enviada', total: 1, enviados: 1 });
  });

  it('manda también a los miembros de equipo, con su nombre y su propio link de baja', async () => {
    const { edicion, envios, enviar, barrer } = escenario([usuario('a')], { miembros: [miembro('x')] });

    await barrer();

    expect(enviar).toHaveBeenCalledTimes(2);
    const mail = enviar.mock.calls[1]?.[0] as { para: string; html: string; encabezados: Record<string, string> };
    expect(mail.para).toBe('x@equipo.com');
    expect(mail.html).toContain('Hola, Beto:');
    expect(mail.html).toContain('https://tratoagenda.com/novedades/baja?t=m_x');
    expect(mail.encabezados['List-Unsubscribe']).toBe(`<${API}/novedades/baja?t=m_x>`);
    expect(envios.map((e) => e.estado)).toEqual(['enviado', 'enviado']);
    expect(edicion).toMatchObject({ estado: 'enviada', enviados: 2 });
  });

  it('se saltea al miembro que se dio de baja o ya no tiene acceso', async () => {
    const { edicion, envios, enviar, barrer } = escenario([], {
      miembros: [miembro('x', { novedadesBajaAt: new Date() }), miembro('y', { passwordHash: null }), miembro('z')],
    });

    await barrer();

    expect(enviar).toHaveBeenCalledTimes(1);
    expect(envios.map((e) => e.estado)).toEqual(['omitido', 'omitido', 'enviado']);
    expect(edicion).toMatchObject({ estado: 'enviada', total: 1, enviados: 1 });
  });

  it('un fallo del SMTP queda como fallido y no frena al resto', async () => {
    const { edicion, enviar, barrer } = escenario([usuario('a'), usuario('b')]);
    enviar.mockResolvedValueOnce(false);

    await barrer();

    expect(edicion).toMatchObject({ estado: 'enviada', enviados: 1, fallidos: 1 });
  });

  it('respeta el tope diario y retoma en la vuelta siguiente', async () => {
    const { edicion, enviar, barrer } = escenario([usuario('a'), usuario('b'), usuario('c')], { maxPorDia: 3, enviadosAntes: 2 });

    await barrer();
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(edicion.estado).toBe('enviando');

    await barrer();
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it('una cancelación corta antes del próximo mail y nadie recibe dos veces', async () => {
    const { edicion, enviar, barrer } = escenario([usuario('a'), usuario('b')]);
    enviar.mockImplementationOnce(async () => {
      edicion.estado = 'cancelada';
      return true;
    });

    await barrer();
    await barrer();

    expect(enviar).toHaveBeenCalledTimes(1);
    expect(edicion.estado).toBe('cancelada');
  });
});
