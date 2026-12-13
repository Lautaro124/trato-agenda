/**
 * Plantillas y sus envíos contra Postgres real: aislamiento por dueño, textos
 * congelados al ir a revisión, cambios a la vez y llave de idempotencia. Meta
 * está simulada.
 */
import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { crearPrismaDePrueba, crearUsuarioDePrueba, hayBaseDePrueba } from '../../../test/base-de-prueba.js';
import type { NotificacionesService } from '../../notificaciones/notificaciones.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { CanalesWhatsapp } from '../proveedor/canales.service.js';
import type { CloudProveedor, SesionCloud } from './cloud.proveedor.js';
import { EnviosPlantilla } from './envios-plantilla.service.js';
import { ErrorDeGraph } from './graph.client.js';
import type { PlantillaDeMeta, PlantillaEnviable } from './plantilla-pago.js';
import { PlantillasWhatsapp } from './plantillas.service.js';

describe.skipIf(!hayBaseDePrueba)('Plantillas (Postgres)', () => {
  let prisma: PrismaService;
  const usuarios: string[] = [];

  beforeAll(() => {
    prisma = crearPrismaDePrueba();
  });
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: usuarios } } });
    await prisma.$disconnect();
  });

  /** Una cuenta de ventas con la API oficial, un chat y una Meta en memoria. */
  async function cuenta(tipoAsistente = 'ventas') {
    const { id: userId } = await crearUsuarioDePrueba(prisma);
    usuarios.push(userId);
    const wabaId = String(Date.now()) + Math.floor(Math.random() * 1e6);
    await prisma.agent.create({
      data: {
        userId,
        tipoAsistente,
        nombreTitular: 'Almacén Sur',
        tipoUso: 'comercio',
        descripcion: 'Almacén',
        systemPrompt: '',
      },
    });
    await prisma.cuentaWhatsappCloud.create({
      data: { userId, wabaId, phoneNumberId: wabaId, telefono: wabaId, tokenCifrado: 'x' },
    });
    const chat = await prisma.conversation.create({
      data: { userId, remoteJid: `${wabaId}@s.whatsapp.net`, nombreCliente: 'Sofía Pérez' },
    });

    const enMeta = new Map<string, PlantillaDeMeta & { cuerpo: string }>();
    const estados = new Map<string, string>();
    const sesion = {
      userId,
      wabaId,
      vigente: () => true,
      ventanaAbierta: vi.fn().mockResolvedValue(false),
      plantillas: vi.fn(async () => enMeta),
      estadoPlantilla: vi.fn(async ({ nombre }: { nombre: string }) => estados.get(nombre) ?? 'no_existe'),
      enviarConId: vi.fn(async (_chat: string, _contenido: { plantilla: { name: string } }) => `wamid.${randomUUID()}`),
    };
    const cloud = {
      sesionVinculada: vi.fn((id: string) => (id === userId ? sesion : null)),
      escucharEstados: vi.fn(),
      prepararPlantilla: vi.fn(async (_sesion: SesionCloud, { nombre, cuerpo }: PlantillaEnviable) => {
        estados.set(nombre, 'pendiente');
        enMeta.set(nombre, {
          estado: 'PENDING',
          categoria: 'UTILITY',
          formato: 'POSITIONAL',
          componentes: [{ type: 'BODY', text: cuerpo }],
          cuerpo,
        });
        return 'pendiente' as const;
      }),
    };
    const plantillas = new PlantillasWhatsapp(prisma, cloud as unknown as CloudProveedor);
    const canal = { proveedor: 'cloud', automatizacionPausada: false, generacion: 1, fallo: null };
    const notificaciones = { avisar: vi.fn() };
    const envios = new EnviosPlantilla(
      prisma,
      { estado: async () => canal, vigente: () => true } as unknown as CanalesWhatsapp,
      cloud as unknown as CloudProveedor,
      plantillas,
      notificaciones as unknown as NotificacionesService,
    );
    const enBase = (id: string) => prisma.plantillaWhatsapp.findUniqueOrThrow({ where: { id } });
    const nombreMeta = async (id: string) => (await enBase(id)).nombreMeta!;
    /** Una plantilla propia que Meta ya aprobó. */
    const aprobada = async (texto: string, envio: 'manual' | 'pago' = 'manual') => {
      const { id } = await plantillas.crear(userId, { nombre: 'Aviso', envio, texto });
      await plantillas.mandarARevision(userId, id);
      estados.set(await nombreMeta(id), 'aprobada');
      return id;
    };
    return { userId, wabaId, chat, plantillas, envios, sesion, cloud, canal, estados, enMeta, notificaciones, enBase, nombreMeta, aprobada };
  }

  describe('PlantillasWhatsapp', () => {
    it('junta las propias y las de Trato con su estado, y si Meta no contesta no lo inventa', async () => {
      const { userId, plantillas, sesion, enMeta, nombreMeta } = await cuenta();
      const borrador = await plantillas.crear(userId, { nombre: 'Borrador', envio: 'manual', texto: '' });
      const rechazada = await plantillas.crear(userId, { nombre: 'Promo', envio: 'manual', texto: 'Aprovechá el descuento.' });
      await plantillas.mandarARevision(userId, rechazada.id);
      Object.assign(enMeta.get(await nombreMeta(rechazada.id))!, { estado: 'REJECTED', rechazo: 'PROMOTIONAL' });

      const { plantillas: lista, ...resto } = await plantillas.configuracion(userId);
      expect(resto).toEqual({ conectada: true, negocio: 'Almacén Sur', variables: [], activaPago: null, activaSeguimiento: null });
      expect(lista.map(({ id, estado, rechazo }) => ({ id, estado, rechazo }))).toEqual([
        { id: borrador.id, estado: 'borrador', rechazo: null },
        { id: rechazada.id, estado: 'rechazada', rechazo: 'promocion' },
        { id: 'trato-pago', estado: 'no_existe', rechazo: null },
        { id: 'trato-retomar', estado: 'no_existe', rechazo: null },
        { id: 'trato-seguimiento', estado: 'no_existe', rechazo: null },
      ]);
      // Lo de Meta no sale por la API.
      expect(JSON.stringify(lista)).not.toContain('nombreMeta');

      sesion.plantillas.mockRejectedValue(new ErrorDeGraph(500, null, 'la consulta'));
      const sinMeta = await plantillas.configuracion(userId);
      expect(sinMeta.plantillas.map(({ estado }) => estado)).toEqual([
        'borrador',
        'sin_verificar',
        'sin_verificar',
        'sin_verificar',
        'sin_verificar',
      ]);
    });

    it('una cuenta no ve ni toca lo de otra, y la de agenda no entra', async () => {
      const a = await cuenta();
      const b = await cuenta();
      const id = await a.aprobada('Gracias por tu compra.', 'pago');
      await a.plantillas.crearVariable(a.userId, { etiqueta: 'Dirección', tipo: 'fija', valor: 'San Martín 450' });

      const datos = { nombre: 'x', envio: 'manual', texto: 'x' } as const;
      await expect(b.plantillas.guardar(b.userId, id, datos)).rejects.toThrow('No encontramos');
      await expect(b.plantillas.eliminar(b.userId, id)).rejects.toThrow('No encontramos');
      await expect(b.plantillas.mandarARevision(b.userId, id)).rejects.toThrow('No encontramos');
      await expect(b.plantillas.activar(b.userId, id, true)).rejects.toThrow('No encontramos');
      await expect(b.plantillas.cambiarVariable(b.userId, 'direccion', 'otra')).rejects.toThrow('No encontramos');
      await expect(b.plantillas.eliminarVariable(b.userId, 'direccion')).rejects.toThrow('No encontramos');
      expect((await b.plantillas.configuracion(b.userId)).variables).toEqual([]);
      expect((await a.plantillas.variables(a.userId)).get('direccion')!.valor).toBe('San Martín 450');

      const agenda = await cuenta('agenda');
      await expect(agenda.plantillas.configuracion(agenda.userId)).rejects.toThrow('cuentas de ventas');
      await expect(agenda.plantillas.crear(agenda.userId, datos)).rejects.toThrow('cuentas de ventas');
    });

    it('en Meta el texto queda fijo; rechazada se corrige, vuelve a borrador y va con otro nombre', async () => {
      const { userId, plantillas, estados, nombreMeta, enBase } = await cuenta();
      const { id } = await plantillas.crear(userId, { nombre: 'Aviso', envio: 'manual', texto: 'Aprovechá el descuento.' });
      expect((await plantillas.mandarARevision(userId, id)).estado).toBe('pendiente');
      const primero = await nombreMeta(id);
      expect(primero).toMatch(/^trato_aviso_[0-9a-f]{12}$/);

      const corregida = { nombre: 'Aviso', envio: 'manual', texto: 'Tu pedido está listo.' } as const;
      for (const estado of ['pendiente', 'aprobada', 'sin_verificar']) {
        estados.set(primero, estado);
        await expect(plantillas.guardar(userId, id, corregida)).rejects.toThrow('no se puede cambiar');
        await expect(plantillas.mandarARevision(userId, id)).rejects.toThrow('ya está en Meta');
      }
      // El nombre es sólo para el dueño.
      await plantillas.guardar(userId, id, { ...corregida, nombre: 'Otro', texto: 'Aprovechá el descuento.' });
      expect(await enBase(id)).toMatchObject({ nombre: 'Otro', nombreMeta: primero });

      estados.set(primero, 'rechazada');
      expect((await plantillas.guardar(userId, id, corregida)).estado).toBe('borrador');
      expect(await enBase(id)).toMatchObject({ nombreMeta: null, wabaId: null });
      await plantillas.mandarARevision(userId, id);
      expect(await nombreMeta(id)).not.toBe(primero);
    });

    it('dos pedidos de revisión a la vez la crean una sola vez en Meta', async () => {
      const { userId, plantillas, cloud } = await cuenta();
      const { id } = await plantillas.crear(userId, { nombre: 'Aviso', envio: 'manual', texto: 'Tu pedido está listo.' });
      const resultados = await Promise.allSettled([
        plantillas.mandarARevision(userId, id),
        plantillas.mandarARevision(userId, id),
      ]);
      expect(resultados.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
      expect(cloud.prepararPlantilla).toHaveBeenCalledTimes(1);
    });

    it('un texto inválido no llega a Meta; un rechazo la deja en borrador; la duda la deja fija', async () => {
      const { userId, plantillas, cloud, enBase } = await cuenta();
      const mala = await plantillas.crear(userId, { nombre: 'x', envio: 'manual', texto: 'Hola, {inventada}. Chau.' });
      await expect(plantillas.mandarARevision(userId, mala.id)).rejects.toThrow('no existe');
      expect(cloud.prepararPlantilla).not.toHaveBeenCalled();

      const { id } = await plantillas.crear(userId, { nombre: 'x', envio: 'manual', texto: 'Tu pedido está listo.' });
      cloud.prepararPlantilla.mockRejectedValueOnce(new ErrorDeGraph(400, 100, 'la creación'));
      const rechazo = await plantillas.mandarARevision(userId, id).catch((e: Error) => e);
      expect((rechazo as Error).message).toContain('Meta no aceptó');
      expect((rechazo as Error).message).not.toContain('100');
      expect((await enBase(id)).nombreMeta).toBeNull();

      cloud.prepararPlantilla.mockRejectedValueOnce(new Error('plazo vencido'));
      await expect(plantillas.mandarARevision(userId, id)).rejects.toThrow('no respondió');
      expect((await enBase(id)).nombreMeta).not.toBeNull();
    });

    it('activa una sola para el aviso de pago, aprobada y de esta WABA', async () => {
      const { userId, wabaId, plantillas, sesion, aprobada, estados } = await cuenta();
      const manual = await aprobada('Tu pedido está listo.');
      await expect(plantillas.activar(userId, manual, true)).rejects.toThrow('desde un chat');
      await expect(plantillas.activar(userId, 'trato-pago', true)).rejects.toThrow('todavía no');

      estados.set('payment_received', 'aprobada');
      expect(await plantillas.activar(userId, 'trato-pago', true)).toEqual({ activaPago: 'trato-pago', activaSeguimiento: null });
      const propia = await aprobada('Recibimos {total}. Gracias.', 'pago');
      expect(await plantillas.activar(userId, propia, true)).toEqual({ activaPago: propia, activaSeguimiento: null });
      expect(await plantillas.paraPago(userId, sesion as unknown as SesionCloud)).toMatchObject({ envio: 'pago' });
      // Apagar una que no es la activa no apaga la otra.
      expect(await plantillas.activar(userId, 'trato-pago', false)).toEqual({ activaPago: propia, activaSeguimiento: null });

      // Otra WABA: ni se usa ni se puede activar lo que se verificó en la anterior.
      const otra = { ...sesion, wabaId: `${wabaId}9` } as unknown as SesionCloud;
      expect(await plantillas.paraPago(userId, otra)).toBeNull();
      expect(await plantillas.paraEnviar(userId, propia, otra)).toBeNull();

      await plantillas.eliminar(userId, propia);
      expect((await plantillas.configuracion(userId)).activaPago).toBeNull();
    });

    it('una de Trato descartada no se manda ni se activa, y se puede volver a usar', async () => {
      const { userId, plantillas, sesion, estados } = await cuenta();
      const otra = await cuenta();
      estados.set('payment_received', 'aprobada');
      await plantillas.activar(userId, 'trato-pago', true);

      expect(await plantillas.descartar(userId, 'trato-pago', true)).toEqual({ descartada: true, activaPago: null, activaSeguimiento: null });
      // Dos veces no la repite.
      await plantillas.descartar(userId, 'trato-pago', true);
      expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).plantillasTratoDescartadas).toEqual(['trato-pago']);
      const lista = (await plantillas.configuracion(userId)).plantillas;
      expect(lista.find(({ id }) => id === 'trato-pago')).toMatchObject({ descartada: true });
      expect(lista.find(({ id }) => id === 'trato-retomar')).toMatchObject({ descartada: false });
      expect(await plantillas.paraEnviar(userId, 'trato-pago', sesion as unknown as SesionCloud)).toBeNull();
      await expect(plantillas.activar(userId, 'trato-pago', true)).rejects.toThrow('no usar');
      await expect(plantillas.mandarARevision(userId, 'trato-pago')).rejects.toThrow('no usar');
      // Lo de una cuenta no toca a la otra.
      expect((await otra.plantillas.configuracion(otra.userId)).plantillas.every(({ descartada }) => !descartada)).toBe(true);
      // Sólo las de Trato.
      const propia = await plantillas.crear(userId, { nombre: 'Mía', envio: 'manual', texto: 'Hola.' });
      await expect(plantillas.descartar(userId, propia.id, true)).rejects.toThrow('No encontramos');

      await plantillas.descartar(userId, 'trato-pago', false);
      expect(await plantillas.paraEnviar(userId, 'trato-pago', sesion as unknown as SesionCloud)).toMatchObject({ id: 'trato-pago' });
      expect(await plantillas.activar(userId, 'trato-pago', true)).toEqual({ activaPago: 'trato-pago', activaSeguimiento: null });
    });

    it('personalizar una de Trato crea una propia en borrador y descarta la original', async () => {
      const { userId, plantillas, estados } = await cuenta();
      estados.set('payment_received', 'aprobada');
      await plantillas.activar(userId, 'trato-pago', true);

      const { plantilla, activaPago } = await plantillas.personalizar(userId, 'trato-pago', {
        nombre: 'Pago aprobado ',
        envio: 'pago',
        texto: 'Hola, {nombre}. Recibimos tu pago de {total}.\r\nGracias.',
      });
      expect(plantilla).toMatchObject({
        deTrato: false,
        descartada: false,
        nombre: 'Pago aprobado',
        estado: 'borrador',
        texto: 'Hola, {nombre}. Recibimos tu pago de {total}.\nGracias.',
      });
      // El aviso de pago no sigue con una que el dueño dejó de usar.
      expect(activaPago).toBeNull();
      const lista = (await plantillas.configuracion(userId)).plantillas;
      expect(lista.map(({ id, descartada }) => ({ id, descartada }))).toEqual([
        { id: plantilla.id, descartada: false },
        { id: 'trato-pago', descartada: true },
        { id: 'trato-retomar', descartada: false },
        { id: 'trato-seguimiento', descartada: false },
      ]);
      await expect(plantillas.personalizar(userId, plantilla.id, { nombre: 'x', envio: 'manual', texto: 'y' })).rejects.toThrow(
        'No encontramos',
      );
    });

    it('las variables no se repiten, no pisan las de Trato y en uso no se borran', async () => {
      const { userId, plantillas } = await cuenta();
      const nueva = { etiqueta: 'Punto de retiro', tipo: 'fija', valor: ' San Martín\n450 ' } as const;
      expect(await plantillas.crearVariable(userId, nueva)).toMatchObject({ clave: 'punto_de_retiro', valor: 'San Martín 450' });
      await expect(plantillas.crearVariable(userId, { ...nueva, etiqueta: 'PUNTO de retiro' })).rejects.toThrow('Ya hay');
      await expect(plantillas.crearVariable(userId, { ...nueva, etiqueta: 'Nombre' })).rejects.toThrow('Ya hay');
      await expect(plantillas.crearVariable(userId, { ...nueva, etiqueta: '¿?' })).rejects.toThrow('letras o números');
      await expect(plantillas.cambiarVariable(userId, 'punto_de_retiro', ' \n ')).rejects.toThrow('vacía');

      const { id } = await plantillas.crear(userId, { nombre: 'x', envio: 'manual', texto: 'Pasá por {punto_de_retiro} hoy.' });
      await expect(plantillas.eliminarVariable(userId, 'punto_de_retiro')).rejects.toThrow('en uso');
      await plantillas.eliminar(userId, id);
      await plantillas.eliminarVariable(userId, 'punto_de_retiro');
      expect((await plantillas.variables(userId)).size).toBe(0);
    });
  });

  describe('EnviosPlantilla', () => {
    async function lista() {
      const c = await cuenta();
      await c.plantillas.crearVariable(c.userId, { etiqueta: 'Local', tipo: 'fija', valor: 'San Martín 450' });
      await c.plantillas.crearVariable(c.userId, { etiqueta: 'Día', tipo: 'enviar', valor: 'el jueves' });
      const id = await c.aprobada('Hola, {nombre}. Pasá {dia} por {local}. ¡Gracias!');
      const pedido = (valores: Record<string, unknown> = { dia: 'el viernes' }, clave: string = randomUUID()) => ({
        plantillaId: id,
        valores,
        clave,
      });
      const antes = vi.fn().mockResolvedValue(undefined);
      const mensajes = () => prisma.message.findMany({ where: { conversationId: c.chat.id } });
      const filas = () => prisma.envioPlantilla.findMany({ where: { conversationId: c.chat.id } });
      return { ...c, id, pedido, antes, mensajes, filas };
    }

    it('completa cada variable y lo guarda como un mensaje del dueño', async () => {
      const { envios, userId, chat, pedido, antes, sesion, filas } = await lista();
      const mensaje = await envios.enviar(userId, chat, pedido(), antes);
      expect(mensaje.content).toEqual({
        content: 'Hola, Sofía. Pasá el viernes por San Martín 450. ¡Gracias!',
        humano: true,
      });
      expect(antes).toHaveBeenCalledTimes(1);
      expect(sesion.enviarConId).toHaveBeenCalledTimes(1);
      const [fila] = await filas();
      expect(fila).toMatchObject({ estado: 'aceptado', idExternoHash: expect.stringMatching(/^[0-9a-f]{64}$/) });
      for (const privado of ['Sofía', 'viernes', 'wamid']) expect(JSON.stringify(fila)).not.toContain(privado);
    });

    it('lo escrito vale sólo para ese envío y nunca para las de Trato', async () => {
      const { envios, plantillas, userId, chat, pedido, antes } = await lista();
      const mensaje = await envios.enviar(
        userId,
        chat,
        pedido({ dia: 'hoy', local: 'Belgrano 10', nombre: 'Impostor', otra: 'x' }),
        antes,
      );
      expect(mensaje.content).toMatchObject({ content: 'Hola, Sofía. Pasá hoy por Belgrano 10. ¡Gracias!' });
      expect((await plantillas.variables(userId)).get('local')!.valor).toBe('San Martín 450');
    });

    it('sin lo que se escribe al enviar, o con algo inválido, no manda ni toma el chat', async () => {
      const { envios, userId, chat, pedido, antes, sesion, filas } = await lista();
      for (const valores of [{}, { dia: ' \n ' }, { dia: 5 }, { dia: 'a'.repeat(121) }, { dia: ['x'] }]) {
        await expect(envios.enviar(userId, chat, pedido(valores), antes)).rejects.toThrow('«Día»');
      }
      expect(antes).not.toHaveBeenCalled();
      expect(sesion.enviarConId).not.toHaveBeenCalled();
      expect(await filas()).toEqual([]);
    });

    it('sólo manda las manuales aprobadas, por la API oficial', async () => {
      const { envios, plantillas, userId, chat, pedido, antes, sesion, estados, nombreMeta, id, canal } = await lista();
      estados.set('payment_received', 'aprobada');
      await expect(envios.enviar(userId, chat, { ...pedido(), plantillaId: 'trato-pago' }, antes)).rejects.toThrow('no se puede');
      await expect(envios.enviar(userId, chat, { ...pedido(), plantillaId: 'nada' }, antes)).rejects.toThrow('no se puede');
      estados.set('trato_follow_up_v1', 'aprobada');
      await plantillas.descartar(userId, 'trato-retomar', true);
      await expect(envios.enviar(userId, chat, { ...pedido(), plantillaId: 'trato-retomar' }, antes)).rejects.toThrow('no se puede');
      for (const estado of ['pendiente', 'pausada', 'otra_categoria', 'incompatible']) {
        estados.set(await nombreMeta(id), estado);
        await expect(envios.enviar(userId, chat, pedido(), antes)).rejects.toThrow('ya no deja usar');
      }
      sesion.estadoPlantilla.mockRejectedValueOnce(new Error('corte'));
      await expect(envios.enviar(userId, chat, pedido(), antes)).rejects.toThrow('No pudimos confirmar');
      canal.proveedor = 'baileys';
      await expect(envios.enviar(userId, chat, pedido(), antes)).rejects.toThrow('API oficial');
      expect(await envios.ventana(userId, chat.remoteJid)).toBeNull();
      expect(sesion.enviarConId).not.toHaveBeenCalled();
    });

    it('con la misma llave sale una sola vez, aunque se pida a la vez', async () => {
      const { envios, userId, chat, pedido, antes, sesion, mensajes } = await lista();
      const mismo = pedido();
      await Promise.allSettled([
        envios.enviar(userId, chat, mismo, antes),
        envios.enviar(userId, chat, mismo, antes),
      ]);
      expect(sesion.enviarConId).toHaveBeenCalledTimes(1);
      const [guardado] = await mensajes();
      expect((await envios.previo(chat, mismo.clave))!.id).toBe(guardado!.id);
      expect((await envios.enviar(userId, chat, mismo, antes)).id).toBe(guardado!.id);
      expect(sesion.enviarConId).toHaveBeenCalledTimes(1);
      expect(await mensajes()).toHaveLength(1);
    });

    it('un rechazo seguro se puede reintentar; una duda, no', async () => {
      const { envios, userId, chat, pedido, antes, sesion, mensajes, filas } = await lista();
      const mismo = pedido();
      sesion.enviarConId.mockRejectedValueOnce(new ErrorDeGraph(400, 131042, 'el envío'));
      await expect(envios.enviar(userId, chat, mismo, antes)).rejects.toThrow('medio de pago');
      expect(await filas()).toEqual([]);
      await envios.enviar(userId, chat, mismo, antes);
      expect(sesion.enviarConId).toHaveBeenCalledTimes(2);

      const dudoso = pedido();
      sesion.enviarConId.mockRejectedValueOnce(new TypeError('fetch failed'));
      await expect(envios.enviar(userId, chat, dudoso, antes)).rejects.toThrow('no confirmó');
      await expect(envios.previo(chat, dudoso.clave)).rejects.toThrow('no confirmó');
      await expect(envios.enviar(userId, chat, dudoso, antes)).rejects.toThrow('no confirmó');
      expect(sesion.enviarConId).toHaveBeenCalledTimes(3);
      expect(await mensajes()).toHaveLength(1);
    });

    it('si Meta después no la entrega, la saca del chat y avisa una sola vez', async () => {
      const { envios, userId, chat, pedido, antes, sesion, mensajes, notificaciones } = await lista();
      sesion.enviarConId.mockResolvedValueOnce(`wamid.${chat.id}`);
      const mismo = pedido();
      await envios.enviar(userId, chat, mismo, antes);
      const evento = {
        tipo: 'estado',
        phoneNumberId: '1',
        id: `wamid.${chat.id}`,
        estado: 'fallido',
        codigo: 131042,
      } as const;

      await envios.registrarEstado('otra-cuenta', evento);
      expect(await mensajes()).toHaveLength(1);
      await envios.registrarEstado(userId, evento);
      await envios.registrarEstado(userId, evento);
      expect(await mensajes()).toEqual([]);
      expect(notificaciones.avisar).toHaveBeenCalledExactlyOnceWith(
        userId,
        expect.objectContaining({ tipo: 'plantilla_no_entregada' }),
      );
      expect(JSON.stringify(notificaciones.avisar.mock.calls)).not.toContain('Sofía');
      await expect(envios.previo(chat, mismo.clave)).rejects.toThrow('no pudo entregar');
    });
  });
});
