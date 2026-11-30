import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AvisoDePago, NotificacionesService } from '../../notificaciones/notificaciones.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { CanalesWhatsapp } from '../proveedor/canales.service.js';
import type { WhatsappService } from '../whatsapp.service.js';
import { AvisosDePago } from './avisos-de-pago.service.js';
import { SinDestinatario, type CloudProveedor } from './cloud.proveedor.js';
import { ErrorDeGraph } from './graph.client.js';
import { PLANTILLAS_DE_TRATO, type VariablePropia } from './plantillas.rules.js';
import { PlantillasWhatsapp, type PlantillaParaEnviar } from './plantillas.service.js';
import type { EstadoDeEnvio } from './webhook.js';

const TELEFONO = '5491122334455';
const AVISO: AvisoDePago = {
  userId: 'user-1',
  ventaId: 'venta-1',
  remoteJid: `${TELEFONO}@s.whatsapp.net`,
  texto: 'Mensaje propio del dueño para Juan',
  nombreCliente: 'Juan Pérez',
  totalCentavos: 1_600_000,
  moneda: 'ARS',
};

type Fila = { ventaId: string; userId: string; estado: string; medio?: string | null; motivo?: string | null; idExternoHash?: string };

/** Una tabla `AvisoPago` en memoria, con la unicidad y los filtros que usa el servicio. */
function crear() {
  const filas = new Map<string, Fila>();
  const coincide = (fila: Fila, where: Partial<Fila>) =>
    (Object.keys(where) as (keyof Fila)[]).every((campo) => fila[campo] === where[campo]);
  const prisma = {
    avisoPago: {
      createMany: vi.fn(async ({ data }: { data: { ventaId: string; userId: string }[] }) => {
        const [nueva] = data;
        if (filas.has(nueva!.ventaId)) return { count: 0 };
        filas.set(nueva!.ventaId, { ...nueva!, estado: 'enviando' });
        return { count: 1 };
      }),
      update: vi.fn(async ({ where, data }: { where: { ventaId: string }; data: Partial<Fila> }) =>
        Object.assign(filas.get(where.ventaId)!, data),
      ),
      updateMany: vi.fn(async ({ where, data }: { where: Partial<Fila>; data: Partial<Fila> }) => {
        const elegidas = [...filas.values()].filter((fila) => coincide(fila, where));
        for (const fila of elegidas) Object.assign(fila, data);
        return { count: elegidas.length };
      }),
      findUnique: vi.fn(async ({ where }: { where: Partial<Fila> }) =>
        [...filas.values()].find((fila) => coincide(fila, where)) ?? null,
      ),
      findMany: vi.fn().mockResolvedValue([]),
    },
    itemVenta: { findMany: vi.fn().mockResolvedValue([]) },
    conversation: { findUnique: vi.fn().mockResolvedValue({ id: 'conv-1' }) },
    message: { create: vi.fn().mockResolvedValue({}), deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
  };
  const canal = { proveedor: 'cloud', automatizacionPausada: false, generacion: 3, fallo: null };
  const canales = { estado: vi.fn(async () => canal), vigente: vi.fn().mockReturnValue(true) };
  const whatsapp = { enviarAlCliente: vi.fn().mockResolvedValue(true) };
  const sesion = {
    userId: 'user-1',
    wabaId: '111',
    vigente: vi.fn().mockReturnValue(true),
    ventanaAbierta: vi.fn().mockResolvedValue(false),
    estadoPlantilla: vi.fn().mockResolvedValue('aprobada'),
    enviarConId: vi.fn().mockResolvedValue('wamid.1'),
  };
  const cloud = {
    sesionVinculada: vi.fn().mockReturnValue(sesion),
    escucharEstados: vi.fn(),
    prepararPlantilla: vi.fn(),
  };
  const notificaciones = { usarCanalDePago: vi.fn(), avisar: vi.fn().mockResolvedValue(null) };
  // La consulta a Meta es la de verdad; lo que sale de la base, no.
  const plantillas = new PlantillasWhatsapp(prisma as unknown as PrismaService, cloud as unknown as CloudProveedor);
  const paraPago = vi
    .spyOn(plantillas, 'paraPago')
    .mockResolvedValue(PLANTILLAS_DE_TRATO[0] as PlantillaParaEnviar | null);
  vi.spyOn(plantillas, 'negocio').mockResolvedValue('Almacén Sur');
  const variables = vi.spyOn(plantillas, 'variables').mockResolvedValue(new Map<string, VariablePropia>());
  const servicio = new AvisosDePago(
    prisma as unknown as PrismaService,
    canales as unknown as CanalesWhatsapp,
    whatsapp as unknown as WhatsappService,
    cloud as unknown as CloudProveedor,
    plantillas,
    notificaciones as unknown as NotificacionesService,
  );
  return { servicio, filas, prisma, canal, canales, whatsapp, sesion, cloud, notificaciones, paraPago, variables };
}

function estado(extra: Partial<EstadoDeEnvio> = {}): EstadoDeEnvio {
  return { tipo: 'estado', phoneNumberId: '222', id: 'wamid.1', estado: 'fallido', codigo: 131042, ...extra };
}

const logs: string[] = [];
beforeEach(() => {
  logs.length = 0;
  for (const nivel of ['warn', 'error'] as const) {
    vi.spyOn(Logger.prototype, nivel).mockImplementation((mensaje: unknown) => void logs.push(String(mensaje)));
  }
});
afterEach(() => vi.restoreAllMocks());

describe('AvisosDePago.enviar', () => {
  it('por Baileys sale como siempre, sin tocar nada de la API oficial', async () => {
    const { servicio, canal, whatsapp, cloud, prisma, notificaciones } = crear();
    canal.proveedor = 'baileys';
    expect(await servicio.enviar(AVISO)).toBe(true);
    expect(whatsapp.enviarAlCliente).toHaveBeenCalledExactlyOnceWith('user-1', AVISO.remoteJid, AVISO.texto);

    whatsapp.enviarAlCliente.mockResolvedValue(false);
    expect(await servicio.enviar(AVISO)).toBe(false);
    expect(cloud.sesionVinculada).not.toHaveBeenCalled();
    expect(prisma.avisoPago.createMany).not.toHaveBeenCalled();
    expect(notificaciones.avisar).not.toHaveBeenCalled();
  });

  it('con la ventana abierta manda el texto del dueño y no mira la plantilla', async () => {
    const { servicio, sesion, filas, prisma } = crear();
    sesion.ventanaAbierta.mockResolvedValue(true);
    expect(await servicio.enviar(AVISO)).toBe(true);

    expect(sesion.enviarConId).toHaveBeenCalledExactlyOnceWith(AVISO.remoteJid, { texto: AVISO.texto });
    expect(sesion.estadoPlantilla).not.toHaveBeenCalled();
    expect(filas.get('venta-1')).toMatchObject({ estado: 'aceptado', medio: 'texto' });
    expect(prisma.message.create).toHaveBeenCalledWith({
      data: {
        conversationId: 'conv-1',
        role: 'assistant',
        content: { content: AVISO.texto },
        clave: 'aviso-pago:venta-1',
      },
    });
  });

  it('con la ventana cerrada manda la plantilla y guarda lo que lee el cliente', async () => {
    const { servicio, sesion, filas, prisma } = crear();
    expect(await servicio.enviar(AVISO)).toBe(true);

    expect(sesion.enviarConId).toHaveBeenCalledExactlyOnceWith(AVISO.remoteJid, {
      plantilla: expect.objectContaining({ name: 'payment_received', language: { code: 'es_AR' } }),
    });
    expect(filas.get('venta-1')).toMatchObject({ estado: 'aceptado', medio: 'plantilla' });
    expect(prisma.message.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        content: { content: 'Hola, Juan. Tu pago de $ 16.000 fue aprobado.\nGracias por tu compra.' },
      }),
    });
  });

  it.each(['pendiente', 'rechazada', 'pausada', 'deshabilitada', 'no_existe', 'otra_categoria', 'incompatible', 'no_disponible'])(
    'con la plantilla %s no manda nada, lo registra y le avisa al dueño',
    async (plantilla) => {
      const { servicio, sesion, filas, prisma, notificaciones } = crear();
      sesion.estadoPlantilla.mockResolvedValue(plantilla);
      expect(await servicio.enviar(AVISO)).toBe(false);

      expect(sesion.enviarConId).not.toHaveBeenCalled();
      expect(prisma.message.create).not.toHaveBeenCalled();
      expect(filas.get('venta-1')).toMatchObject({ estado: 'no_enviado', motivo: `plantilla_${plantilla}` });
      expect(notificaciones.avisar).toHaveBeenCalledExactlyOnceWith(
        'user-1',
        expect.objectContaining({ tipo: 'aviso_pago_no_enviado', enlace: '/plantillas' }),
      );
    },
  );

  it('si el dueño no la activó, ni consulta la plantilla', async () => {
    const { servicio, sesion, filas, paraPago } = crear();
    paraPago.mockResolvedValue(null);
    expect(await servicio.enviar(AVISO)).toBe(false);
    expect(sesion.estadoPlantilla).not.toHaveBeenCalled();
    expect(sesion.enviarConId).not.toHaveBeenCalled();
    expect(filas.get('venta-1')).toMatchObject({ motivo: 'plantilla_sin_activar' });
  });

  it('con una propia completa los datos del pedido, el negocio y los valores fijos', async () => {
    const { servicio, sesion, prisma, paraPago, variables } = crear();
    paraPago.mockResolvedValue({
      nombre: 'Mi aviso',
      envio: 'pago',
      nombreMeta: 'trato_mi_aviso_1',
      texto: 'Hola, {nombre}. {negocio} recibió {total} por {detalle}. Retiralo en {direccion}. ¡Gracias!',
    });
    prisma.itemVenta.findMany.mockResolvedValue([{ cantidad: 2, nombreProducto: 'Yerba', subtotalCentavos: 1_600_000 }]);
    variables.mockResolvedValue(
      new Map([['direccion', { clave: 'direccion', etiqueta: 'Dirección', tipo: 'fija', valor: 'San Martín 450' }]]),
    );
    expect(await servicio.enviar(AVISO)).toBe(true);
    expect(prisma.itemVenta.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ventaId: 'venta-1', venta: { userId: 'user-1' } } }),
    );
    const guardado = prisma.message.create.mock.calls[0]![0] as { data: { content: { content: string } } };
    expect(guardado.data.content.content.replace(/\s/g, ' ')).toBe(
      'Hola, Juan. Almacén Sur recibió $ 16.000 por 2 × Yerba ($ 16.000). Retiralo en San Martín 450. ¡Gracias!',
    );
    expect(sesion.enviarConId.mock.calls[0]![1].plantilla.name).toBe('trato_mi_aviso_1');
  });

  it('nunca manda el ejemplo de una variable que se escribe al enviar', async () => {
    const { servicio, sesion, filas, paraPago, variables } = crear();
    paraPago.mockResolvedValue({ nombre: 'x', envio: 'pago', nombreMeta: 'x', texto: 'Te esperamos {dia} en el local.' });
    variables.mockResolvedValue(new Map([['dia', { clave: 'dia', etiqueta: 'Día', tipo: 'enviar', valor: 'el jueves' }]]));
    expect(await servicio.enviar(AVISO)).toBe(false);
    expect(sesion.enviarConId).not.toHaveBeenCalled();
    expect(filas.get('venta-1')).toMatchObject({ estado: 'no_enviado', motivo: 'sin_datos' });
  });

  it('si no se puede consultar la plantilla o falta el importe, no la manda', async () => {
    const sinMeta = crear();
    sinMeta.sesion.estadoPlantilla.mockRejectedValue(new Error(`falló con ${TELEFONO}`));
    expect(await sinMeta.servicio.enviar(AVISO)).toBe(false);
    expect(sinMeta.filas.get('venta-1')).toMatchObject({ motivo: 'plantilla_sin_verificar' });

    const sinImporte = crear();
    expect(await sinImporte.servicio.enviar({ ...AVISO, totalCentavos: null })).toBe(false);
    expect(sinImporte.filas.get('venta-1')).toMatchObject({ motivo: 'sin_importe' });
    expect(sinImporte.sesion.enviarConId).not.toHaveBeenCalled();
  });

  it('no manda nada en pausa, sin conexión o si el canal cambió mientras consultaba', async () => {
    const pausado = crear();
    pausado.canal.automatizacionPausada = true;
    await pausado.servicio.enviar(AVISO);
    expect(pausado.filas.get('venta-1')).toMatchObject({ motivo: 'automatizacion_pausada' });

    const desconectado = crear();
    desconectado.cloud.sesionVinculada.mockReturnValue(null);
    await desconectado.servicio.enviar(AVISO);
    expect(desconectado.filas.get('venta-1')).toMatchObject({ motivo: 'sin_conexion' });

    const cambiado = crear();
    cambiado.canales.vigente.mockReturnValue(false);
    await cambiado.servicio.enviar(AVISO);
    expect(cambiado.canales.vigente).toHaveBeenCalledWith('user-1', 'cloud', 3);
    expect(cambiado.filas.get('venta-1')).toMatchObject({ motivo: 'canal_cambiado' });

    const reemplazado = crear();
    reemplazado.sesion.vigente.mockReturnValue(false);
    await reemplazado.servicio.enviar(AVISO);
    expect(reemplazado.filas.get('venta-1')).toMatchObject({ motivo: 'canal_cambiado' });

    for (const { sesion } of [pausado, desconectado, cambiado, reemplazado]) {
      expect(sesion.enviarConId).not.toHaveBeenCalled();
    }
  });

  it('repetido, en paralelo o después de fallar, llama a Meta una sola vez', async () => {
    const { servicio, sesion } = crear();
    const resultados = await Promise.all([servicio.enviar(AVISO), servicio.enviar(AVISO)]);
    expect(resultados.sort()).toEqual([false, true]);
    await servicio.enviar(AVISO);
    expect(sesion.enviarConId).toHaveBeenCalledTimes(1);

    const conCorte = crear();
    conCorte.sesion.enviarConId.mockRejectedValue(new TypeError('fetch failed'));
    await conCorte.servicio.enviar(AVISO);
    await conCorte.servicio.enviar(AVISO);
    expect(conCorte.sesion.enviarConId).toHaveBeenCalledTimes(1);
  });

  it('si no puede reservar el aviso en la base, no manda nada', async () => {
    const { servicio, prisma, sesion } = crear();
    prisma.avisoPago.createMany.mockRejectedValue(new Error('base caída'));
    await expect(servicio.enviar(AVISO)).rejects.toThrow();
    expect(sesion.enviarConId).not.toHaveBeenCalled();
  });

  it('si Meta rechaza el texto porque la ventana cerró, sigue con la plantilla', async () => {
    const { servicio, sesion, filas } = crear();
    sesion.ventanaAbierta.mockResolvedValue(true);
    sesion.enviarConId.mockRejectedValueOnce(new ErrorDeGraph(400, 131047, 'el envío'));
    expect(await servicio.enviar(AVISO)).toBe(true);
    expect(sesion.enviarConId.mock.calls.map(([, contenido]) => Object.keys(contenido as object)[0])).toEqual([
      'texto',
      'plantilla',
    ]);
    expect(filas.get('venta-1')).toMatchObject({ estado: 'aceptado', medio: 'plantilla' });
  });

  it('ante un resultado dudoso del texto no prueba con la plantilla', async () => {
    const { servicio, sesion, filas } = crear();
    sesion.ventanaAbierta.mockResolvedValue(true);
    sesion.enviarConId.mockRejectedValue(new ErrorDeGraph(500, 131047, 'el envío'));
    expect(await servicio.enviar(AVISO)).toBe(false);
    expect(sesion.enviarConId).toHaveBeenCalledTimes(1);
    expect(filas.get('venta-1')).toMatchObject({ estado: 'incierto', motivo: 'sin_respuesta' });
  });

  it.each([
    ['un rechazo por la facturación', new ErrorDeGraph(400, 131042, 'el envío'), 'no_enviado', 'pago_en_meta'],
    ['una plantilla pausada recién', new ErrorDeGraph(400, 132015, 'el envío'), 'no_enviado', 'plantilla_pausada'],
    ['un token vencido', new ErrorDeGraph(401, 190, 'el envío'), 'no_enviado', 'volver_a_vincular'],
    ['un chat sin número', new SinDestinatario(), 'no_enviado', 'sin_numero'],
    ['un error de Meta', new ErrorDeGraph(503, null, 'el envío'), 'incierto', 'sin_respuesta'],
    ['un plazo vencido', new DOMException('vencido', 'TimeoutError'), 'incierto', 'sin_respuesta'],
  ])('clasifica %s', async (_caso, error, estadoEsperado, motivo) => {
    const { servicio, sesion, filas, prisma } = crear();
    sesion.enviarConId.mockRejectedValue(error);
    expect(await servicio.enviar(AVISO)).toBe(false);
    expect(filas.get('venta-1')).toMatchObject({ estado: estadoEsperado, motivo });
    expect(prisma.message.create).not.toHaveBeenCalled();
  });

  it('un 200 sin id queda incierto', async () => {
    const { servicio, sesion, filas } = crear();
    sesion.enviarConId.mockResolvedValue(null);
    expect(await servicio.enviar(AVISO)).toBe(false);
    expect(filas.get('venta-1')).toMatchObject({ estado: 'incierto' });
  });

  it('ni la base, ni los logs, ni el aviso al dueño llevan datos del cliente o errores crudos', async () => {
    const { servicio, sesion, filas, notificaciones } = crear();
    sesion.enviarConId.mockRejectedValue(new Error(`No se pudo mandar a ${TELEFONO}: Juan`));
    await servicio.enviar(AVISO);
    const todo = JSON.stringify([...filas.values(), logs, notificaciones.avisar.mock.calls]);
    expect(logs.length).toBeGreaterThan(0);
    for (const privado of [TELEFONO, 'Juan', '16.000', 'No se pudo mandar a']) expect(todo).not.toContain(privado);
  });

  it('del id del mensaje guarda sólo una huella', async () => {
    const { servicio, filas } = crear();
    await servicio.enviar(AVISO);
    expect(filas.get('venta-1')!.idExternoHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify([...filas.values()])).not.toContain('wamid');
  });
});

describe('AvisosDePago.registrarEstado', () => {
  it('un fallo posterior lo marca, lo saca del chat y le avisa al dueño una sola vez', async () => {
    const { servicio, filas, prisma, notificaciones } = crear();
    await servicio.enviar(AVISO);
    await servicio.registrarEstado('user-1', estado());
    await servicio.registrarEstado('user-1', estado());

    expect(filas.get('venta-1')).toMatchObject({ estado: 'fallido', motivo: 'pago_en_meta' });
    expect(prisma.message.deleteMany).toHaveBeenCalledExactlyOnceWith({
      where: { conversation: { userId: 'user-1' }, clave: 'aviso-pago:venta-1' },
    });
    expect(notificaciones.avisar).toHaveBeenCalledTimes(1);
  });

  it('una vez entregado, un fallo atrasado no lo cambia', async () => {
    const { servicio, filas, notificaciones } = crear();
    await servicio.enviar(AVISO);
    await servicio.registrarEstado('user-1', estado({ estado: 'entregado', codigo: null }));
    await servicio.registrarEstado('user-1', estado());
    expect(filas.get('venta-1')).toMatchObject({ estado: 'entregado', motivo: null });
    expect(notificaciones.avisar).not.toHaveBeenCalled();
  });

  it('no toca el aviso de otra cuenta ni reacciona a otros mensajes', async () => {
    const { servicio, filas, notificaciones } = crear();
    await servicio.enviar(AVISO);
    await servicio.registrarEstado('otra', estado());
    await servicio.registrarEstado('user-1', estado({ id: 'wamid.otro' }));
    expect(filas.get('venta-1')).toMatchObject({ estado: 'aceptado' });
    expect(notificaciones.avisar).not.toHaveBeenCalled();
  });

  it('si el estado llega antes que la respuesta de Meta, espera y no se pierde', async () => {
    const { servicio, sesion, filas, prisma } = crear();
    let responder!: (id: string) => void;
    sesion.enviarConId.mockReturnValue(new Promise<string>((resolve) => (responder = resolve)));
    const envio = servicio.enviar(AVISO);
    await vi.waitFor(() => expect(sesion.enviarConId).toHaveBeenCalled());
    const registro = servicio.registrarEstado('user-1', estado());
    responder('wamid.1');
    await Promise.all([envio, registro]);

    expect(filas.get('venta-1')).toMatchObject({ estado: 'fallido' });
    // Se sacó después de haberlo guardado.
    expect(prisma.message.deleteMany.mock.invocationCallOrder[0]!).toBeGreaterThan(
      prisma.message.create.mock.invocationCallOrder[0]!,
    );
  });
});

describe('AvisosDePago.onModuleInit', () => {
  it('se registra y deja inciertos, sin reenviar, los que quedaron a mitad de camino', async () => {
    const { servicio, filas, prisma, sesion, notificaciones, cloud } = crear();
    filas.set('venta-9', { ventaId: 'venta-9', userId: 'user-1', estado: 'enviando' });
    prisma.avisoPago.findMany.mockResolvedValue([{ ventaId: 'venta-9', userId: 'user-1' }]);
    servicio.onModuleInit();

    await vi.waitFor(() => expect(notificaciones.avisar).toHaveBeenCalledTimes(1));
    expect(filas.get('venta-9')).toMatchObject({ estado: 'incierto', motivo: 'reinicio' });
    expect(sesion.enviarConId).not.toHaveBeenCalled();
    expect(notificaciones.usarCanalDePago).toHaveBeenCalled();
    expect(cloud.escucharEstados).toHaveBeenCalled();
    // Arrancar nunca crea plantillas en Meta.
    expect(cloud.prepararPlantilla).not.toHaveBeenCalled();
  });
});
