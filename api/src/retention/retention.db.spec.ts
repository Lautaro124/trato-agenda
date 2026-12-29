/** Retención de ventas y avisos contra Postgres real: qué se anonimiza, qué se borra y qué queda. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CheckpointerService } from '../conversation/checkpointer.provider.js';
import type { User } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { crearPrismaDePrueba, crearUsuarioDePrueba, hayBaseDePrueba } from '../../test/base-de-prueba.js';
import {
  DIAS_RETENCION_AVISOS_LEIDOS,
  DIAS_RETENCION_DATOS_CLIENTE,
  DIAS_RETENCION_MENSAJES,
  DIAS_RETENCION_MENSAJES_RECIBIDOS,
  DIAS_RETENCION_SUGERENCIAS,
  fechaLimite,
} from './retention.rules.js';
import { RetentionService } from './retention.service.js';

const AHORA = new Date();
/** Un día más viejo que el plazo, y uno más nuevo. */
const pasado = (dias: number) => fechaLimite(dias + 1, AHORA);
const reciente = (dias: number) => fechaLimite(dias - 1, AHORA);

describe.skipIf(!hayBaseDePrueba)('retención de ventas y avisos (Postgres)', () => {
  let prisma: PrismaService;
  let servicio: RetentionService;
  let dueno: User;

  const venta = (createdAt: Date) =>
    prisma.venta.create({
      data: {
        userId: dueno.id,
        nombreCliente: 'Ana',
        telefonoCliente: '5491122334455',
        entrega: 'envio',
        datosCliente: [{ etiqueta: 'Dirección', valor: 'Corrientes 1234' }],
        estado: 'pagada',
        medioPago: 'manual',
        totalCentavos: 1_000_000,
        reservaVenceAt: createdAt,
        createdAt,
        items: {
          create: [
            { codigo: 'MATE', nombreProducto: 'Mate', cantidad: 1, precioUnitarioCentavos: 1_000_000, subtotalCentavos: 1_000_000 },
          ],
        },
      },
    });

  const aviso = (createdAt: Date, leida: boolean) =>
    prisma.notificacion.create({
      data: { userId: dueno.id, tipo: 'venta_pagada', titulo: 'Venta', cuerpo: 'Ana pagó', createdAt, leidaAt: leida ? createdAt : null },
    });

  beforeAll(async () => {
    prisma = crearPrismaDePrueba();
    await prisma.$connect();
    const checkpointer = { saver: { deleteThread: vi.fn() } } as unknown as CheckpointerService;
    servicio = new RetentionService(prisma, checkpointer);
    dueno = await crearUsuarioDePrueba(prisma);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: dueno.id } });
    await prisma.$disconnect();
  });

  it('a los 12 meses se borran los tickets de soporte', async () => {
    const chat = await prisma.conversation.create({ data: { userId: dueno.id, remoteJid: 'ticket@s.whatsapp.net' } });
    const ticket = (createdAt: Date) =>
      prisma.ticket.create({
        data: { userId: dueno.id, conversationId: chat.id, tipoId: 't', tipoNombre: 'Fallas', resumen: 'Roto', datos: [], createdAt },
      });
    await ticket(pasado(DIAS_RETENCION_DATOS_CLIENTE));
    const nuevo = await ticket(reciente(DIAS_RETENCION_DATOS_CLIENTE));

    await servicio['purgarTickets'](AHORA);

    expect((await prisma.ticket.findMany({ where: { userId: dueno.id } })).map(({ id }) => id)).toEqual([nuevo.id]);
  });

  it('una suscripción pierde los datos del cliente a los 12 meses de terminar, no mientras se cobra', async () => {
    const vieja = pasado(DIAS_RETENCION_DATOS_CLIENTE);
    const crear = (datos: { estado: string; finalizadaAt?: Date; createdAt?: Date }) =>
      prisma.suscripcionCliente.create({
        data: {
          userId: dueno.id, codigo: 'PLAN', nombreProducto: 'Plan', precioCentavos: 100, frecuencia: 'mensual', mpUserId: '1',
          nombreCliente: 'Ana', telefonoCliente: '5491122334455', emailCliente: 'ana@ejemplo.com', createdAt: vieja, ...datos,
        },
      });
    const [cancelada, sinUsar, activa, recien] = await Promise.all([
      crear({ estado: 'cancelada', finalizadaAt: vieja }),
      crear({ estado: 'pendiente' }),
      crear({ estado: 'activa' }),
      crear({ estado: 'terminada', finalizadaAt: reciente(DIAS_RETENCION_DATOS_CLIENTE) }),
    ]);

    await servicio['anonimizarSuscripciones'](AHORA);

    const datosDe = async ({ id }: { id: string }) => {
      const { nombreCliente, telefonoCliente, emailCliente } = await prisma.suscripcionCliente.findUniqueOrThrow({ where: { id } });
      return [nombreCliente, telefonoCliente, emailCliente];
    };
    for (const borrada of [cancelada, sinUsar]) expect(await datosDe(borrada)).toEqual([null, null, null]);
    for (const vigente of [activa, recien]) expect(await datosDe(vigente)).toEqual(['Ana', '5491122334455', 'ana@ejemplo.com']);
  });

  it('a los 12 meses una venta pierde nombre, teléfono y datos del cliente, pero conserva montos e ítems', async () => {
    const vieja = await venta(pasado(DIAS_RETENCION_DATOS_CLIENTE));
    const nueva = await venta(reciente(DIAS_RETENCION_DATOS_CLIENTE));

    await servicio['anonimizarVentas'](AHORA);

    const [trasVieja, trasNueva] = await Promise.all(
      [vieja.id, nueva.id].map((id) => prisma.venta.findUniqueOrThrow({ where: { id }, include: { items: true } })),
    );
    expect(trasVieja).toMatchObject({
      nombreCliente: null,
      telefonoCliente: null,
      datosCliente: null,
      entrega: 'envio',
      totalCentavos: 1_000_000,
      estado: 'pagada',
    });
    expect(trasVieja.items).toHaveLength(1);
    expect(trasNueva).toMatchObject({
      nombreCliente: 'Ana',
      telefonoCliente: '5491122334455',
      datosCliente: [{ etiqueta: 'Dirección', valor: 'Corrientes 1234' }],
    });
  });

  it('a los 12 meses un pedido derivado pierde las notas, pero no el total', async () => {
    const crear = (createdAt: Date) =>
      prisma.venta.create({
        data: {
          userId: dueno.id,
          nombreCliente: 'Ana',
          totalCentavos: 500_000,
          detalleDerivacion: 'Quiere que la llamen al 11 5555 5555',
          notaDevolucion: 'Le pasé el precio por teléfono',
          createdAt,
        },
      });
    const vieja = await crear(pasado(DIAS_RETENCION_DATOS_CLIENTE));
    const nueva = await crear(reciente(DIAS_RETENCION_DATOS_CLIENTE));

    await servicio['anonimizarVentas'](AHORA);

    const [trasVieja, trasNueva] = await Promise.all(
      [vieja.id, nueva.id].map((id) => prisma.venta.findUniqueOrThrow({ where: { id } })),
    );
    expect(trasVieja).toMatchObject({
      nombreCliente: null,
      detalleDerivacion: null,
      notaDevolucion: null,
      totalCentavos: 500_000,
    });
    expect(trasNueva).toMatchObject({ detalleDerivacion: 'Quiere que la llamen al 11 5555 5555' });
  });

  it('borra los avisos leídos a los 90 días y los no leídos a los 12 meses', async () => {
    const leidoViejo = await aviso(pasado(DIAS_RETENCION_AVISOS_LEIDOS), true);
    const leidoNuevo = await aviso(reciente(DIAS_RETENCION_AVISOS_LEIDOS), true);
    const sinLeerMedio = await aviso(pasado(DIAS_RETENCION_AVISOS_LEIDOS), false);
    const sinLeerViejo = await aviso(pasado(DIAS_RETENCION_DATOS_CLIENTE), false);

    await servicio['purgarAvisos'](AHORA);

    const quedan = await prisma.notificacion.findMany({ where: { userId: dueno.id }, select: { id: true } });
    expect(quedan.map(({ id }) => id).sort()).toEqual([leidoNuevo.id, sinLeerMedio.id].sort());
    expect(quedan.map(({ id }) => id)).not.toContain(leidoViejo.id);
    expect(quedan.map(({ id }) => id)).not.toContain(sinLeerViejo.id);
  });

  it('borra las sugerencias ya enviadas a Linear a los 90 días y nunca las pendientes', async () => {
    const sugerencia = (enviadaAt: Date | null, createdAt: Date) =>
      prisma.sugerenciaMejora.create({
        data: { userId: dueno.id, tipo: 'idea', texto: 'Recordatorios el día antes', enviadaAt, createdAt },
      });
    const enviadaVieja = await sugerencia(pasado(DIAS_RETENCION_SUGERENCIAS), pasado(DIAS_RETENCION_SUGERENCIAS));
    const enviadaNueva = await sugerencia(reciente(DIAS_RETENCION_SUGERENCIAS), pasado(DIAS_RETENCION_SUGERENCIAS));
    const pendienteVieja = await sugerencia(null, pasado(DIAS_RETENCION_DATOS_CLIENTE));

    await servicio['purgarSugerencias'](AHORA);

    const quedan = await prisma.sugerenciaMejora.findMany({ where: { userId: dueno.id }, select: { id: true } });
    expect(quedan.map(({ id }) => id).sort()).toEqual([enviadaNueva.id, pendienteVieja.id].sort());
    expect(quedan.map(({ id }) => id)).not.toContain(enviadaVieja.id);
  });
  it('borra los ids de mensajes recibidos a los 30 días', async () => {
    await prisma.mensajeRecibido.createMany({
      data: [
        { userId: dueno.id, waId: 'VIEJO', createdAt: pasado(DIAS_RETENCION_MENSAJES_RECIBIDOS) },
        { userId: dueno.id, waId: 'NUEVO', createdAt: reciente(DIAS_RETENCION_MENSAJES_RECIBIDOS) },
      ],
    });

    await servicio['purgarMensajesRecibidos'](AHORA);

    const quedan = await prisma.mensajeRecibido.findMany({ where: { userId: dueno.id }, select: { waId: true } });
    expect(quedan.map(({ waId }) => waId)).toEqual(['NUEVO']);
  });
  it('borra lo guardado de los mensajes enviados (para las citas) con el plazo de los mensajes', async () => {
    const conversacion = await prisma.conversation.create({ data: { userId: dueno.id, remoteJid: 'citas@s.whatsapp.net' } });
    await prisma.mensajeEnviado.createMany({
      data: [
        { conversationId: conversacion.id, idExternoHash: 'viejo', texto: 'Hola', createdAt: pasado(DIAS_RETENCION_MENSAJES) },
        { conversationId: conversacion.id, idExternoHash: 'nuevo', texto: 'Chau', createdAt: reciente(DIAS_RETENCION_MENSAJES) },
      ],
    });

    await servicio['purgarMensajesEnviados'](AHORA);

    const quedan = await prisma.mensajeEnviado.findMany({ where: { conversationId: conversacion.id }, select: { idExternoHash: true } });
    expect(quedan.map(({ idExternoHash }) => idExternoHash)).toEqual(['nuevo']);
  });
  it('borra las verificaciones de email vencidas sin confirmar y deja las vigentes', async () => {
    const otro = await crearUsuarioDePrueba(prisma);
    await prisma.verificacionEmail.createMany({
      data: [
        { userId: dueno.id, email: 'vencida@ejemplo.com', hash: 'h', expiraAt: new Date(AHORA.getTime() - 1000) },
        { userId: otro.id, email: 'vigente@ejemplo.com', hash: 'h', expiraAt: new Date(AHORA.getTime() + 60_000) },
      ],
    });

    await servicio['purgarVerificacionesDeEmail'](AHORA);

    const quedan = await prisma.verificacionEmail.findMany({
      where: { userId: { in: [dueno.id, otro.id] } },
      select: { email: true },
    });
    expect(quedan).toEqual([{ email: 'vigente@ejemplo.com' }]);
    await prisma.user.delete({ where: { id: otro.id } });
  });
  it('a los 12 meses el registro de performance se desliga del chat y queda como conteo', async () => {
    const conversation = await prisma.conversation.create({
      data: { userId: dueno.id, remoteJid: '5491100000001@s.whatsapp.net' },
    });
    const producto = await prisma.producto.create({ data: { userId: dueno.id, codigo: 'PERF', nombre: 'Mate', precioCentavos: 100 } });
    const viejo = pasado(DIAS_RETENCION_DATOS_CLIENTE);
    await prisma.etapaChat.create({
      data: { userId: dueno.id, conversationId: conversation.id, etapa: 'pagado', ultimaActividadAt: viejo },
    });
    const deSoporte = await prisma.chatSoporte.create({ data: { userId: dueno.id, conversationId: conversation.id, ultimaActividadAt: viejo } });
    await prisma.interesProducto.createMany({
      data: [
        { userId: dueno.id, conversationId: conversation.id, productoId: producto.id, tipo: 'vio', createdAt: viejo },
        {
          userId: dueno.id,
          conversationId: conversation.id,
          productoId: producto.id,
          tipo: 'pidio',
          createdAt: reciente(DIAS_RETENCION_DATOS_CLIENTE),
        },
      ],
    });

    await servicio['desligarPerformance'](AHORA);

    expect(await prisma.etapaChat.findMany({ where: { userId: dueno.id } })).toEqual([
      expect.objectContaining({ conversationId: null, etapa: 'pagado' }),
    ]);
    expect(await prisma.chatSoporte.findUniqueOrThrow({ where: { id: deSoporte.id } })).toMatchObject({ conversationId: null });
    const intereses = await prisma.interesProducto.findMany({ where: { userId: dueno.id }, orderBy: { tipo: 'asc' } });
    expect(intereses.map((interes) => [interes.tipo, interes.conversationId])).toEqual([
      ['pidio', conversation.id],
      ['vio', null],
    ]);
  });
  it('el texto de las preguntas se borra a los 90 días o cuando el chat se desliga; el tema queda', async () => {
    const conversation = await prisma.conversation.create({
      data: { userId: dueno.id, remoteJid: '5491100000002@s.whatsapp.net' },
    });
    const ligada = await prisma.etapaChat.create({ data: { userId: dueno.id, conversationId: conversation.id } });
    const desligada = await prisma.etapaChat.create({ data: { userId: dueno.id, conversationId: null } });
    const pregunta = (etapaChatId: string, createdAt: Date) =>
      prisma.preguntaChat.create({
        data: { userId: dueno.id, etapaChatId, texto: '¿Hacen envíos?', tema: 'envio', resuelta: true, etapa: 'pedido', createdAt },
      });
    const vieja = await pregunta(ligada.id, pasado(DIAS_RETENCION_MENSAJES));
    const nueva = await pregunta(ligada.id, reciente(DIAS_RETENCION_MENSAJES));
    const deDesligado = await pregunta(desligada.id, reciente(DIAS_RETENCION_MENSAJES));

    const aSoporte = (conversationId: string | null, createdAt: Date) =>
      prisma.chatSoporte.create({
        data: { userId: dueno.id, conversationId, preguntas: { create: [{ userId: dueno.id, texto: '¿Me lo cambian?', tema: 'cambio', resuelta: true, createdAt }] } },
      });
    const otroChat = await prisma.conversation.create({ data: { userId: dueno.id, remoteJid: 'a-soporte@s.whatsapp.net' } });
    const vigente = await aSoporte(otroChat.id, reciente(DIAS_RETENCION_MENSAJES));
    await aSoporte(null, reciente(DIAS_RETENCION_MENSAJES));

    await servicio['purgarPreguntas'](AHORA);

    const conTexto = await prisma.preguntaSoporte.findMany({ where: { userId: dueno.id, texto: { not: null } } });
    expect(conTexto.map(({ chatSoporteId }) => chatSoporteId)).toEqual([vigente.id]);

    const trasPurga = await prisma.preguntaChat.findMany({
      where: { id: { in: [vieja.id, nueva.id, deDesligado.id] } },
      select: { id: true, texto: true, tema: true },
    });
    const por = new Map(trasPurga.map((fila) => [fila.id, fila]));
    expect(por.get(vieja.id)).toMatchObject({ texto: null, tema: 'envio' });
    expect(por.get(nueva.id)).toMatchObject({ texto: '¿Hacen envíos?' });
    expect(por.get(deDesligado.id)).toMatchObject({ texto: null, tema: 'envio' });
  });
  it('las necesidades pierden el texto a los 90 días; los grupos viejos sin responder se borran y los respondidos pierden los ejemplos', async () => {
    const conversation = await prisma.conversation.create({
      data: { userId: dueno.id, remoteJid: '5491100000003@s.whatsapp.net' },
    });
    const vieja = await prisma.etapaChat.create({ data: { userId: dueno.id, conversationId: conversation.id } });
    const nueva = await prisma.etapaChat.create({ data: { userId: dueno.id, conversationId: null } });
    const otraConversation = await prisma.conversation.create({
      data: { userId: dueno.id, remoteJid: '5491100000004@s.whatsapp.net' },
    });
    const otraNueva = await prisma.etapaChat.create({ data: { userId: dueno.id, conversationId: otraConversation.id } });
    const necesidad = (etapaChatId: string, createdAt: Date) =>
      prisma.necesidadChat.create({
        data: { userId: dueno.id, etapaChatId, texto: 'Tiene mascotas', ejemplo: 'Tengo gatos', compro: true, productos: [], createdAt },
      });
    const deVieja = await necesidad(vieja.id, pasado(DIAS_RETENCION_MENSAJES));
    const deDesligado = await necesidad(nueva.id, reciente(DIAS_RETENCION_MENSAJES));
    const deNueva = await necesidad(otraNueva.id, reciente(DIAS_RETENCION_MENSAJES));
    const grupo = (estado: string, ultimoChatAt: Date) =>
      prisma.grupoNecesidad.create({ data: { userId: dueno.id, necesidad: 'Tiene mascotas', estado, ejemplos: ['Tengo gatos'], ultimoChatAt } });
    const abiertoViejo = await grupo('en_camino', pasado(DIAS_RETENCION_MENSAJES));
    const sugeridoViejo = await grupo('sugerida', pasado(DIAS_RETENCION_MENSAJES));
    const abiertoNuevo = await grupo('en_camino', reciente(DIAS_RETENCION_MENSAJES));
    const descartadoViejo = await grupo('descartada', pasado(DIAS_RETENCION_MENSAJES));

    await servicio['purgarNecesidades'](AHORA);

    const necesidades = new Map(
      (await prisma.necesidadChat.findMany({ where: { id: { in: [deVieja.id, deDesligado.id, deNueva.id] } } })).map((f) => [f.id, f]),
    );
    expect(necesidades.get(deVieja.id)).toMatchObject({ texto: null, ejemplo: null, compro: true });
    expect(necesidades.get(deDesligado.id)).toMatchObject({ texto: null, ejemplo: null });
    expect(necesidades.get(deNueva.id)).toMatchObject({ texto: 'Tiene mascotas', ejemplo: 'Tengo gatos' });
    const grupos = new Map(
      (
        await prisma.grupoNecesidad.findMany({
          where: { id: { in: [abiertoViejo.id, sugeridoViejo.id, abiertoNuevo.id, descartadoViejo.id] } },
        })
      ).map((f) => [f.id, f]),
    );
    expect([...grupos.keys()].sort()).toEqual([abiertoNuevo.id, descartadoViejo.id].sort());
    expect(grupos.get(abiertoNuevo.id)?.ejemplos).toEqual(['Tengo gatos']);
    expect(grupos.get(descartadoViejo.id)).toMatchObject({ ejemplos: [], necesidad: 'Tiene mascotas' });
  });
});
