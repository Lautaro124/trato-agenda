/**
 * Baja de cuenta contra Postgres real: la cascada del schema tiene que llevarse
 * todo lo del comercio (catálogo, ventas, avisos y la conexión con Mercado
 * Pago), no sólo la agenda. Si alguien agrega una relación sin `onDelete:
 * Cascade`, el `delete` del usuario falla y este test lo marca.
 */
import { randomInt } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SuscripcionesClientesService } from '../comercio/suscripciones-clientes.service.js';
import type { Env } from '../config/env.js';
import type { CheckpointerService } from '../conversation/checkpointer.provider.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { SubscriptionService as SubscriptionServiceReal } from '../subscription/subscription.service.js';
import type { SubscriptionService } from '../subscription/subscription.service.js';
import type { WhatsappService } from '../whatsapp/whatsapp.service.js';
import { crearPrismaDePrueba, crearUsuarioDePrueba, hayBaseDePrueba } from '../../test/base-de-prueba.js';
import { CuentaService } from './cuenta.service.js';

describe.skipIf(!hayBaseDePrueba)('baja de una cuenta de ventas (Postgres)', () => {
  let prisma: PrismaService;

  beforeAll(async () => {
    prisma = crearPrismaDePrueba();
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('borra catálogo, ventas, avisos, Mercado Pago, la sesión de WhatsApp y los hilos de sus conversaciones', async () => {
    const dueno = await crearUsuarioDePrueba(prisma);
    await prisma.agent.create({
      data: {
        userId: dueno.id,
        tipoAsistente: 'ventas',
        nombreBot: 'Sol',
        descripcion: 'Mates',
        tipoUso: 'otro',
        systemPrompt: 'Vendé mates.',
        allowedActions: ['buscar_productos'],
        horaDesde: '00:00',
        horaHasta: '23:59',
      },
    });
    const conversacion = await prisma.conversation.create({ data: { userId: dueno.id, remoteJid: '5491122334455@s.whatsapp.net' } });
    const producto = await prisma.producto.create({
      data: {
        userId: dueno.id,
        codigo: 'MATE',
        nombre: 'Mate',
        descripcion: 'De calabaza',
        textoBusqueda: 'mate de calabaza',
        precioCentavos: 1_000_000,
        stock: 3,
      },
    });
    const venta = await prisma.venta.create({
      data: {
        userId: dueno.id,
        conversationId: conversacion.id,
        nombreCliente: 'Ana',
        estado: 'pendiente_pago',
        medioPago: 'mercadopago',
        totalCentavos: 1_000_000,
        reservaVenceAt: new Date(Date.now() + 30 * 60_000),
        items: {
          create: [
            {
              productoId: producto.id,
              codigo: 'MATE',
              nombreProducto: 'Mate',
              cantidad: 1,
              precioUnitarioCentavos: 1_000_000,
              subtotalCentavos: 1_000_000,
            },
          ],
        },
      },
    });
    // Un pedido derivado a una persona, con su historial (LAU-27).
    const derivada = await prisma.venta.create({
      data: {
        userId: dueno.id,
        conversationId: conversacion.id,
        totalCentavos: 500_000,
        atencion: 'humana',
        motivoDerivacion: 'dueno',
        eventos: { create: [{ tipo: 'derivacion', de: 'asistente', a: 'humana', motivo: 'dueno', autor: 'dueno' }] },
      },
    });
    await prisma.notificacion.create({ data: { userId: dueno.id, tipo: 'pedido_manual', titulo: 'Pedido', cuerpo: 'Ana' } });
    await prisma.sugerenciaMejora.create({ data: { userId: dueno.id, tipo: 'idea', texto: 'Recordatorios el día antes' } });
    // El registro del módulo de performance (LAU-30).
    const etapaChat = await prisma.etapaChat.create({ data: { userId: dueno.id, conversationId: conversacion.id, etapa: 'pedido' } });
    await prisma.preguntaChat.create({
      data: { userId: dueno.id, etapaChatId: etapaChat.id, texto: '¿Tiene virola?', tema: 'stock', resuelta: true, etapa: 'pedido' },
    });
    await prisma.interesProducto.create({
      data: { userId: dueno.id, conversationId: conversacion.id, productoId: producto.id, tipo: 'pidio' },
    });
    await prisma.cuentaMercadoPago.create({
      data: { userId: dueno.id, mpUserId: '123', accessToken: 'cifrado', refreshToken: 'cifrado', expiraAt: new Date() },
    });
    // El número conectado por la API oficial, con su token cifrado.
    await prisma.cuentaWhatsappCloud.create({
      data: { userId: dueno.id, wabaId: 'waba-1', phoneNumberId: `pn-${dueno.id}`, telefono: '5491100000000', tokenCifrado: 'cifrado' },
    });

    const deleteThread = vi.fn().mockResolvedValue(undefined);
    // Se cancelan en Mercado Pago mientras todavía están la fila y el token.
    const cancelarTodas = vi.fn(async () => prisma.suscripcionCliente.count({ where: { userId: dueno.id } }));
    await prisma.suscripcionCliente.create({
      data: { userId: dueno.id, codigo: 'PLAN', nombreProducto: 'Plan', precioCentavos: 100, frecuencia: 'mensual', emailCliente: 'ana@ejemplo.com', mpUserId: '123' },
    });
    const cuentas = new CuentaService(
      prisma,
      { get: () => 'x'.repeat(64) } as unknown as ConfigService<Env, true>,
      { unlink: vi.fn().mockResolvedValue(undefined) } as unknown as WhatsappService,
      { cancelar: vi.fn() } as unknown as SubscriptionService,
      { saver: { deleteThread } } as unknown as CheckpointerService,
      { cancelarTodas } as unknown as SuscripcionesClientesService,
    );

    await cuentas.eliminar(dueno);

    expect(await cancelarTodas.mock.results[0].value).toBe(1);
    expect(await prisma.suscripcionCliente.count({ where: { userId: dueno.id } })).toBe(0);
    expect(deleteThread).toHaveBeenCalledWith(conversacion.id);
    const donde = { userId: dueno.id };
    const restos = await Promise.all([
      prisma.user.count({ where: { id: dueno.id } }),
      prisma.agent.count({ where: donde }),
      prisma.conversation.count({ where: donde }),
      prisma.producto.count({ where: donde }),
      prisma.venta.count({ where: donde }),
      prisma.itemVenta.count({ where: { ventaId: venta.id } }),
      prisma.notificacion.count({ where: donde }),
      prisma.cuentaMercadoPago.count({ where: donde }),
      prisma.cuentaWhatsappCloud.count({ where: donde }),
      prisma.sugerenciaMejora.count({ where: donde }),
      prisma.eventoVenta.count({ where: { ventaId: derivada.id } }),
      prisma.etapaChat.count({ where: donde }),
      prisma.interesProducto.count({ where: donde }),
      prisma.preguntaChat.count({ where: donde }),
    ]);
    expect(restos).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('borrar y volver a crear la cuenta no reinicia el mes de prueba', async () => {
    const hace29 = new Date(Date.now() - 29 * 24 * 60 * 60 * 1000);
    const telefono = `54911${randomInt(10_000_000, 99_999_999)}`;
    const original = await prisma.user.create({ data: { phoneNumber: telefono, calendario: 'local', createdAt: hace29 } });
    const config = { get: () => 'ab'.repeat(32) } as unknown as ConfigService<Env, true>;
    const cuentas = new CuentaService(
      prisma,
      config,
      { unlink: vi.fn().mockResolvedValue(undefined) } as unknown as WhatsappService,
      { cancelar: vi.fn() } as unknown as SubscriptionService,
      { saver: { deleteThread: vi.fn() } } as unknown as CheckpointerService,
      { cancelarTodas: vi.fn().mockResolvedValue(0) } as unknown as SuscripcionesClientesService,
    );
    await cuentas.eliminar(original);

    const nueva = await prisma.user.create({ data: { phoneNumber: telefono, calendario: 'local' } });
    const suscripciones = new SubscriptionServiceReal(prisma, {} as never, config, {} as never);
    const { estado } = await (suscripciones as unknown as {
      resolver(id: string): Promise<{ estado: { diasRestantes: number; estado: string } }>;
    }).resolver(nueva.id);
    expect(estado.diasRestantes).toBeLessThanOrEqual(1);

    const otra = await prisma.user.create({ data: { phoneNumber: `${telefono}9`, calendario: 'local' } });
    const { estado: estadoOtra } = await (suscripciones as unknown as {
      resolver(id: string): Promise<{ estado: { diasRestantes: number } }>;
    }).resolver(otra.id);
    expect(estadoOtra.diasRestantes).toBe(30);
  });
});
