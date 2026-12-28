/** Retención de suscripciones contra Postgres real y un Mercado Pago de mentira. */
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
import { CONFIG_POR_DEFECTO } from './retencion.rules.js';
import { RetencionService } from './retencion.service.js';
import { SuscripcionesClientesService } from './suscripciones-clientes.service.js';

describe.skipIf(!hayBaseDePrueba)('retención de suscripciones (Postgres real)', () => {
  let prisma: PrismaService;
  let dueno: User;
  let conversationId: string;
  let suscripciones: SuscripcionesClientesService;
  let retencion: RetencionService;
  let suscripcionId: string;
  /** Lo que "tiene" Mercado Pago de la suscripción. */
  let enMp: { status: string; monto: number; cobros: Array<{ pago: number; monto: number }> };
  let numero = 0;
  const notificaciones = { avisar: vi.fn(), avisarAlCliente: vi.fn() };
  const mp = {
    obtenerSuscripcionDeCliente: vi.fn(),
    cancelarSuscripcionDeCliente: vi.fn(),
    cambiarMontoSuscripcionDeCliente: vi.fn(),
    buscarCobros: vi.fn(),
    obtenerPago: vi.fn(),
  };
  const webhook = new NotificacionesSuscripcionesService();

  const datos = () => ({ userId: dueno.id, conversationId, suscripcionId });
  const cobrar = async () => {
    enMp.cobros.push({ pago: Date.now() * 1000 + ++numero, monto: enMp.monto });
    await webhook.deUnCliente({ tipo: 'preapproval', id: 'pre-1', mpUserId: 'mp-1' });
  };
  const prender = (cambios: Record<string, unknown> = {}) => retencion.guardar(dueno.id, { ...CONFIG_POR_DEFECTO, activa: true, ...cambios });

  beforeAll(async () => {
    prisma = crearPrismaDePrueba();
    await prisma.$connect();
    dueno = await crearUsuarioDePrueba(prisma);
    suscripciones = new SuscripcionesClientesService(
      prisma,
      mp as unknown as MercadoPagoClient,
      { tokenDe: async () => ({ accessToken: 'TOKEN', mpUserId: 'mp-1' }) } as unknown as CuentaMercadoPagoService,
      notificaciones as unknown as NotificacionesService,
      new RegistroPerformanceService(prisma),
      { get: () => 'https://web.test' } as unknown as ConfigService<Env, true>,
      webhook,
    );
    retencion = new RetencionService(prisma, suscripciones);
    conversationId = (await prisma.conversation.create({ data: { userId: dueno.id, remoteJid: '5491100000000@s.whatsapp.net' } })).id;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: dueno.id } });
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    vi.resetAllMocks();
    enMp = { status: 'authorized', monto: 24_000, cobros: [] };
    mp.obtenerSuscripcionDeCliente.mockImplementation(async (_: string, id: string) => ({ id, status: enMp.status }));
    mp.cancelarSuscripcionDeCliente.mockImplementation(async (_: string, id: string) => {
      enMp.status = 'cancelled';
      return { id, status: 'cancelled' };
    });
    mp.cambiarMontoSuscripcionDeCliente.mockImplementation(async (_: string, id: string, monto: number) => {
      if (enMp.status !== 'authorized') throw new MercadoPagoError('400 You can not modify a paused preapproval');
      enMp.monto = monto;
      return { id, status: enMp.status };
    });
    mp.buscarCobros.mockImplementation(async (_: string, id: string) =>
      enMp.cobros.map(({ pago }) => ({ id: pago, preapproval_id: id, payment: { id: pago, status: 'approved' } })),
    );
    mp.obtenerPago.mockImplementation(async (_: string, id: string) => {
      const cobro = enMp.cobros.find(({ pago }) => String(pago) === id);
      return { id, status: 'approved', transaction_amount: cobro?.monto, currency_id: 'ARS', collector_id: 'mp-1' };
    });
    await prisma.venta.deleteMany({ where: { userId: dueno.id } });
    await prisma.suscripcionCliente.deleteMany({ where: { userId: dueno.id } });
    await prisma.retencionConfig.deleteMany({ where: { userId: dueno.id } });
    suscripcionId = (
      await prisma.suscripcionCliente.create({
        data: {
          userId: dueno.id,
          conversationId,
          codigo: 'PLAN',
          nombreProducto: 'Plan completo',
          precioCentavos: 2_400_000,
          frecuencia: 'mensual',
          estado: 'activa',
          mpPreapprovalId: 'pre-1',
          mpUserId: 'mp-1',
          nombreCliente: 'Ana Paz',
        },
      })
    ).id;
    await cobrar();
    await cobrar();
  });

  it('apagada, no ofrece nada', async () => {
    expect(await retencion.ofrecer({ ...datos(), motivo: 'precio' })).toEqual({ tipo: 'sin_oferta', razon: 'apagada' });
  });

  it('sube de a un escalón, con los topes de la cuenta, y después no hay más', async () => {
    await prender();
    // Guardado no se puede (lo frena la validación), pero si la base quedó así el tope igual se aplica.
    await prisma.retencionConfig.update({ where: { userId: dueno.id }, data: { topePorcentaje: 20 } });
    const primera = await retencion.ofrecer({ ...datos(), motivo: 'precio' });
    expect(primera).toMatchObject({ tipo: 'oferta', escalon: 1, porcentaje: 10, cobros: 3, precioRebajadoCentavos: 2_160_000, ultimo: false });
    // Cambiar de motivo a mitad de charla no reinicia la negociación.
    expect(await retencion.ofrecer({ ...datos(), motivo: 'competencia' })).toMatchObject({ escalon: 2, porcentaje: 20, motivo: 'precio' });
    // El tercero de «precio» es 30%: se ofrece con el tope de 20%.
    expect(await retencion.ofrecer({ ...datos(), motivo: 'precio' })).toMatchObject({ escalon: 3, porcentaje: 20, ultimo: true });
    expect(await retencion.ofrecer({ ...datos(), motivo: 'precio' })).toMatchObject({ tipo: 'sin_mas' });
  });

  it('aceptar aplica lo último ofrecido una sola vez, y al terminar vuelve al precio de lista', async () => {
    await prender();
    await retencion.ofrecer({ ...datos(), motivo: 'uso' });
    const [una, otra] = await Promise.all([retencion.aceptar(datos()), retencion.aceptar(datos())]);
    expect([una.tipo, otra.tipo].sort()).toEqual(['aplicada', 'sin_oferta']);
    expect(mp.cambiarMontoSuscripcionDeCliente).toHaveBeenCalledTimes(1);
    expect(enMp.monto).toBe(21_600);
    // Con una rebaja vigente no se ofrece otra.
    expect(await retencion.ofrecer({ ...datos(), motivo: 'precio' })).toEqual({ tipo: 'sin_oferta', razon: 'rebaja_vigente' });
    const [vigente] = await suscripciones.vivasDeConversacion(conversationId);
    expect(vigente.intentosRetencion?.[0]).toMatchObject({ porcentaje: 10, precioRebajadoCentavos: 2_160_000 });

    await cobrar();
    expect(enMp.monto).toBe(21_600);
    await cobrar();
    expect(enMp.monto).toBe(24_000);
    expect(notificaciones.avisarAlCliente).toHaveBeenCalledWith(dueno.id, '5491100000000@s.whatsapp.net', expect.stringContaining('terminó la rebaja'));
    // Terminada, la próxima es dentro de 12 meses.
    expect(await retencion.ofrecer({ ...datos(), motivo: 'precio' })).toEqual({ tipo: 'sin_oferta', razon: 'rebaja_reciente' });
  });

  it('si Mercado Pago no acepta el cambio, la oferta sigue en pie y no se aplica', async () => {
    await prender();
    await retencion.ofrecer({ ...datos(), motivo: 'precio' });
    mp.cambiarMontoSuscripcionDeCliente.mockRejectedValueOnce(new MercadoPagoError('500'));
    expect(await retencion.aceptar(datos())).toEqual({ tipo: 'fallo' });
    expect(enMp.monto).toBe(24_000);
    expect(await retencion.aceptar(datos())).toMatchObject({ tipo: 'aplicada' });
  });

  it('sin los cobros mínimos no ofrece, y la baja queda en el rendimiento', async () => {
    await prender({ cobrosMinimos: 3 });
    expect(await retencion.ofrecer({ ...datos(), motivo: 'precio' })).toEqual({ tipo: 'sin_oferta', razon: 'pocos_cobros' });
    await suscripciones.cancelarDelCliente(conversationId, suscripcionId);
    expect(await retencion.resumen(dueno.id, 30)).toMatchObject({ pedidos: 1, bajas: 1, porMotivo: [{ motivo: 'sin_motivo' }] });
  });

  it('una baja después de rechazar las ofertas cierra la negociación', async () => {
    await prender();
    await retencion.ofrecer({ ...datos(), motivo: 'competencia' });
    await suscripciones.cancelarDelCliente(conversationId, suscripcionId);
    expect(await prisma.intentoRetencion.findMany({ where: { suscripcionClienteId: suscripcionId } })).toEqual([
      expect.objectContaining({ estado: 'baja', motivo: 'competencia', escalon: 1 }),
    ]);
  });

  it('no ofrece ni aplica en la suscripción de otro chat', async () => {
    await prender();
    expect(await retencion.ofrecer({ ...datos(), conversationId: 'otro', motivo: 'precio' })).toEqual({ tipo: 'no_es_suya' });
    expect(await retencion.aceptar({ ...datos(), conversationId: 'otro' })).toEqual({ tipo: 'sin_oferta' });
  });
});
