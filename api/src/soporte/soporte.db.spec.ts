/** Asistentes, derivación y tickets contra Postgres real: aislamiento por cuenta y qué queda guardado. */
import { HumanMessage } from '@langchain/core/messages';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { crearPrismaDePrueba, crearUsuarioDePrueba, hayBaseDePrueba } from '../../test/base-de-prueba.js';
import { construirConfiguracionVentas } from '../agents/agent-template-ventas.js';
import { asistentesListos } from '../agents/asistentes-listos.js';
import { AsistentesService } from '../agents/asistentes.service.js';
import { candidatosDe, DerivadorService } from '../conversation/derivador.service.js';
import type { Conversation, User } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { TipoTicket } from './soporte.rules.js';
import { SoporteService } from './soporte.service.js';

const FALLAS: TipoTicket = {
  id: 'fallas',
  nombre: 'Llegó con fallas',
  ambitos: ['productos'],
  casos: [],
  datos: ['quePaso'],
  otros: [],
  alCompletar: 'pasar',
};

describe.skipIf(!hayBaseDePrueba)('soporte (Postgres)', () => {
  let prisma: PrismaService;
  let soporte: SoporteService;
  let asistentes: AsistentesService;
  let dueno: User;
  let ajeno: User;
  let chat: Conversation;

  beforeAll(async () => {
    prisma = crearPrismaDePrueba();
    await prisma.$connect();
    soporte = new SoporteService(prisma);
    asistentes = new AsistentesService(prisma);
    dueno = await crearUsuarioDePrueba(prisma);
    ajeno = await crearUsuarioDePrueba(prisma);
    const { systemPrompt, allowedActions } = construirConfiguracionVentas({ nombreTitular: 'Mates', nombreBot: 'Nina' });
    await prisma.agent.create({
      data: {
        userId: dueno.id,
        tipoAsistente: 'ventas',
        tipoUso: 'otro',
        tipoTitular: 'negocio',
        nombreTitular: 'Mates',
        nombreBot: 'Nina',
        descripcion: '',
        tiposEvento: [],
        horaDesde: '09:00',
        horaHasta: '18:00',
        systemPrompt,
        allowedActions,
      } as never,
    });
    await prisma.configuracionPreguntas.create({
      data: {
        userId: dueno.id,
        preguntas: [
          {
            id: 'p1',
            texto: '¿En qué te ayudo?',
            tipo: 'opciones',
            momento: 'inicio',
            obligatoria: false,
            alcance: 'global',
            productos: [],
            imagenId: null,
            ayuda: null,
            dependeDe: null,
            opciones: [
              { id: 'o1', texto: 'Un problema', imagenId: null, soloSi: [], reaccion: { respuesta: null, accion: { tipo: 'asistente', asistente: 'soporte' } } },
            ],
            otra: null,
            reaccion: null,
          },
        ],
      },
    });
    chat = await prisma.conversation.create({ data: { userId: dueno.id, remoteJid: '5491122334455@s.whatsapp.net', nombreCliente: 'Ana' } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [dueno.id, ajeno.id] } } });
    await prisma.$disconnect();
  });

  it('Soporte arranca sin tipos y no atiende hasta tener uno; apagarlo no los borra, y muestra qué respuestas lo eligen', async () => {
    const panel = await asistentes.guardar(dueno.id, ['ventas', 'soporte'], 'ventas');
    expect(panel.porDefecto).toBe('ventas');
    expect(panel.asistentes).toEqual([
      { id: 'ventas', activo: true, falta: 'productos', respuestas: [] },
      { id: 'soporte', activo: true, falta: 'tickets', respuestas: ['Un problema'] },
      { id: 'agenda', activo: false, falta: 'reuniones', respuestas: [] },
    ]);
    expect(await soporte.tipos(dueno.id)).toEqual([]);
    const agent = await prisma.agent.findUniqueOrThrow({ where: { userId: dueno.id } });
    expect(await asistentesListos(prisma, dueno.id, agent)).toEqual([]);

    await soporte.guardarTipos(dueno.id, [FALLAS]);
    expect(await asistentesListos(prisma, dueno.id, agent)).toEqual(['soporte']);
    await asistentes.guardar(dueno.id, ['ventas'], null);
    const denuevo = await asistentes.guardar(dueno.id, ['ventas', 'soporte'], null);
    expect(denuevo.asistentes[1]).toMatchObject({ id: 'soporte', falta: null });
    expect(await soporte.tipos(dueno.id)).toEqual([FALLAS]);
    await expect(asistentes.guardar(dueno.id, [], null)).rejects.toThrow(/al menos un/);
  });

  it('sin productos Ventas no atiende; con uno, la respuesta del cliente lo lleva a Soporte y queda guardado', async () => {
    const agent = await prisma.agent.findUniqueOrThrow({ where: { userId: dueno.id } });
    expect(await candidatosDe(prisma, dueno.id, agent)).toEqual(['soporte']);
    await prisma.producto.create({ data: { userId: dueno.id, codigo: 'M', nombre: 'Mate', descripcion: '', precioCentavos: 100, activo: true } as never });
    const listos = await candidatosDe(prisma, dueno.id, agent);
    expect(listos).toEqual(['ventas', 'soporte']);

    const probabilidades = vi.fn().mockResolvedValue({ f0: 0.9, none: 0.1 });
    const derivador = new DerivadorService(prisma, { configurado: true, probabilidades } as never);
    const equipo = await derivador.derivar(agent, chat, listos, [new HumanMessage('hola')], 'se me rompió');
    expect(equipo.actual).toBe('soporte');
    await derivador.recordar(chat, equipo);
    const guardado = await prisma.conversation.findUniqueOrThrow({ where: { id: chat.id } });
    expect(guardado).toMatchObject({ asistente: 'soporte', filtroElegido: { preguntaId: 'p1', opcionId: 'o1' } });

    // Con Jev caído sigue el mismo; y una vuelta vieja no pisa lo que ya cambió.
    const caido = new DerivadorService(prisma, { configurado: true, probabilidades: vi.fn().mockRejectedValue(new Error('503')) } as never);
    expect((await caido.derivar(agent, guardado, listos, [], 'gracias')).actual).toBe('soporte');
    await derivador.recordar(chat, { ...equipo, actual: 'ventas' });
    expect((await prisma.conversation.findUniqueOrThrow({ where: { id: chat.id } })).asistente).toBe('soporte');
  });

  it('abre un ticket, le pasa el chat al dueño y nadie de otra cuenta lo toca', async () => {
    const { id, pasada } = await soporte.abrir(dueno.id, {
      conversationId: chat.id,
      tipo: FALLAS,
      resumen: 'Llegó  roto',
      datos: [{ etiqueta: 'Qué pasó', valor: 'Se rajó' }],
    });
    expect(pasada).toBe(true);
    expect((await prisma.conversation.findUniqueOrThrow({ where: { id: chat.id } })).atencion).toBe('humana');
    expect((await soporte.listar(ajeno.id, 'abierto')).tickets).toEqual([]);
    await expect(soporte.cambiarEstado(ajeno.id, id, 'resuelto')).rejects.toThrow(/No existe/);

    const { tickets, abiertos } = await soporte.listar(dueno.id, 'abierto');
    expect(abiertos).toBe(1);
    expect(tickets[0]).toMatchObject({
      cliente: 'Ana',
      resumen: 'Llegó roto',
      datos: [{ etiqueta: 'Qué pasó', valor: 'Se rajó' }],
      conversationId: chat.id,
      // Pasó a una persona al abrirse.
      atiendeAsistente: false,
    });
    expect(tickets[0].producto).toBeNull();
    await soporte.cambiarEstado(dueno.id, id, 'resuelto');
    expect(await soporte.abiertosDe(chat.id)).toEqual([]);
    expect((await soporte.listar(dueno.id, 'resuelto')).tickets[0].resueltoAt).not.toBeNull();
  });

  it('ata el ticket al producto que compró en el chat o a uno del catálogo, nunca al de otra cuenta', async () => {
    const crear = (userId: string, codigo: string, nombre: string) =>
      prisma.producto.create({ data: { userId, codigo, nombre, precioCentavos: 100, textoBusqueda: nombre.toLowerCase() } });
    const comprado = await crear(dueno.id, 'IMP-1', 'Bombilla Imperial');
    await crear(dueno.id, 'IMP-2', 'Bombilla Imperial Larga');
    await crear(dueno.id, 'TER', 'Termo');
    await crear(ajeno.id, 'YER', 'Yerbera');
    await prisma.venta.create({
      data: {
        userId: dueno.id,
        conversationId: chat.id,
        estado: 'pagada',
        totalCentavos: 100,
        items: {
          create: [
            { productoId: comprado.id, codigo: 'IMP-1', nombreProducto: 'Bombilla Imperial', cantidad: 1, precioUnitarioCentavos: 100, subtotalCentavos: 100 },
          ],
        },
      },
    });
    const productoDe = async (producto?: string) => {
      const { id } = await soporte.abrir(dueno.id, { conversationId: chat.id, tipo: FALLAS, resumen: 'x', datos: [], producto });
      return (await soporte.listar(dueno.id, 'abierto')).tickets.find((ticket) => ticket.id === id)?.producto;
    };
    // En el catálogo hay dos bombillas, pero compró una sola.
    expect(await productoDe('la bombilla imperial')).toBe('Bombilla Imperial');
    expect(await productoDe('bombilla')).toBe('Bombilla Imperial');
    expect(await productoDe('termo')).toBe('Termo');
    expect(await productoDe('Yerbera')).toBeNull();
    expect(await productoDe()).toBeNull();
  });
});
