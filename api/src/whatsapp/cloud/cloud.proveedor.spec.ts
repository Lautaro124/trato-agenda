import { BadRequestException, ConflictException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decryptToken } from '../../auth/token-crypto.js';
import type { Env } from '../../config/env.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { EntranteCanal, ReceptorCanal } from '../proveedor/proveedor.js';
import { CloudProveedor, type AltaCloud } from './cloud.proveedor.js';
import { ErrorDeGraph, type GraphClient } from './graph.client.js';
import { PLANTILLA_PAGO, VENTANA_MS } from './plantilla-pago.js';

const CLAVE = 'b'.repeat(64);
const ALTA: AltaCloud = { codigo: 'codigo', wabaId: '111', phoneNumberId: '222', coexistencia: true };

function crear(opciones: { prueba?: Env['whatsappPrueba']; filas?: unknown[]; dueno?: { id: string } | null; ocupado?: { userId: string } | null; conversaciones?: unknown[]; automatica?: boolean } = {}) {
  const prisma = {
    cuentaWhatsappCloud: {
      findMany: vi.fn().mockResolvedValue(opciones.filas ?? []),
      findUnique: vi.fn().mockResolvedValue(opciones.ocupado ?? null),
      upsert: vi.fn().mockReturnValue('upsert'),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      count: vi.fn().mockResolvedValue(0),
    },
    user: {
      findUnique: vi.fn().mockResolvedValue(opciones.dueno ?? null),
      update: vi.fn().mockReturnValue('update'),
    },
    conversation: {
      findMany: vi.fn().mockResolvedValue(opciones.conversaciones ?? []),
      findUnique: vi.fn().mockResolvedValue({ telefono: '5491100000000' }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    message: { findFirst: vi.fn().mockResolvedValue(null) },
    $transaction: vi.fn().mockResolvedValue([]),
  } as unknown as PrismaService;
  const valores: Partial<Env> = {
    whatsappPrueba: opciones.prueba ?? null,
    TOKEN_ENCRYPTION_KEY: CLAVE,
    META_PLANTILLA_PAGO_AUTOMATICA: opciones.automatica ?? false,
  };
  const config = { get: (clave: keyof Env) => valores[clave] } as unknown as ConfigService<Env, true>;
  const graph = {
    configurado: true,
    canjearCodigo: vi.fn().mockResolvedValue('token-del-comercio'),
    numerosDeWaba: vi.fn().mockResolvedValue([{ id: '222', telefono: '+54 9 11 2233-4455' }]),
    registrar: vi.fn().mockResolvedValue(undefined),
    suscribir: vi.fn().mockResolvedValue(undefined),
    desuscribir: vi.fn().mockResolvedValue(undefined),
    enviar: vi.fn().mockResolvedValue('wamid.salida'),
    subirImagen: vi.fn().mockResolvedValue('999'),
    subirMedia: vi.fn().mockResolvedValue('888'),
    urlDeMedia: vi.fn(),
    descargar: vi.fn(),
    buscarPlantilla: vi.fn().mockResolvedValue(null),
    crearPlantilla: vi.fn().mockResolvedValue({ estado: 'PENDING', categoria: 'UTILITY' }),
  };
  const receptor = {
    recibir: vi.fn().mockResolvedValue(undefined),
    clienteEscribiendo: vi.fn(),
    sesionCerrada: vi.fn(),
    fallo: vi.fn(),
  } satisfies ReceptorCanal;
  const cloud = new CloudProveedor(prisma, config, graph as unknown as GraphClient);
  cloud.escuchar(receptor);
  return { cloud, prisma, graph, receptor };
}

async function conectado() {
  const contexto = crear();
  await contexto.cloud.conectar('user-1', ALTA);
  return contexto;
}

function webhookDeTexto(de = '5491122334455', phoneNumberId = '222') {
  return [
    {
      tipo: 'mensaje' as const,
      phoneNumberId,
      de,
      id: 'wamid.1',
      enviadoEn: 1,
      contenido: { tipo: 'texto' as const, texto: 'Hola' },
      anuncio: null,
    },
  ];
}

describe('WhatsApp exclusivo de develop', () => {
  const prueba = { email: 'dev@trato.local', permitido: '5491100001111', phoneNumberId: '222', wabaId: '111', token: 'de-prueba' };
  const dueno = { id: 'user-1' };

  it('atiende sólo al celular permitido y no toca las vinculaciones guardadas', async () => {
    const { cloud, prisma, graph, receptor } = crear({ prueba, dueno });
    await cloud.onModuleInit();
    expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { email: prueba.email }, select: { id: true } });
    expect(prisma.cuentaWhatsappCloud.findMany).not.toHaveBeenCalled();
    expect(graph.numerosDeWaba).toHaveBeenCalledWith('111', 'de-prueba');
    expect(cloud.sesionVinculada('user-2')).toBeNull();
    await cloud.recibirWebhook([...webhookDeTexto(), ...webhookDeTexto(prueba.permitido, '333')]);
    expect(prisma.conversation.findMany).not.toHaveBeenCalled();
    expect(receptor.recibir).not.toHaveBeenCalled();
    await cloud.recibirWebhook(webhookDeTexto('541100001111'));
    expect(receptor.recibir).toHaveBeenCalledOnce();
    const sesion = cloud.sesionVinculada(dueno.id)!;
    await expect(sesion.enviar('5491122334455@s.whatsapp.net', { imagen: Buffer.from('x') })).rejects.toThrow(/fuera/);
    await expect(sesion.enviarConId('123@lid', { plantilla: { name: 'ejemplo' } })).rejects.toThrow(/fuera/);
    expect(graph.subirImagen).not.toHaveBeenCalled();
    expect(graph.enviar).not.toHaveBeenCalled();
    await sesion.enviar('541100001111@s.whatsapp.net', { texto: 'Hola' });
    expect(graph.enviar).toHaveBeenCalledWith('222', 'de-prueba', expect.objectContaining({ to: '541100001111' }));
    await expect(cloud.conectar(dueno.id, ALTA)).rejects.toThrow(ConflictException);
    await cloud.unlink(dueno.id);
    expect(graph.desuscribir).not.toHaveBeenCalled();
    expect(prisma.cuentaWhatsappCloud.deleteMany).not.toHaveBeenCalled();
    expect(prisma.cuentaWhatsappCloud.upsert).not.toHaveBeenCalled();
  });

  it('ante 131030 en pruebas reintenta sólo el mismo móvil del 11 con el formato del panel, sin volver a subir la foto', async () => {
    const { cloud, graph } = crear({ prueba, dueno });
    await cloud.onModuleInit();
    graph.enviar.mockRejectedValueOnce(new ErrorDeGraph(400, 131030, 'envío'));
    const sesion = cloud.sesionVinculada(dueno.id)!;
    const id = await sesion.enviarConId('5491100001111@s.whatsapp.net', { imagen: Buffer.from('foto') });
    expect(id).toBe('wamid.salida');
    expect(graph.subirImagen).toHaveBeenCalledOnce();
    expect(graph.enviar.mock.calls.map((c) => c[2].to)).toEqual(['5491100001111', '54111500001111']);
  });

  it('un documento del panel sube el archivo con su tipo y sale con nombre y pie', async () => {
    const { cloud, graph } = crear({ prueba, dueno });
    await cloud.onModuleInit();
    const documento = Buffer.from('%PDF-1.7');
    await cloud.sesionVinculada(dueno.id)!.enviar('5491100001111@s.whatsapp.net', {
      documento,
      mime: 'application/pdf',
      nombre: 'factura.pdf',
      leyenda: 'Te paso la factura',
    });
    expect(graph.subirMedia).toHaveBeenCalledWith('222', expect.any(String), documento, 'application/pdf', 'factura.pdf');
    expect(graph.enviar.mock.calls[0]![2]).toMatchObject({
      type: 'document',
      document: { id: '888', filename: 'factura.pdf', caption: 'Te paso la factura' },
    });
  });

  it.each([new ErrorDeGraph(400, 131047, 'envío'), new ErrorDeGraph(503, 131030, 'envío'), new Error('timeout')])(
    'no repite errores de ventana, servidor o red (%#)',
    async (error) => {
      const { cloud, graph } = crear({ prueba, dueno });
      await cloud.onModuleInit();
      graph.enviar.mockRejectedValueOnce(error);
      await expect(cloud.sesionVinculada(dueno.id)!.enviar('5491100001111@s.whatsapp.net', { texto: 'Hola' })).rejects.toBe(error);
      expect(graph.enviar).toHaveBeenCalledOnce();
    },
  );

  it('una cuenta por Embedded Signup no reintenta aunque Meta devuelva 131030', async () => {
    const { cloud, graph } = await conectado();
    const error = new ErrorDeGraph(400, 131030, 'envío');
    graph.enviar.mockRejectedValueOnce(error);
    await expect(cloud.sesionVinculada(dueno.id)!.enviar('5491100001111@s.whatsapp.net', { texto: 'Hola' })).rejects.toBe(error);
    expect(graph.enviar).toHaveBeenCalledOnce();
  });

  it('si falla Meta no recurre a la conexión persistente', async () => {
    const { cloud, graph, prisma } = crear({ prueba, dueno });
    graph.numerosDeWaba.mockRejectedValue(new ErrorDeGraph(401, 190, 'prueba'));
    await cloud.onModuleInit();
    expect(cloud.sesionVinculada(dueno.id)).toBeNull();
    expect(prisma.cuentaWhatsappCloud.findMany).not.toHaveBeenCalled();
  });
});

describe('CloudProveedor.conectar', () => {
  it('canjea el código, comprueba el número en la WABA, suscribe y guarda el token cifrado', async () => {
    const { cloud, prisma, graph } = crear();
    const status = await cloud.conectar('user-1', ALTA);

    expect(status).toEqual({ linked: true, phoneNumber: '5491122334455' });
    expect(graph.canjearCodigo).toHaveBeenCalledWith('codigo');
    expect(graph.numerosDeWaba).toHaveBeenCalledWith('111', 'token-del-comercio');
    expect(graph.suscribir).toHaveBeenCalledWith('111', 'token-del-comercio');
    // Con Coexistence el número sigue en la app: no se registra.
    expect(graph.registrar).not.toHaveBeenCalled();
    const { create } = vi.mocked(prisma.cuentaWhatsappCloud.upsert).mock.calls[0]![0] as { create: { tokenCifrado: string } };
    expect(create.tokenCifrado).not.toContain('token-del-comercio');
    expect(decryptToken(create.tokenCifrado, CLAVE)).toBe('token-del-comercio');
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: 'user-1' }, data: { phoneNumber: '5491122334455' } });
    expect(cloud.sesionVinculada('user-1')).not.toBeNull();
  });

  it('sin Coexistence registra el número con el PIN, y lo exige', async () => {
    const { cloud, graph } = crear();
    await expect(cloud.conectar('user-1', { ...ALTA, coexistencia: false })).rejects.toBeInstanceOf(BadRequestException);
    await cloud.conectar('user-1', { ...ALTA, coexistencia: false, pin: '123456' });
    expect(graph.registrar).toHaveBeenCalledWith('222', 'token-del-comercio', '123456');
  });

  it('rechaza un número que no está en la WABA que ve el token', async () => {
    const { cloud, graph, prisma } = crear();
    graph.numerosDeWaba.mockResolvedValue([{ id: '333', telefono: '5491100000000' }]);
    await expect(cloud.conectar('user-1', ALTA)).rejects.toBeInstanceOf(BadRequestException);
    expect(graph.suscribir).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rechaza un número que ya es la cuenta de otra persona', async () => {
    const { cloud, graph } = crear({ dueno: { id: 'otra' } });
    await expect(cloud.conectar('user-1', ALTA)).rejects.toBeInstanceOf(ConflictException);
    expect(graph.suscribir).not.toHaveBeenCalled();
  });

  it('rechaza ids que no son de Meta sin llamar a Meta', async () => {
    const { cloud, graph } = crear();
    await expect(cloud.conectar('user-1', { ...ALTA, wabaId: '../me' })).rejects.toBeInstanceOf(BadRequestException);
    expect(graph.canjearCodigo).not.toHaveBeenCalled();
  });
});

describe('CloudProveedor.recibirWebhook', () => {
  it('entrega cada mensaje al receptor con el chat existente del cliente', async () => {
    const { cloud, receptor, prisma } = await conectado();
    vi.mocked(prisma.conversation.findMany).mockResolvedValue([
      { remoteJid: '541122334455@s.whatsapp.net', telefono: null },
    ] as never);
    await cloud.recibirWebhook(webhookDeTexto());

    const [lote] = receptor.recibir.mock.calls[0]! as [EntranteCanal[]];
    expect(lote).toHaveLength(1);
    expect(lote[0]).toMatchObject({
      chat: '541122334455@s.whatsapp.net',
      idExterno: 'wamid.1',
      deMi: false,
      contenido: { tipo: 'texto', texto: 'Hola' },
    });
    expect(lote[0]!.sesion.proveedor).toBe('cloud');
  });

  it('ignora lo que llega para un número que no está conectado', async () => {
    const { cloud, receptor } = await conectado();
    await cloud.recibirWebhook(webhookDeTexto('5491122334455', '999'));
    expect(receptor.recibir).not.toHaveBeenCalled();
  });

  it('el eco de la app del dueño llega como suyo', async () => {
    const { cloud, receptor } = await conectado();
    await cloud.recibirWebhook([
      { tipo: 'eco', phoneNumberId: '222', para: '5491122334455', id: 'wamid.E', enviadoEn: null, texto: 'Ya va' },
    ]);
    const [lote] = receptor.recibir.mock.calls[0]! as [EntranteCanal[]];
    expect(lote[0]).toMatchObject({ deMi: true, chat: '5491122334455@s.whatsapp.net', contenido: { tipo: 'texto', texto: 'Ya va' } });
  });

  it('al desconectar desde Meta borra la cuenta y pide volver a conectar', async () => {
    const { cloud, receptor, prisma } = await conectado();
    await cloud.recibirWebhook([{ tipo: 'desconectado', wabaId: '111' }]);
    expect(cloud.sesionVinculada('user-1')).toBeNull();
    expect(receptor.fallo).toHaveBeenCalledWith('user-1', 'cloud', 'volver_a_vincular');
    expect(prisma.cuentaWhatsappCloud.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1', wabaId: '111' } });
  });
});

describe('SesionCloud', () => {
  it('manda texto al número del chat y reconoce su eco', async () => {
    const { cloud, graph } = await conectado();
    const sesion = cloud.sesionVinculada('user-1')!;
    await sesion.enviar('5491122334455@s.whatsapp.net', { texto: 'Hola!' });

    expect(graph.enviar).toHaveBeenCalledWith('222', 'token-del-comercio', {
      recipient_type: 'individual',
      to: '5491122334455',
      type: 'text',
      text: { body: 'Hola!', preview_url: false },
    });
    expect(sesion.esEnviadoPorTrato('wamid.salida')).toBe(true);
  });

  it('a un chat LID le manda al número guardado aparte', async () => {
    const { cloud, graph } = await conectado();
    await cloud.sesionVinculada('user-1')!.enviar('123@lid', { texto: 'Hola' });
    expect(graph.enviar).toHaveBeenCalledWith('222', 'token-del-comercio', expect.objectContaining({ to: '5491100000000' }));
  });

  it('sube la imagen y la manda con su leyenda', async () => {
    const { cloud, graph } = await conectado();
    await cloud.sesionVinculada('user-1')!.enviar('5491122334455@s.whatsapp.net', { imagen: Buffer.from('x'), leyenda: 'Sillón' });
    expect(graph.enviar).toHaveBeenCalledWith(
      '222',
      'token-del-comercio',
      expect.objectContaining({ type: 'image', image: { id: '999', caption: 'Sillón' } }),
    );
  });

  describe('esperar la entrega', () => {
    const estado = (id: string) => ({ tipo: 'estado' as const, phoneNumberId: '222', id, estado: 'entregado' as const, codigo: null });

    async function enviarFoto(cloud: CloudProveedor) {
      let termino = false;
      const envio = cloud
        .sesionVinculada('user-1')!
        .enviar('5491122334455@s.whatsapp.net', { imagen: Buffer.from('x') }, { esperarEntregaMs: 5_000 })
        .then(() => {
          termino = true;
        });
      await vi.advanceTimersByTimeAsync(0);
      return { envio, termino: () => termino };
    }

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('vuelve cuando Meta avisa que llegó', async () => {
      const { cloud } = await conectado();
      const { envio, termino } = await enviarFoto(cloud);
      expect(termino()).toBe(false);

      await cloud.recibirWebhook([estado('wamid.salida')]);
      await envio;

      expect(termino()).toBe(true);
    });

    it('sin aviso, sigue igual al vencer el plazo', async () => {
      const { cloud } = await conectado();
      const { envio, termino } = await enviarFoto(cloud);

      await vi.advanceTimersByTimeAsync(4_999);
      expect(termino()).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await envio;
      expect(termino()).toBe(true);
    });

    it('si el aviso llegó antes que la respuesta del envío, no espera', async () => {
      const { cloud } = await conectado();
      await cloud.recibirWebhook([estado('wamid.salida')]);

      const { envio, termino } = await enviarFoto(cloud);
      await envio;

      expect(termino()).toBe(true);
    });

    it('el aviso de otro mensaje no la destraba', async () => {
      const { cloud } = await conectado();
      const { termino } = await enviarFoto(cloud);

      await cloud.recibirWebhook([estado('wamid.otro')]);
      await vi.advanceTimersByTimeAsync(0);

      expect(termino()).toBe(false);
    });
  });

  it('un token rechazado pide volver a conectar', async () => {
    const { cloud, graph, receptor } = await conectado();
    graph.enviar.mockRejectedValue(new ErrorDeGraph(401, 190, 'el envío'));
    await expect(cloud.sesionVinculada('user-1')!.enviar('5491122334455@s.whatsapp.net', { texto: 'x' })).rejects.toThrow();
    expect(receptor.fallo).toHaveBeenCalledWith('user-1', 'cloud', 'volver_a_vincular');
  });

  it('deja de ser vigente al desconectar', async () => {
    const { cloud, graph } = await conectado();
    const sesion = cloud.sesionVinculada('user-1')!;
    await cloud.unlink('user-1');
    expect(sesion.vigente()).toBe(false);
    expect(graph.desuscribir).toHaveBeenCalledWith('111', 'token-del-comercio');
  });
});

describe('la plantilla de pago', () => {
  const EXISTENTE = {
    estado: 'APPROVED',
    categoria: 'UTILITY',
    formato: 'POSITIONAL',
    componentes: [{ type: 'BODY', text: PLANTILLA_PAGO.cuerpo }],
  };

  it('al conectar no toca Meta si la variable está apagada', async () => {
    const { graph } = await conectado();
    expect(graph.buscarPlantilla).not.toHaveBeenCalled();
    expect(graph.crearPlantilla).not.toHaveBeenCalled();
  });

  it('con la variable prendida la crea en una cuenta nueva, y si falla el alta sigue', async () => {
    const { cloud, graph } = crear({ automatica: true });
    graph.crearPlantilla.mockRejectedValue(new ErrorDeGraph(400, 100, 'la creación'));
    expect(await cloud.conectar('user-1', ALTA)).toMatchObject({ linked: true });
    await vi.waitFor(() =>
      expect(graph.crearPlantilla).toHaveBeenCalledWith(
        '111',
        'token-del-comercio',
        expect.objectContaining({ name: 'payment_received', language: 'es_AR', category: 'UTILITY' }),
      ),
    );
  });

  it('no la crea sola en una cuenta que ya estaba conectada ni al arrancar', async () => {
    const { cloud, graph, prisma } = crear({ automatica: true });
    vi.mocked(prisma.cuentaWhatsappCloud.count).mockResolvedValue(1);
    await cloud.conectar('user-1', ALTA);
    await cloud.onModuleInit();
    expect(graph.buscarPlantilla).not.toHaveBeenCalled();
  });

  it('reutiliza la que ya existe, esté como esté', async () => {
    const { cloud, graph } = await conectado();
    graph.buscarPlantilla.mockResolvedValue({ ...EXISTENTE, estado: 'REJECTED' });
    expect(await cloud.prepararPlantilla(cloud.sesionVinculada('user-1')!, PLANTILLA_PAGO)).toBe('rechazada');
    expect(graph.crearPlantilla).not.toHaveBeenCalled();
  });

  it('dos pedidos juntos la crean una sola vez', async () => {
    const { cloud, graph } = await conectado();
    const sesion = cloud.sesionVinculada('user-1')!;
    expect(await Promise.all([cloud.prepararPlantilla(sesion, PLANTILLA_PAGO), cloud.prepararPlantilla(sesion, PLANTILLA_PAGO)])).toEqual([
      'pendiente',
      'pendiente',
    ]);
    expect(graph.crearPlantilla).toHaveBeenCalledTimes(1);
  });

  it('si la consulta falla no crea; si la creación queda en duda, mira sin repetirla', async () => {
    const { cloud, graph } = await conectado();
    const sesion = cloud.sesionVinculada('user-1')!;
    graph.buscarPlantilla.mockRejectedValueOnce(new Error('corte'));
    await expect(cloud.prepararPlantilla(sesion, PLANTILLA_PAGO)).rejects.toThrow();
    expect(graph.crearPlantilla).not.toHaveBeenCalled();

    graph.buscarPlantilla.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...EXISTENTE, estado: 'PENDING' });
    graph.crearPlantilla.mockRejectedValue(new Error('vencido'));
    expect(await cloud.prepararPlantilla(sesion, PLANTILLA_PAGO)).toBe('pendiente');
    expect(graph.crearPlantilla).toHaveBeenCalledTimes(1);
  });

  it('se manda como plantilla al número del chat y devuelve el id', async () => {
    const { cloud, graph } = await conectado();
    const id = await cloud
      .sesionVinculada('user-1')!
      .enviarConId('5491122334455@s.whatsapp.net', { plantilla: { name: 'payment_received' } });
    expect(id).toBe('wamid.salida');
    expect(graph.enviar).toHaveBeenCalledWith('222', 'token-del-comercio', {
      recipient_type: 'individual',
      to: '5491122334455',
      type: 'template',
      template: { name: 'payment_received' },
    });
  });

  it('un token rechazado al consultarla pide volver a conectar', async () => {
    const { cloud, graph, receptor } = await conectado();
    graph.buscarPlantilla.mockRejectedValue(new ErrorDeGraph(401, 190, 'la consulta'));
    await expect(cloud.sesionVinculada('user-1')!.estadoPlantilla(PLANTILLA_PAGO)).rejects.toThrow();
    expect(receptor.fallo).toHaveBeenCalledWith('user-1', 'cloud', 'volver_a_vincular');
  });

  it('lo que aceptó el dueño vale para esa WABA: con otra hay que aceptarlo de nuevo', async () => {
    const { cloud, graph, prisma } = await conectado();
    await cloud.conectar('user-1', ALTA);
    graph.numerosDeWaba.mockResolvedValue([{ id: '444', telefono: '+54 9 11 2233-4466' }]);
    await cloud.conectar('user-1', { ...ALTA, wabaId: '333', phoneNumberId: '444' });

    const [primera, misma, otra] = vi
      .mocked(prisma.cuentaWhatsappCloud.upsert)
      .mock.calls.map(([args]) => args.update as { plantillaPago?: string | null; numeroDesde: Date });
    expect(primera!.plantillaPago).toBeNull();
    expect(misma).not.toHaveProperty('plantillaPago');
    expect(misma!.numeroDesde).toBe(primera!.numeroDesde);
    expect(otra!.plantillaPago).toBeNull();
    expect(otra!.numeroDesde).not.toBe(primera!.numeroDesde);
  });
});

describe('la ventana de 24 h', () => {
  const CHAT = '5491122334455@s.whatsapp.net';
  const AHORA = new Date('2026-11-30T12:00:00Z').getTime();
  const hace = (ms: number) => new Date(AHORA - ms);
  beforeEach(() => void vi.useFakeTimers({ now: AHORA - 10 * VENTANA_MS, toFake: ['Date'] }));
  afterEach(() => void vi.useRealTimers());

  /** Conectada hace 10 días, con la conversación y el último mensaje guardados que se pidan. */
  async function sesionCon(anotado: Date | null, mensaje: Date | null = null) {
    const contexto = await conectado();
    vi.setSystemTime(AHORA);
    vi.mocked(contexto.prisma.conversation.findUnique).mockResolvedValue({ id: 'conv-1', ultimoEntranteCloudAt: anotado } as never);
    vi.mocked(contexto.prisma.message.findFirst).mockResolvedValue((mensaje && { createdAt: mensaje }) as never);
    return { ...contexto, sesion: contexto.cloud.sesionVinculada('user-1')! };
  }

  it('la da la hora del último mensaje del cliente, buscada en su cuenta', async () => {
    const abierta = await sesionCon(hace(VENTANA_MS - 1));
    expect(await abierta.sesion.ventanaAbierta(CHAT)).toBe(true);
    expect(abierta.prisma.conversation.findUnique).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { userId_remoteJid: { userId: 'user-1', remoteJid: CHAT } } }),
    );
    expect(await (await sesionCon(hace(VENTANA_MS))).sesion.ventanaAbierta(CHAT)).toBe(false);
  });

  it('lo que le escribió a un número anterior no cuenta', async () => {
    const contexto = await conectado();
    vi.mocked(contexto.prisma.conversation.findUnique).mockResolvedValue({
      id: 'conv-1',
      ultimoEntranteCloudAt: new Date(Date.now() - 1000),
    } as never);
    expect(await contexto.cloud.sesionVinculada('user-1')!.ventanaAbierta(CHAT)).toBe(false);
  });

  it('sin una hora anotada usa el último mensaje guardado desde que se conectó el número', async () => {
    const { sesion, prisma } = await sesionCon(null, hace(1000));
    expect(await sesion.ventanaAbierta(CHAT)).toBe(true);
    expect(prisma.message.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { conversationId: 'conv-1', role: 'user', createdAt: { gte: new Date(AHORA - 10 * VENTANA_MS) } },
      }),
    );
    expect(await (await sesionCon(null, null)).sesion.ventanaAbierta(CHAT)).toBe(false);
  });

  it('un cliente nuevo la abre aunque todavía no tenga conversación', async () => {
    const { cloud, sesion, prisma } = await sesionCon(null);
    vi.mocked(prisma.conversation.findUnique).mockResolvedValue(null);
    await cloud.recibirWebhook([{ ...webhookDeTexto()[0]!, enviadoEn: AHORA - 1000 }]);
    expect(await sesion.ventanaAbierta(CHAT)).toBe(true);
    expect(prisma.conversation.updateMany).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
        remoteJid: CHAT,
        OR: [{ ultimoEntranteCloudAt: null }, { ultimoEntranteCloudAt: { lt: hace(1000) } }],
      },
      data: { ultimoEntranteCloudAt: hace(1000) },
    });
  });

  it('un mensaje viejo, del dueño o de WhatsApp no la abre, y una hora futura se recorta', async () => {
    const { cloud, sesion, prisma } = await sesionCon(hace(2 * VENTANA_MS));
    const [mensaje] = webhookDeTexto();
    await cloud.recibirWebhook([
      { ...mensaje!, enviadoEn: AHORA - 2 * VENTANA_MS },
      { ...mensaje!, id: 'wamid.2', enviadoEn: AHORA, sistema: true },
      { tipo: 'eco', phoneNumberId: '222', para: '5491122334455', id: 'wamid.E', enviadoEn: AHORA, texto: 'Hola' },
    ]);
    expect(await sesion.ventanaAbierta(CHAT)).toBe(false);

    await cloud.recibirWebhook([{ ...mensaje!, id: 'wamid.3', enviadoEn: AHORA + VENTANA_MS }]);
    expect(prisma.conversation.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { ultimoEntranteCloudAt: new Date(AHORA) } }),
    );
  });

  it('si no se puede anotar, el mensaje se atiende igual', async () => {
    const { cloud, prisma, receptor } = await sesionCon(null);
    vi.mocked(prisma.conversation.updateMany).mockRejectedValue(new Error('base caída'));
    await cloud.recibirWebhook(webhookDeTexto());
    expect(receptor.recibir).toHaveBeenCalled();
  });
});

it('los estados de envío van al oyente con la cuenta del número, no a la atención', async () => {
  const { cloud, receptor } = await conectado();
  const oyente = vi.fn();
  cloud.escucharEstados(oyente);
  const estado = { tipo: 'estado' as const, phoneNumberId: '222', id: 'wamid.1', estado: 'fallido' as const, codigo: 131047 };
  await cloud.recibirWebhook([estado, { ...estado, phoneNumberId: '999' }]);
  expect(oyente).toHaveBeenCalledExactlyOnceWith('user-1', estado);
  expect(receptor.recibir).not.toHaveBeenCalled();
});

describe('CloudProveedor.unlink', () => {
  it('no da de baja el webhook de una WABA que usa otro comercio', async () => {
    const { cloud, graph, prisma } = await conectado();
    vi.mocked(prisma.cuentaWhatsappCloud.count).mockResolvedValue(1);
    await cloud.unlink('user-1');
    expect(graph.desuscribir).not.toHaveBeenCalled();
    expect(prisma.cuentaWhatsappCloud.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
    expect(cloud.sesionVinculada('user-1')).toBeNull();
  });
});

describe('CloudProveedor.onModuleInit', () => {
  it('carga los números conectados con su token descifrado', async () => {
    const { cloud: previo, prisma } = crear();
    await previo.conectar('user-1', ALTA);
    const { create } = vi.mocked(prisma.cuentaWhatsappCloud.upsert).mock.calls[0]![0] as { create: Record<string, unknown> };
    const { cloud } = crear({ filas: [{ ...create, userId: 'user-1' }] });
    await cloud.onModuleInit();
    expect(await cloud.status('user-1')).toEqual({ linked: true, phoneNumber: '5491122334455' });
  });
});
