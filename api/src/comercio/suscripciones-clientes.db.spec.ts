/** Suscripciones de los clientes contra Postgres real y un Mercado Pago de mentira que guarda estado. */
import type { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../config/env.js';
import type { User } from '../generated/prisma/client.js';
import type { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { RegistroPerformanceService } from '../performance/registro.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { MercadoPagoError, type MercadoPagoClient } from '../subscription/mercadopago.client.js';
import { NotificacionesSuscripcionesService } from '../subscription/notificaciones-suscripciones.service.js';
import { crearPrismaDePrueba, crearUsuarioDePrueba, hayBaseDePrueba } from '../../test/base-de-prueba.js';
import type { CuentaMercadoPagoService } from './cuenta-mercadopago.service.js';
import { SuscripcionesClientesService } from './suscripciones-clientes.service.js';

const DIA = 24 * 60 * 60 * 1000;

describe.skipIf(!hayBaseDePrueba)('suscripciones de los clientes (Postgres real)', () => {
  let prisma: PrismaService;
  let dueno: User;
  let otro: User;
  let conversationId: string;
  let plan: string;
  let servicio: SuscripcionesClientesService;
  let cuentaMp: string;
  /** Lo que "tiene" Mercado Pago: estado por suscripción y sus cobros. */
  let enMp: Map<string, { status: string; cobros: Array<{ pago: number; status: string; monto: number; collector: string }> }>;
  let numero = 0;
  const webhook = new NotificacionesSuscripcionesService();
  const notificaciones = { avisar: vi.fn(), avisarAlCliente: vi.fn() };

  const mp = {
    crearSuscripcionDeCliente: vi.fn(),
    obtenerSuscripcionDeCliente: vi.fn(),
    cancelarSuscripcionDeCliente: vi.fn(),
    obtenerCobro: vi.fn(),
    buscarCobros: vi.fn(),
    obtenerPago: vi.fn(),
  };

  const contratar = (extra: Record<string, unknown> = {}, ahora?: Date) =>
    servicio.contratar(
      {
        userId: dueno.id,
        conversationId,
        remoteJid: '5491122334455@s.whatsapp.net',
        nombreCliente: 'Ana Paz',
        email: 'ana@ejemplo.com',
        productoId: plan,
        dePrueba: false,
        ...extra,
      },
      ahora,
    );
  const cobrar = (id: string | null, status = 'approved', monto = 45_000, collector = 'mp-1') => {
    enMp.get(id as string)?.cobros.push({ pago: Date.now() * 1000 + ++numero, status, monto, collector });
  };
  const notificar = (id: string | null) => webhook.deUnCliente({ tipo: 'preapproval', id: id as string, mpUserId: 'mp-1' });
  const leer = (id: string) => prisma.suscripcionCliente.findUniqueOrThrow({ where: { id }, include: { ventas: { include: { items: true } } } });
  const avisos = () => notificaciones.avisar.mock.calls.map(([, aviso]) => (aviso as { titulo: string }).titulo);

  beforeAll(async () => {
    prisma = crearPrismaDePrueba();
    await prisma.$connect();
    [dueno, otro] = await Promise.all([crearUsuarioDePrueba(prisma), crearUsuarioDePrueba(prisma)]);
    servicio = new SuscripcionesClientesService(
      prisma,
      mp as unknown as MercadoPagoClient,
      {
        tokenDe: async (userId: string) => (userId === dueno.id && cuentaMp ? { accessToken: 'TOKEN', mpUserId: cuentaMp } : null),
      } as unknown as CuentaMercadoPagoService,
      notificaciones as unknown as NotificacionesService,
      new RegistroPerformanceService(prisma),
      { get: () => 'https://web.test' } as unknown as ConfigService<Env, true>,
      webhook,
    );
    conversationId = (await prisma.conversation.create({ data: { userId: dueno.id, remoteJid: '5491122334455@s.whatsapp.net' } })).id;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [dueno.id, otro.id] } } });
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    vi.resetAllMocks();
    enMp = new Map();
    cuentaMp = 'mp-1';
    const buscar = (id: string) => {
      const encontrada = enMp.get(id);
      if (!encontrada) throw new MercadoPagoError('404');
      return encontrada;
    };
    mp.crearSuscripcionDeCliente.mockImplementation(async (_: string, { externalReference }: { externalReference: string }) => {
      const id = `pre-${externalReference}`;
      enMp.set(id, { status: 'pending', cobros: [] });
      return { id, status: 'pending', init_point: `https://mp/${id}` };
    });
    mp.obtenerSuscripcionDeCliente.mockImplementation(async (_: string, id: string) => ({ id, status: buscar(id).status }));
    mp.cancelarSuscripcionDeCliente.mockImplementation(async (_: string, id: string) => {
      buscar(id).status = 'cancelled';
      return { id, status: 'cancelled' };
    });
    mp.buscarCobros.mockImplementation(async (_: string, id: string) =>
      buscar(id).cobros.map(({ pago, status }) => ({ id: pago, preapproval_id: id, payment: { id: pago, status } })),
    );
    mp.obtenerPago.mockImplementation(async (_: string, id: string) => {
      const cobro = [...enMp.values()].flatMap(({ cobros }) => cobros).find(({ pago }) => String(pago) === id);
      return { id, status: cobro?.status, transaction_amount: cobro?.monto, currency_id: 'ARS', collector_id: cobro?.collector };
    });
    await prisma.venta.deleteMany({ where: { userId: dueno.id } });
    await prisma.suscripcionCliente.deleteMany({ where: { userId: { in: [dueno.id, otro.id] } } });
    await prisma.producto.deleteMany({ where: { userId: dueno.id } });
    plan = (
      await prisma.producto.create({
        data: {
          userId: dueno.id, codigo: 'PLAN', nombre: 'Internet 100 GB', precioCentavos: 4_500_000, stock: null,
          suscripcion: { frecuencia: 'mensual', cobros: 2, diasPrueba: null },
        },
      })
    ).id;
  });

  it('guarda el precio del momento y pide el link con lo que dice la base', async () => {
    const suscripcion = await contratar();
    expect(suscripcion).toMatchObject({ estado: 'pendiente', precioCentavos: 4_500_000, cobros: 2, emailCliente: 'ana@ejemplo.com', telefonoCliente: '5491122334455' });
    expect(suscripcion.linkPago).toContain('https://mp/');
    expect(mp.crearSuscripcionDeCliente).toHaveBeenCalledWith(
      'TOKEN',
      expect.objectContaining({ payerEmail: 'ana@ejemplo.com', externalReference: suscripcion.id, recurrencia: expect.objectContaining({ transaction_amount: 45_000, repetitions: 2 }) }),
    );
  });

  it('pedirla de nuevo devuelve el mismo link; con otro precio o email cancela el anterior', async () => {
    const primera = await contratar();
    expect((await contratar()).id).toBe(primera.id);
    await prisma.producto.update({ where: { id: plan }, data: { precioCentavos: 5_000_000 } });
    const segunda = await contratar();
    const tercera = await contratar({ email: 'otra@ejemplo.com' });
    expect(tercera.precioCentavos).toBe(5_000_000);
    expect((await leer(primera.id)).estado).toBe('cancelada');
    expect(enMp.get(segunda.mpPreapprovalId as string)?.status).toBe('cancelled');
    expect(await servicio.vivasDeConversacion(conversationId)).toHaveLength(1);
    expect(notificaciones.avisar).not.toHaveBeenCalled();
  });

  it('si la autorizó y el aviso no llegó, pedir otro link no se la cancela', async () => {
    const suscripcion = await contratar();
    (enMp.get(suscripcion.mpPreapprovalId as string) as { status: string }).status = 'authorized';
    await expect(contratar({ email: 'otra@ejemplo.com' })).rejects.toThrow('ya autorizó');
    expect(mp.cancelarSuscripcionDeCliente).not.toHaveBeenCalled();
    expect((await leer(suscripcion.id)).estado).toBe('activa');
    await expect(contratar()).rejects.toThrow('ya tiene esa suscripción');
  });

  it('no contrata un producto de pago único, uno ajeno, ni sin Mercado Pago; un error no deja filas', async () => {
    const mate = await prisma.producto.create({ data: { userId: dueno.id, codigo: 'MATE', nombre: 'Mate', precioCentavos: 100, stock: 1 } });
    await expect(contratar({ productoId: mate.id })).rejects.toThrow('no es una suscripción activa');
    await expect(contratar({ userId: otro.id })).rejects.toThrow('no es una suscripción activa');
    cuentaMp = '';
    await expect(contratar()).rejects.toThrow('derivar_consulta');
    cuentaMp = 'mp-1';
    mp.crearSuscripcionDeCliente.mockRejectedValue(new MercadoPagoError('400'));
    await expect(contratar()).rejects.toThrow('Mercado Pago no pudo generar el link');
    expect(await prisma.suscripcionCliente.count({ where: { userId: dueno.id } })).toBe(0);
  });

  it('cada cobro aprobado es una venta, una sola vez aunque el aviso se repita, y al último termina', async () => {
    const { id, mpPreapprovalId } = await contratar();
    (enMp.get(mpPreapprovalId as string) as { status: string }).status = 'authorized';
    cobrar(mpPreapprovalId);
    cobrar(mpPreapprovalId, 'rejected');
    cobrar(mpPreapprovalId, 'approved', 45_000, 'otra-cuenta');
    await Promise.all([notificar(mpPreapprovalId), notificar(mpPreapprovalId)]);
    await notificar(mpPreapprovalId);

    const activa = await leer(id);
    expect(activa.estado).toBe('activa');
    expect(activa.ventas).toHaveLength(1);
    expect(activa.ventas[0]).toMatchObject({ estado: 'pagada', totalCentavos: 4_500_000, medioPago: 'mercadopago', nombreCliente: 'Ana Paz' });
    expect(activa.ventas[0].items[0]).toMatchObject({ nombreProducto: 'Internet 100 GB', cantidad: 1 });
    expect(avisos()).toHaveLength(2);
    expect(notificaciones.avisarAlCliente).toHaveBeenCalledTimes(1);

    cobrar(mpPreapprovalId);
    await notificar(mpPreapprovalId);
    expect(await leer(id)).toMatchObject({ estado: 'terminada', finalizadaAt: expect.any(Date) });
    expect(await servicio.vivasDeConversacion(conversationId)).toHaveLength(0);
  });

  it('un aviso de algo que no es de un cliente se lo deja a la suscripción de Trato', async () => {
    expect(await notificar('pre-de-trato')).toBe(false);
    expect(mp.obtenerSuscripcionDeCliente).not.toHaveBeenCalled();
  });

  it('cancelan el cliente desde su chat y el dueño desde el panel, y nadie más', async () => {
    const { id, mpPreapprovalId } = await contratar();
    (enMp.get(mpPreapprovalId as string) as { status: string }).status = 'authorized';
    await notificar(mpPreapprovalId);
    expect(await servicio.cancelarDelDueno(otro.id, id)).toBeNull();
    expect(await servicio.cancelarDelCliente('otro-chat', id)).toBeNull();
    expect((await leer(id)).estado).toBe('activa');

    notificaciones.avisar.mockClear();
    expect(await servicio.cancelarDelCliente(conversationId, id)).toMatchObject({ estado: 'cancelada', canceladaPor: 'cliente' });
    expect(enMp.get(mpPreapprovalId as string)?.status).toBe('cancelled');
    expect(avisos()).toHaveLength(1);
    expect(await servicio.cancelarDelDueno(dueno.id, id)).toBeNull();
  });

  it('si Mercado Pago no la cancela, sigue activa', async () => {
    const { id, mpPreapprovalId } = await contratar();
    (enMp.get(mpPreapprovalId as string) as { status: string }).status = 'authorized';
    await notificar(mpPreapprovalId);
    mp.cancelarSuscripcionDeCliente.mockRejectedValue(new MercadoPagoError('500'));
    await expect(servicio.cancelarDelDueno(dueno.id, id)).rejects.toThrow('no pudo cancelar');
    expect(await leer(id)).toMatchObject({ estado: 'activa', canceladaPor: null });
    cuentaMp = 'mp-2';
    await expect(servicio.cancelarDelDueno(dueno.id, id)).rejects.toThrow('no está conectada');
  });

  it('la conciliación registra lo que el webhook perdió y cancela los links vencidos', async () => {
    const pagada = await contratar();
    (enMp.get(pagada.mpPreapprovalId as string) as { status: string }).status = 'authorized';
    cobrar(pagada.mpPreapprovalId);
    const chat2 = await prisma.conversation.create({ data: { userId: dueno.id, remoteJid: '5491100000001@s.whatsapp.net' } });
    const olvidada = await contratar({ conversationId: chat2.id });
    await servicio.conciliar(new Date(Date.now() + 4 * DIA));
    expect((await leer(pagada.id)).ventas).toHaveLength(1);
    expect(await leer(olvidada.id)).toMatchObject({ estado: 'cancelada', canceladaPor: 'sistema' });
    expect((await servicio.listar(dueno.id, 1)).suscripciones.map(({ id }) => id)).toEqual([pagada.id]);
  });

  it('antes de borrar la cuenta se cancelan todas en Mercado Pago', async () => {
    const { mpPreapprovalId } = await contratar();
    expect(await servicio.cancelarTodas(dueno.id)).toBe(0);
    expect(enMp.get(mpPreapprovalId as string)?.status).toBe('cancelled');
  });
});
