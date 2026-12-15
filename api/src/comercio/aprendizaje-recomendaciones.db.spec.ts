/**
 * Recomendaciones aprendidas contra Postgres real, con un modelo falso: qué
 * chats se leen, cómo se agrupan, cuándo se sugieren y qué pasa al aceptar o
 * descartar. Todo aislado por cuenta.
 */
import type { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenRouterClient } from '../agents/openrouter.client.js';
import type { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import type { Env } from '../config/env.js';
import type { User } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { crearPrismaDePrueba, crearUsuarioDePrueba, hayBaseDePrueba } from '../../test/base-de-prueba.js';
import { AprendizajeRecomendacionesService } from './aprendizaje-recomendaciones.service.js';
import { idDeReglaAprendida, MARCA_NECESIDAD } from './aprendizaje-recomendaciones.rules.js';
import { PreguntasService } from './preguntas.service.js';
import { RecomendacionesService } from './recomendaciones.service.js';

const AHORA = new Date('2026-12-10T12:00:00-03:00');
const hace = (horas: number) => new Date(AHORA.getTime() - horas * 60 * 60 * 1000);

describe.skipIf(!hayBaseDePrueba)('recomendaciones aprendidas (Postgres)', () => {
  let prisma: PrismaService;
  let dueno: User;
  let otro: User;
  let numero = 0;
  const chat = vi.fn();
  const avisar = vi.fn();
  const conClave = { get: () => 'clave' } as unknown as ConfigService<Env, true>;
  let recomendaciones: RecomendacionesService;
  let servicio: AprendizajeRecomendacionesService;
  const cuentas = () => [dueno.id, otro.id];

  /** Un chat de ventas con su EtapaChat, un mensaje del cliente y lo que pidió. */
  async function chatDe(userId: string, datos: { etapa?: string; quieto?: number; pidio?: string[]; necesidadAt?: Date }) {
    const conversacion = await prisma.conversation.create({
      data: { userId, remoteJid: `54911${String(++numero).padStart(8, '0')}@s.whatsapp.net` },
    });
    await prisma.message.create({
      data: { conversationId: conversacion.id, role: 'user', content: { content: 'Tengo gatos, ¿qué sillón me conviene?' } },
    });
    for (const productoId of datos.pidio ?? []) {
      await prisma.interesProducto.create({ data: { userId, conversationId: conversacion.id, productoId, tipo: 'pidio' } });
    }
    return prisma.etapaChat.create({
      data: {
        userId,
        conversationId: conversacion.id,
        etapa: datos.etapa ?? 'pedido',
        ultimaActividadAt: hace(datos.quieto ?? 1),
        necesidadAt: datos.necesidadAt ?? null,
      },
    });
  }

  /** El modelo contesta la necesidad; con `mismaQue`, dice que coincide con la primera conocida que empieza así. */
  function modeloDice(necesidad: string | null, mismaQue?: 'r' | 'g') {
    chat.mockImplementation(({ messages }: { messages: Array<{ content: string }> }) => {
      const ref = mismaQue ? /\[([rg]\d+)\]/.exec(messages[0].content.split('Necesidades conocidas:')[1] ?? '') : null;
      const coincide = ref && ref[1].startsWith(mismaQue as string) ? ref[1] : null;
      return Promise.resolve({ content: JSON.stringify({ necesidad, ejemplo: 'Tengo gatos', coincideCon: coincide }) });
    });
  }

  beforeAll(async () => {
    prisma = crearPrismaDePrueba();
    await prisma.$connect();
    recomendaciones = new RecomendacionesService(prisma, new PreguntasService(prisma));
    servicio = new AprendizajeRecomendacionesService(
      prisma,
      { chat } as unknown as OpenRouterClient,
      recomendaciones,
      conClave,
      { avisar } as unknown as NotificacionesService,
    );
  });

  beforeEach(async () => {
    chat.mockReset();
    avisar.mockReset();
    if (dueno) await prisma.user.deleteMany({ where: { id: { in: [dueno.id, otro.id] } } });
    dueno = await crearUsuarioDePrueba(prisma);
    otro = await crearUsuarioDePrueba(prisma);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [dueno.id, otro.id] } } });
    await prisma.$disconnect();
  });

  it('lee los chats con compra y los que se estancaron después de ver productos, una sola vez', async () => {
    const compra = await chatDe(dueno.id, { etapa: 'pedido' });
    const quieto = await chatDe(dueno.id, { etapa: 'vio_productos', quieto: 49 });
    await chatDe(dueno.id, { etapa: 'vio_productos', quieto: 3 });
    await chatDe(dueno.id, { etapa: 'consulta', quieto: 100 });
    await chatDe(dueno.id, { etapa: 'pagado', quieto: 24 * 40 });
    await chatDe(dueno.id, { etapa: 'pagado', necesidadAt: hace(5) });
    modeloDice(null);

    expect(await servicio.barrer(AHORA, cuentas())).toBe(2);
    expect(await servicio.barrer(AHORA, cuentas())).toBe(0);
    expect(chat).toHaveBeenCalledTimes(2);
    expect(chat.mock.calls[0][0].messages[0].content.startsWith(MARCA_NECESIDAD)).toBe(true);
    const leidos = await prisma.etapaChat.findMany({ where: { necesidadAt: AHORA, userId: dueno.id }, select: { id: true } });
    expect(leidos.map((f) => f.id).sort()).toEqual([compra.id, quieto.id].sort());
    // Sin necesidad no se guarda nada.
    expect(await prisma.necesidadChat.count({ where: { userId: dueno.id } })).toBe(0);
  });

  it('agrupa chats con la misma necesidad y los sugiere con 5 chats, 3 compras y productos pedidos', async () => {
    const sillon = await prisma.producto.create({
      data: { userId: dueno.id, codigo: 'S1', nombre: 'Sillón antidesgarro', precioCentavos: 100, stock: 5 },
    });
    await chatDe(dueno.id, { pidio: [sillon.id] });
    modeloDice('Busca un sillón que resista mascotas');
    await servicio.barrer(AHORA, cuentas());

    modeloDice('Busca un sillón que resista mascotas', 'g');
    await chatDe(dueno.id, { pidio: [sillon.id] });
    await chatDe(dueno.id, { etapa: 'vio_productos', quieto: 50 });
    await chatDe(dueno.id, { etapa: 'vio_productos', quieto: 50 });
    await servicio.barrer(AHORA, cuentas());
    let aprendido = await servicio.listar(dueno.id);
    expect(aprendido.sugeridas).toEqual([]);
    expect(aprendido.enCamino).toEqual([
      expect.objectContaining({ necesidad: 'Busca un sillón que resista mascotas', chats: 4, compras: 2, faltan: { chats: 1, compras: 1 } }),
    ]);

    await chatDe(dueno.id, { pidio: [sillon.id] });
    await servicio.barrer(AHORA, cuentas());
    aprendido = await servicio.listar(dueno.id);
    expect(aprendido.enCamino).toEqual([]);
    expect(aprendido.sugeridas).toHaveLength(1);
    const [sugerida] = aprendido.sugeridas;
    expect(sugerida).toMatchObject({
      chats: 5,
      compras: 3,
      ejemplos: ['Tengo gatos'],
      productos: [{ id: sillon.id, nombre: 'Sillón antidesgarro', pedidos: 3 }],
    });
    expect(sugerida.regla).toMatchObject({ activa: false, accion: { tipo: 'recomendar', productos: [sillon.id] } });
    // La otra cuenta no ve nada.
    expect(await servicio.listar(otro.id)).toEqual({ sugeridas: [], enCamino: [], aprendidas: [], autopiloto: false });

    // Aceptarla agrega la regla pausada; dos veces no la duplica.
    const { configuracion, reglaId } = await servicio.aceptar(dueno.id, sugerida.id, false);
    expect(reglaId).toBe(idDeReglaAprendida(sugerida.id));
    expect(configuracion.recomendaciones).toEqual([expect.objectContaining({ id: reglaId, activa: false })]);
    await expect(servicio.aceptar(dueno.id, sugerida.id, true)).rejects.toThrow('ya la respondiste');
    await expect(servicio.aceptar(otro.id, sugerida.id, true)).rejects.toThrow('ya la respondiste');
    expect(await servicio.listar(dueno.id)).toMatchObject({
      sugeridas: [],
      aprendidas: [{ reglaId, estado: 'aprendiendo', por: 'dueno', chats: 5, compras: 3 }],
    });

    // Fase 3: un chat nuevo con la misma necesidad le suma a la regla aceptada (no abre otro grupo).
    const funda = await prisma.producto.create({
      data: { userId: dueno.id, codigo: 'F1', nombre: 'Funda lavable', precioCentavos: 100, stock: 5 },
    });
    chat.mockImplementation(() =>
      Promise.resolve({ content: JSON.stringify({ necesidad: 'Sillón para mascotas', ejemplo: 'El perro sube al sillón', coincideCon: 'r1' }) }),
    );
    await chatDe(dueno.id, { pidio: [sillon.id, funda.id] });
    await chatDe(dueno.id, { pidio: [funda.id] });
    await servicio.barrer(AHORA, cuentas());
    expect(await prisma.grupoNecesidad.count({ where: { userId: dueno.id } })).toBe(1);
    expect(await prisma.necesidadChat.count({ where: { userId: dueno.id, cubierta: true } })).toBe(2);
    let regla = (await recomendaciones.obtener(dueno.id)).recomendaciones[0];
    expect(regla.disparador).toMatchObject({ ejemplos: ['Tengo gatos', 'El perro sube al sillón'] });
    expect(regla.accion).toMatchObject({ productos: [sillon.id, funda.id] });

    // Pausarla no es editarla: sigue aprendiendo.
    await recomendaciones.guardar(dueno.id, { ...(await recomendaciones.obtener(dueno.id)), recomendaciones: [{ ...regla, activa: true }] });
    chat.mockImplementation(() =>
      Promise.resolve({ content: JSON.stringify({ necesidad: 'Sillón para mascotas', ejemplo: 'Mi gata rasguña', coincideCon: 'r1' }) }),
    );
    await chatDe(dueno.id, { pidio: [] });
    await servicio.barrer(AHORA, cuentas());
    regla = (await recomendaciones.obtener(dueno.id)).recomendaciones[0];
    expect(regla.disparador).toMatchObject({ ejemplos: ['Tengo gatos', 'El perro sube al sillón', 'Mi gata rasguña'] });

    // Si el dueño la edita, deja de tocarse.
    const editada = { ...regla, nombre: 'Mascotas', disparador: { tipo: 'consulta' as const, necesidad: 'Tiene mascotas', ejemplos: [] } };
    await recomendaciones.guardar(dueno.id, { ...(await recomendaciones.obtener(dueno.id)), recomendaciones: [editada] });
    chat.mockImplementation(() =>
      Promise.resolve({ content: JSON.stringify({ necesidad: 'Tiene mascotas', ejemplo: 'Tengo un loro', coincideCon: 'r1' }) }),
    );
    await chatDe(dueno.id, { pidio: [] });
    await servicio.barrer(AHORA, cuentas());
    expect((await recomendaciones.obtener(dueno.id)).recomendaciones[0]).toMatchObject({ nombre: 'Mascotas', disparador: { ejemplos: [] } });
    expect((await servicio.listar(dueno.id)).aprendidas).toEqual([expect.objectContaining({ reglaId, estado: 'editada' })]);
  });

  it('autopiloto: activa sola una sugerencia con evidencia de sobra, avisa y respeta el tope por día', async () => {
    const producto = await prisma.producto.create({
      data: { userId: dueno.id, codigo: 'P1', nombre: 'Mochila', precioCentavos: 100, stock: 5 },
    });
    const grupo = (necesidad: string, chats: number, compras: number) =>
      prisma.grupoNecesidad.create({
        data: { userId: dueno.id, necesidad, estado: 'sugerida', chats, compras, productos: { [producto.id]: compras } },
      });
    const poca = await grupo('Va a la facultad', 5, 3);
    const mucha1 = await grupo('Viaja seguido', 12, 7);
    const mucha2 = await grupo('Hace trekking', 11, 6);
    const mucha3 = await grupo('Lleva la notebook', 10, 6);

    const apagado = await servicio.listar(dueno.id);
    expect(apagado.autopiloto).toBe(false);

    const prendido = await servicio.cambiarAutopiloto(dueno.id, true, AHORA);
    expect(prendido.autopiloto).toBe(true);
    // Tope de 2 por día: la de más evidencia primero; la de poca evidencia queda para el dueño.
    expect(prendido.aprendidas.map((a) => a.reglaId).sort()).toEqual(
      [idDeReglaAprendida(mucha1.id), idDeReglaAprendida(mucha2.id)].sort(),
    );
    expect(prendido.aprendidas.every((a) => a.por === 'autopiloto')).toBe(true);
    expect(prendido.sugeridas.map((s) => s.id).sort()).toEqual([poca.id, mucha3.id].sort());
    const reglas = (await recomendaciones.obtener(dueno.id)).recomendaciones;
    expect(reglas.every((r) => r.activa)).toBe(true);
    expect(avisar).toHaveBeenCalledTimes(2);
    expect(avisar.mock.calls[0][1]).toMatchObject({ tipo: 'recomendacion_activada', enlace: '/recomendaciones' });

    // Apagado, una sugerencia con evidencia de sobra no se activa.
    await servicio.cambiarAutopiloto(dueno.id, false, AHORA);
    const otra = await grupo('Sale en bici', 20, 10);
    expect(await servicio['intentarAutopiloto'](dueno.id, otra.id, new Date(AHORA.getTime() + 2 * 24 * 60 * 60 * 1000))).toBe(false);
  });

  it('una sugerencia descartada sigue juntando chats y no se vuelve a proponer', async () => {
    const producto = await prisma.producto.create({
      data: { userId: dueno.id, codigo: 'R1', nombre: 'Regalo', precioCentavos: 100, stock: 5 },
    });
    const grupo = await prisma.grupoNecesidad.create({
      data: { userId: dueno.id, necesidad: 'Busca algo para regalar', estado: 'sugerida', chats: 5, compras: 3, productos: { [producto.id]: 3 } },
    });
    await expect(servicio.descartar(otro.id, grupo.id)).rejects.toThrow('No se encontró');
    await servicio.descartar(dueno.id, grupo.id);

    modeloDice('Busca algo para regalar', 'g');
    await chatDe(dueno.id, { pidio: [producto.id] });
    await servicio.barrer(AHORA, cuentas());
    const despues = await prisma.grupoNecesidad.findUniqueOrThrow({ where: { id: grupo.id } });
    expect(despues).toMatchObject({ estado: 'descartada', chats: 6, compras: 4 });
    expect((await servicio.listar(dueno.id)).sugeridas).toEqual([]);
  });

  it('no acepta una sugerencia cuyos productos ya no están en el catálogo', async () => {
    const producto = await prisma.producto.create({
      data: { userId: dueno.id, codigo: 'B1', nombre: 'Borrado', precioCentavos: 100, stock: 5, activo: false },
    });
    const grupo = await prisma.grupoNecesidad.create({
      data: { userId: dueno.id, necesidad: 'Busca algo', estado: 'sugerida', chats: 5, compras: 3, productos: { [producto.id]: 3 } },
    });
    expect((await servicio.listar(dueno.id)).sugeridas[0]).toMatchObject({ productos: [], regla: null });
    await expect(servicio.aceptar(dueno.id, grupo.id, true)).rejects.toThrow('ya no están en el catálogo');
    expect((await prisma.grupoNecesidad.findUniqueOrThrow({ where: { id: grupo.id } })).estado).toBe('sugerida');
  });
});
