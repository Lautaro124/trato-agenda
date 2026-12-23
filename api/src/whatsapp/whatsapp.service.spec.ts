import type { ConfigService } from '@nestjs/config';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnunciosService } from '../comercio/anuncios.service.js';
import type { PreguntasService } from '../comercio/preguntas.service.js';
import type { ImagenesService } from '../comercio/imagenes.service.js';
import type { VisionClient } from '../comercio/vision.client.js';
import type { Env } from '../config/env.js';
import { Cancelacion, VueltaCancelada } from '../conversation/cancelacion.js';
import type { ConversationService } from '../conversation/conversation.service.js';
import type { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { SubscriptionService } from '../subscription/subscription.service.js';
import { ESPERA_RAFAGA_MS, MAX_ESCUCHA_AUDIO_MS } from './ritmo-humano.js';
import { MAX_BYTES_AUDIO, MAX_SEGUNDOS_AUDIO, type TranscripcionClient } from './transcripcion.client.js';
import {
  AVISO_AUDIO_FALLIDO,
  AVISO_AUDIO_LARGO,
  AVISO_FUERA_DE_HORARIO,
  ESPERA_ENTREGA_FOTOS_MS,
  IMAGEN_NO_VISTA,
  MAX_BYTES_IMAGEN,
  PREFIJO_AUDIO,
  PREFIJO_IMAGEN,
  MAX_AUDIOS_EN_CURSO,
  MAX_CARACTERES_AUDIO,
  WhatsappService,
} from './whatsapp.service.js';
import { CloudProveedor } from './cloud/cloud.proveedor.js';
import { GraphClient } from './cloud/graph.client.js';
import { CanalesWhatsapp } from './proveedor/canales.service.js';
import { huella, PREFIJO_CITA } from './mensajes-citados.js';
import type { ContenidoEntrante, ContenidoSaliente, EntranteCanal, MediaEntrante, SesionCanal } from './proveedor/proveedor.js';
import type { HorarioAtencionService } from '../horario-atencion/horario-atencion.service.js';
import { SOLO_PAGO_UNICO } from '../comercio/suscripcion-producto.rules.js';

// sharp corre fuera del event loop y no se lleva con los timers falsos: la imagen pasa tal cual.
vi.mock('../comercio/imagenes.rules.js', async (original) => ({
  ...(await original<typeof import('../comercio/imagenes.rules.js')>()),
  procesarImagen: vi.fn(async (datos: Buffer) => ({ datos, bytes: datos.length, ancho: 10, alto: 10 })),
}));

/** Lo que baja un audio o una imagen: un stream (o algo que nunca contesta). */
const descargaDeMedia = vi.fn<() => Promise<unknown>>();

/** Un socket de prueba: lo que el canal usa para mandar, marcar leído y la presencia. */
type SocketDePrueba = {
  sendMessage: (chat: string, contenido: unknown) => Promise<unknown>;
  readMessages: (claves: unknown[]) => Promise<unknown>;
  sendPresenceUpdate: (estado: string, chat: string) => Promise<unknown>;
  presenceSubscribe: (chat: string) => Promise<unknown>;
};

type MensajeDePrueba = { key: { remoteJid: string; fromMe: boolean; id: string }; message: Record<string, unknown> };

const HOST_DE_MEDIA = 'mmg.whatsapp.net';

/**
 * Un proveedor de mentira para probar la atención sin depender del transporte:
 * traduce mensajes con la forma de WhatsApp (texto, audio, imagen y el anuncio
 * de `contextInfo.externalAdReply`) a `EntranteCanal` y se los pasa al
 * servicio, como hace la API oficial con sus webhooks. Cada "socket" es una
 * conexión: su sesión sigue vigente mientras sea la de la cuenta.
 */
class CanalDePrueba {
  readonly sockets = new Map<string, SocketDePrueba>();
  /** Qué envío pidió esperar la entrega, y hasta cuánto. */
  readonly esperas: Array<{ tipo: 'texto' | 'imagen'; ms: number }> = [];

  constructor(private readonly service: WhatsappService) {}

  sesionDe(userId: string, sock: SocketDePrueba): SesionCanal {
    return {
      proveedor: 'cloud',
      userId,
      vigente: () => this.sockets.get(userId) === sock,
      enviar: async (chat: string, contenido: ContenidoSaliente, opciones?: { esperarEntregaMs?: number }) => {
        if (opciones?.esperarEntregaMs !== undefined) {
          this.esperas.push({ tipo: 'texto' in contenido ? 'texto' : 'imagen', ms: opciones.esperarEntregaMs });
        }
        await sock.sendMessage(
          chat,
          'texto' in contenido
            ? { text: contenido.texto }
            : 'imagen' in contenido
              ? { image: contenido.imagen, mimetype: 'image/jpeg', caption: contenido.leyenda }
              : { document: contenido.documento, mimetype: contenido.mime, fileName: contenido.nombre, caption: contenido.leyenda },
        );
      },
      esEnviadoPorTrato: () => false,
      chatPropio: () => null,
      // Lo cosmético nunca falla, como en un proveedor de verdad.
      marcarLeido: (entrante: EntranteCanal) => void Promise.resolve(sock.readMessages([entrante.ref])).catch(() => undefined),
      escribiendo: (chat: string, escribe: boolean) =>
        void Promise.resolve(sock.sendPresenceUpdate(escribe ? 'composing' : 'paused', chat)).catch(() => undefined),
      seguirPresencia: (chat: string) => void Promise.resolve(sock.presenceSubscribe(chat)).catch(() => undefined),
    };
  }

  /** La sesión de la cuenta, si tiene un socket puesto: la que usa el servicio para mandar por su cuenta. */
  sesionVinculada(userId: string): SesionCanal | null {
    const sock = this.sockets.get(userId);
    return sock ? this.sesionDe(userId, sock) : null;
  }

  async handleMessagesUpsert(userId: string, sock: unknown, upsert: { messages: MensajeDePrueba[] }): Promise<void> {
    const sesion = this.sesionDe(userId, sock as SocketDePrueba);
    await this.service.recibir(
      upsert.messages.map((mensaje) => ({
        sesion,
        chat: mensaje.key.remoteJid,
        idExterno: mensaje.key.id,
        deMi: mensaje.key.fromMe,
        telefono: null,
        enviadoEn: null,
        anuncio: mensaje.key.fromMe ? null : anuncioDe(mensaje.message),
        contenido: contenidoDe(mensaje.message, mensaje.key.fromMe),
        ...(citadoDe(mensaje.message) ? { citado: citadoDe(mensaje.message) } : {}),
        ref: mensaje.key,
      })),
    );
  }
}

/** El id del mensaje que citó, como lo trae una respuesta de WhatsApp. */
function citadoDe(message: Record<string, unknown>): string | undefined {
  return (message.extendedTextMessage as { contextInfo?: { stanzaId?: string } } | undefined)?.contextInfo?.stanzaId;
}

type MediaDePrueba = { url?: string; mimetype?: string; seconds?: number; fileLength?: number; caption?: string };

function contenidoDe(message: Record<string, unknown>, deMi: boolean): ContenidoEntrante {
  const texto = (message.conversation as string | undefined) ?? (message.extendedTextMessage as { text?: string } | undefined)?.text;
  if (texto) return { tipo: 'texto', texto };
  if (deMi) return { tipo: 'otro' };
  const audio = message.audioMessage as MediaDePrueba | undefined;
  if (audio) return { tipo: 'audio', segundos: audio.seconds ?? 0, media: mediaDe(audio) };
  const imagen = message.imageMessage as MediaDePrueba | undefined;
  if (imagen) return { tipo: 'imagen', caption: imagen.caption, media: mediaDe(imagen) };
  return { tipo: 'otro' };
}

/** Como un proveedor: sólo baja del host de WhatsApp, y corta si pasa del tope o vence el plazo. */
function mediaDe(media: MediaDePrueba): MediaEntrante {
  const descargable = !media.url || new URL(media.url).host === HOST_DE_MEDIA;
  return {
    bytes: media.fileLength ?? 0,
    mime: media.mimetype,
    descargable,
    descargar: (maxBytes: number, plazoMs: number) => {
      const bajar = async () => {
        const partes: Buffer[] = [];
        for await (const parte of (await descargaDeMedia()) as AsyncIterable<Buffer>) partes.push(parte);
        const datos = Buffer.concat(partes);
        return datos.length > maxBytes ? null : datos;
      };
      let plazo: NodeJS.Timeout | undefined;
      const vencido = new Promise<never>((_, rechazar) => {
        plazo = setTimeout(() => rechazar(new Error('venció el plazo')), plazoMs);
      });
      return Promise.race([bajar(), vencido]).finally(() => clearTimeout(plazo));
    },
  };
}

function anuncioDe(message: Record<string, unknown>): EntranteCanal['anuncio'] {
  for (const valor of Object.values(message)) {
    const anuncio = (valor as { contextInfo?: { externalAdReply?: Record<string, string> } } | null)?.contextInfo?.externalAdReply;
    if (anuncio?.sourceId) {
      return {
        sourceId: anuncio.sourceId,
        sourceType: anuncio.sourceType ?? null,
        sourceUrl: anuncio.sourceUrl ?? null,
        titulo: anuncio.title ?? null,
        cuerpo: anuncio.body ?? null,
        miniatura: null,
      };
    }
  }
  return null;
}

const canalesDePrueba = new WeakMap<WhatsappService, CanalDePrueba>();
/** El proveedor de prueba del servicio. */
const prov = (service: WhatsappService) => canalesDePrueba.get(service)!;

type UsuarioMock = { id: string; googleId: string | null; phoneNumber: string | null };

function crearServicio(usuarios: UsuarioMock[] = []) {
  // Como la clave primaria de MensajeRecibido: cada id de WhatsApp se reclama una sola vez.
  const recibidos = new Set<string>();
  // Lo que escribió `canalWhatsapp.upsert`, para que una pausa seguida de otra sume generación.
  const filasCanal = new Map<string, { generacion: number } & Record<string, unknown>>();
  const prisma = {
    user: {
      findUnique: vi.fn().mockImplementation(
        ({ where }: { where: { id?: string; phoneNumber?: string } }) =>
          usuarios.find((u) => (where.id ? u.id === where.id : u.phoneNumber === where.phoneNumber)) ?? null,
      ),
      update: vi.fn().mockResolvedValue({}),
    },
    producto: { count: vi.fn().mockResolvedValue(1) },
    agent: { findUnique: vi.fn().mockResolvedValue({ tipoAsistente: 'ventas' }) },
    conversation: { findUnique: vi.fn().mockResolvedValue(null), updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    message: { create: vi.fn().mockResolvedValue({}) },
    mensajeEnviado: { findFirst: vi.fn().mockResolvedValue(null) },
    mensajeRecibido: {
      createMany: vi.fn().mockImplementation(({ data }: { data: { userId: string; waId: string }[] }) => {
        let count = 0;
        for (const { userId, waId } of data) {
          const clave = `${userId}\n${waId}`;
          if (!recibidos.has(clave)) count++;
          recibidos.add(clave);
        }
        return Promise.resolve({ count });
      }),
    },
    cuentaWhatsappCloud: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    // Sin fila: la cuenta usa la API oficial y no está en pausa.
    canalWhatsapp: {
      findUnique: vi.fn().mockResolvedValue(null),
      upsert: vi.fn().mockImplementation(({ create }: { create: Record<string, unknown> }) => {
        const previa = filasCanal.get(create.userId as string);
        const fila = previa
          ? { ...previa, ...create, generacion: previa.generacion + 1 }
          : { proveedor: 'cloud', automatizacionPausada: false, ultimoFallo: null, ...create, generacion: 1 };
        filasCanal.set(create.userId as string, fila as never);
        return Promise.resolve(fila);
      }),
      update: vi.fn().mockResolvedValue({ proveedor: 'cloud', automatizacionPausada: false, generacion: 0, ultimoFallo: null }),
    },
    $executeRaw: vi.fn().mockResolvedValue(0),
    $transaction: vi.fn(),
  } as unknown as PrismaService;
  vi.mocked(prisma.$transaction).mockImplementation(((fn: (tx: PrismaService) => Promise<unknown>) => fn(prisma)) as never);

  const config = {
    get: (clave: string) =>
      clave === 'NODE_ENV' ? 'test' : clave === 'WHATSAPP_ESCRIBIENDO_VENCE_SEGUNDOS' ? 30 : 'clave-de-prueba',
  } as unknown as ConfigService<Env, true>;

  const conversationService = { responder: vi.fn() } as unknown as ConversationService;
  const subscriptionService = {
    asistenteActivo: vi.fn().mockResolvedValue(true),
    avisarSiLlegaAlTope: vi.fn().mockResolvedValue(undefined),
  } as unknown as SubscriptionService;
  const imagenes = { paraEnviar: vi.fn() } as unknown as ImagenesService;
  const notificaciones = { avisar: vi.fn().mockResolvedValue(null) } as unknown as NotificacionesService;
  const horarioAtencion = { atencion: vi.fn().mockResolvedValue('atender') };
  const transcripcion = { transcribir: vi.fn().mockResolvedValue('quiero un turno') };
  const anuncios = { registrar: vi.fn().mockResolvedValue('anuncio-1') };
  const vision = { configurado: true, describir: vi.fn().mockResolvedValue('Un sillón gris con el texto "Rinconero brick 3c"') };
  const canales = new CanalesWhatsapp(prisma);
  const cloud = new CloudProveedor(prisma, config, new GraphClient(config));
  const service = new WhatsappService(
    prisma,
    config,
    conversationService,
    subscriptionService,
    imagenes,
    horarioAtencion as unknown as HorarioAtencionService,
    transcripcion as unknown as TranscripcionClient,
    anuncios as unknown as AnunciosService,
    vision as unknown as VisionClient,
    { paraEnviar: vi.fn() } as unknown as PreguntasService,
    canales,
    cloud,
    notificaciones,
  );
  const canal = new CanalDePrueba(service);
  canalesDePrueba.set(service, canal);
  vi.spyOn(cloud, 'sesionVinculada').mockImplementation((userId: string) => canal.sesionVinculada(userId) as never);

  return {
    service,
    canales,
    prisma,
    conversationService,
    subscriptionService,
    imagenes,
    notificaciones,
    horarioAtencion,
    transcripcion,
    anuncios,
    vision,
  };
}

describe('WhatsappService — mensajes de clientes', () => {
  const JID = '5491111@s.whatsapp.net';
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** Socket con lo que usa una respuesta: mandar, marcar leído y "escribiendo…". */
  function socketDeChat() {
    return {
      sendMessage: vi.fn().mockResolvedValue(undefined),
      readMessages: vi.fn().mockResolvedValue(undefined),
      sendPresenceUpdate: vi.fn().mockResolvedValue(undefined),
      presenceSubscribe: vi.fn().mockResolvedValue(undefined),
    };
  }

  /** Dispara handleMessagesUpsert con un mensaje 1:1 de un cliente. */
  async function recibirMensaje(service: WhatsappService, sock: unknown, texto = 'hola', id = 'm-1') {
    await (
      prov(service) as unknown as {
        handleMessagesUpsert: (u: string, s: unknown, e: unknown) => Promise<void>;
      }
    ).handleMessagesUpsert('user-1', sock, {
      type: 'notify',
      messages: [{ key: { remoteJid: JID, fromMe: false, id }, message: { conversation: texto } }],
    });
  }

  /** Dónde está el audio, como lo manda WhatsApp. */
  const AUDIO_DE_WHATSAPP = {
    url: 'https://mmg.whatsapp.net/v/t62.7117-24/123_n.enc?ccb=11-4&oh=01_Q5&oe=68&_nc_sid=5e03e0&mms3=true',
    directPath: '/v/t62.7117-24/123_n.enc?ccb=11-4&oh=01_Q5&oe=68&_nc_sid=5e03e0',
  };

  /** Dispara handleMessagesUpsert con una nota de voz de un cliente. */
  async function recibirAudio(service: WhatsappService, sock: unknown, audio: Record<string, unknown> = {}, id = 'a-1') {
    // El audio sólo se contesta si su socket sigue siendo el de la cuenta tras "escucharlo".
    (prov(service) as unknown as { sockets: Map<string, unknown> }).sockets.set('user-1', sock);
    await (
      prov(service) as unknown as {
        handleMessagesUpsert: (u: string, s: unknown, e: unknown) => Promise<void>;
      }
    ).handleMessagesUpsert('user-1', sock, {
      type: 'notify',
      messages: [
        {
          key: { remoteJid: JID, fromMe: false, id },
          message: { audioMessage: { ...AUDIO_DE_WHATSAPP, mimetype: 'audio/ogg; codecs=opus', seconds: 10, ptt: true, ...audio } },
        },
      ],
    });
  }

  describe('audios', () => {
    beforeEach(() => {
      descargaDeMedia.mockReset().mockImplementation(async () => Readable.from([Buffer.from('opus')]) as never);
    });

    it('transcribe la nota de voz y la contesta como un mensaje de texto', async () => {
      const { service, conversationService, transcripcion } = crearServicio();
      vi.mocked(conversationService.responder).mockResolvedValue({ texto: '¡Dale!', imagenes: [] });
      const sock = socketDeChat();

      const recepcion = recibirAudio(service, sock);
      await vi.runAllTimersAsync();
      await recepcion;

      expect(transcripcion.transcribir).toHaveBeenCalledWith(Buffer.from('opus'), 'ogg', 10);
      expect(conversationService.responder).toHaveBeenCalledWith(
        'user-1',
        JID,
        `${PREFIJO_AUDIO}quiero un turno`,
        expect.anything(),
      );
    });

    it('contesta después de lo que dura el audio más 2 a 4 s, no antes', async () => {
      const { service, conversationService } = crearServicio();
      vi.mocked(conversationService.responder).mockResolvedValue({ texto: '¡Dale!', imagenes: [] });
      const sock = socketDeChat();

      const recepcion = recibirAudio(service, sock, { seconds: 30 });
      await vi.advanceTimersByTimeAsync(31_900);
      expect(conversationService.responder).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(2_200);
      await recepcion;
      expect(conversationService.responder).toHaveBeenCalledOnce();
    });

    it('un audio que se está escuchando no frena a otro chat del mismo lote', async () => {
      const { service, conversationService } = crearServicio();
      vi.mocked(conversationService.responder).mockResolvedValue({ texto: 'ok', imagenes: [] });
      const sock = socketDeChat();
      (prov(service) as unknown as { sockets: Map<string, unknown> }).sockets.set('user-1', sock);
      const OTRO = '5492222@s.whatsapp.net';

      const lote = (
        prov(service) as unknown as { handleMessagesUpsert: (u: string, s: unknown, e: unknown) => Promise<void> }
      ).handleMessagesUpsert('user-1', sock, {
        type: 'notify',
        messages: [
          { key: { remoteJid: JID, fromMe: false, id: 'a-1' }, message: { audioMessage: { ...AUDIO_DE_WHATSAPP, mimetype: 'audio/ogg', seconds: 90 } } },
          { key: { remoteJid: OTRO, fromMe: false, id: 'm-1' }, message: { conversation: 'hola' } },
        ],
      });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(conversationService.responder).toHaveBeenCalledExactlyOnceWith('user-1', OTRO, 'hola', expect.anything());

      await vi.runAllTimersAsync();
      await lote;
      expect(conversationService.responder).toHaveBeenCalledTimes(2);
    });

    it('si la sesión se cierra mientras lo "escucha", no lo contesta', async () => {
      const { service, conversationService } = crearServicio();
      const sock = socketDeChat();

      const recepcion = recibirAudio(service, sock, { seconds: 30 });
      await vi.advanceTimersByTimeAsync(1_000);
      (prov(service) as unknown as { sockets: Map<string, unknown> }).sockets.delete('user-1');
      await vi.runAllTimersAsync();
      await recepcion;

      expect(conversationService.responder).not.toHaveBeenCalled();
    });

    it('de más de 1 h 30 min: no lo descarga y avisa que no puede', async () => {
      const { service, conversationService, transcripcion } = crearServicio();
      const sock = socketDeChat();

      await recibirAudio(service, sock, { seconds: MAX_SEGUNDOS_AUDIO + 1 });
      await vi.runAllTimersAsync();

      expect(descargaDeMedia).not.toHaveBeenCalled();
      expect(transcripcion.transcribir).not.toHaveBeenCalled();
      expect(conversationService.responder).not.toHaveBeenCalled();
      expect(sock.sendMessage).toHaveBeenCalledExactlyOnceWith(JID, { text: AVISO_AUDIO_LARGO });
    });

    it('uno de 1 h 30 min se transcribe y se contesta sin esperar su duración entera', async () => {
      const { service, conversationService, transcripcion } = crearServicio();
      vi.mocked(conversationService.responder).mockResolvedValue({ texto: '¡Dale!', imagenes: [] });
      const largo = 'quiero un turno '.repeat(5_000);
      vi.mocked(transcripcion.transcribir).mockResolvedValue(largo);
      const sock = socketDeChat();

      const recepcion = recibirAudio(service, sock, { seconds: MAX_SEGUNDOS_AUDIO });
      await vi.advanceTimersByTimeAsync(MAX_ESCUCHA_AUDIO_MS + 5_000);
      await recepcion;

      expect(transcripcion.transcribir).toHaveBeenCalledWith(expect.anything(), 'ogg', MAX_SEGUNDOS_AUDIO);
      // La transcripción no se corta al tope de lo tipeado (MAX_CARACTERES_RAFAGA).
      expect(conversationService.responder).toHaveBeenCalledExactlyOnceWith(
        'user-1',
        JID,
        `${PREFIJO_AUDIO}${largo}`.slice(0, MAX_CARACTERES_AUDIO),
        expect.anything(),
      );
    });

    it(`con ${MAX_AUDIOS_EN_CURSO} audios descargándose, el siguiente no se descarga y avisa`, async () => {
      const { service } = crearServicio();
      descargaDeMedia.mockImplementation(() => new Promise(() => undefined));
      const sock = socketDeChat();
      (prov(service) as unknown as { sockets: Map<string, unknown> }).sockets.set('user-1', sock);
      const chats = Array.from({ length: MAX_AUDIOS_EN_CURSO + 1 }, (_, i) => `54911000${i}@s.whatsapp.net`);

      const lote = (
        prov(service) as unknown as { handleMessagesUpsert: (u: string, s: unknown, e: unknown) => Promise<void> }
      ).handleMessagesUpsert('user-1', sock, {
        type: 'notify',
        messages: chats.map((jid, i) => ({
          key: { remoteJid: jid, fromMe: false, id: `a-${i}` },
          message: { audioMessage: { ...AUDIO_DE_WHATSAPP, mimetype: 'audio/ogg', seconds: 5 } },
        })),
      });
      await vi.advanceTimersByTimeAsync(1_000);

      expect(descargaDeMedia).toHaveBeenCalledTimes(MAX_AUDIOS_EN_CURSO);
      expect(sock.sendMessage).toHaveBeenCalledExactlyOnceWith(chats.at(-1), { text: AVISO_AUDIO_FALLIDO });

      // Vencidas las descargas, el cupo se libera.
      await vi.runAllTimersAsync();
      await lote;
      descargaDeMedia.mockReset().mockImplementation(async () => Readable.from([Buffer.from('opus')]) as never);
      const recepcion = recibirAudio(service, sock, {}, 'a-otra');
      await vi.runAllTimersAsync();
      await recepcion;
      expect(descargaDeMedia).toHaveBeenCalledOnce();
    });

    it('si pesa demasiado aunque no informe la duración, tampoco lo descarga', async () => {
      const { service, conversationService } = crearServicio();
      const sock = socketDeChat();

      await recibirAudio(service, sock, { seconds: null, fileLength: 50 * 1024 * 1024 });
      await vi.runAllTimersAsync();

      expect(descargaDeMedia).not.toHaveBeenCalled();
      expect(conversationService.responder).not.toHaveBeenCalled();
      expect(sock.sendMessage).toHaveBeenCalledExactlyOnceWith(JID, { text: AVISO_AUDIO_LARGO });
    });

    it('si el archivo real pasa el tope aunque declare poco, corta la descarga y avisa', async () => {
      const { service, transcripcion } = crearServicio();
      descargaDeMedia.mockImplementation(
        async () => Readable.from([Buffer.alloc(MAX_BYTES_AUDIO), Buffer.alloc(1024)]) as never,
      );
      const sock = socketDeChat();

      await recibirAudio(service, sock, { seconds: 5, fileLength: 1000 });
      await vi.runAllTimersAsync();

      expect(transcripcion.transcribir).not.toHaveBeenCalled();
      expect(sock.sendMessage).toHaveBeenCalledExactlyOnceWith(JID, { text: AVISO_AUDIO_LARGO });
    });

    it('si la transcripción falla, avisa que no pudo descargarlo', async () => {
      const { service, conversationService, transcripcion } = crearServicio();
      transcripcion.transcribir.mockRejectedValue(new Error('503'));
      const sock = socketDeChat();

      await recibirAudio(service, sock);
      await vi.runAllTimersAsync();

      expect(conversationService.responder).not.toHaveBeenCalled();
      expect(sock.sendMessage).toHaveBeenCalledExactlyOnceWith(JID, { text: AVISO_AUDIO_FALLIDO });
    });

    it('con la suscripción vencida ni lo descarga ni avisa', async () => {
      const { service, subscriptionService, transcripcion } = crearServicio();
      vi.mocked(subscriptionService.asistenteActivo).mockResolvedValue(false);
      const sock = socketDeChat();

      await recibirAudio(service, sock);
      await vi.runAllTimersAsync();

      expect(descargaDeMedia).not.toHaveBeenCalled();
      expect(transcripcion.transcribir).not.toHaveBeenCalled();
      expect(sock.sendMessage).not.toHaveBeenCalled();
    });

    it('con el onboarding sin terminar ni lo descarga ni lo transcribe ni avisa', async () => {
      const { service, prisma, transcripcion } = crearServicio();
      vi.mocked(prisma.agent.findUnique).mockResolvedValue(null);
      const sock = socketDeChat();

      await recibirAudio(service, sock);
      await vi.runAllTimersAsync();

      expect(descargaDeMedia).not.toHaveBeenCalled();
      expect(transcripcion.transcribir).not.toHaveBeenCalled();
      expect(sock.sendMessage).not.toHaveBeenCalled();
    });

    it('lo que el cliente escribe después del audio llega a la ráfaga detrás de él', async () => {
      const { service, conversationService, transcripcion } = crearServicio();
      vi.mocked(conversationService.responder).mockResolvedValue({ texto: 'ok', imagenes: [] });
      let terminar!: (texto: string) => void;
      transcripcion.transcribir.mockReturnValue(new Promise<string>((resolve) => (terminar = resolve)));
      const sock = socketDeChat();

      const audio = recibirAudio(service, sock);
      const texto = recibirMensaje(service, sock, 'para mañana', 'm-2');
      await vi.advanceTimersByTimeAsync(0);
      terminar('quiero un turno');
      await vi.runAllTimersAsync();
      await Promise.all([audio, texto]);

      expect(conversationService.responder).toHaveBeenCalledOnce();
      expect(vi.mocked(conversationService.responder).mock.calls[0]![2]).toBe(`${PREFIJO_AUDIO}quiero un turno\npara mañana`);
    });
  });

  /** El mensaje no se atendió: ni grafo, ni leído, ni "escribiendo…". */
  function esperarSinAtencion(sock: ReturnType<typeof socketDeChat>, responder: unknown) {
    expect(responder).not.toHaveBeenCalled();
    expect(sock.readMessages).not.toHaveBeenCalled();
    expect(sock.sendPresenceUpdate).not.toHaveBeenCalled();
  }

  it('no vuelve a contestar un mensaje que WhatsApp reentrega horas después', async () => {
    // El caso del cliente: el reenvío que Baileys le pidió al teléfono llega
    // como `notify` con el id y el timestamp del mensaje ya contestado.
    const { service, conversationService, anuncios } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: 'Te paso la data', imagenes: [] });
    const sock = socketDeChat();

    await recibirMensaje(service, sock, '¿Me pasás info del sillón?', 'pdo-1');
    await vi.runAllTimersAsync();
    await vi.advanceTimersByTimeAsync(44 * 60 * 1000);
    await recibirMensaje(service, sock, '¿Me pasás info del sillón?', 'pdo-1');
    await vi.runAllTimersAsync();

    expect(conversationService.responder).toHaveBeenCalledOnce();
    expect(sock.sendMessage).toHaveBeenCalledOnce();
    expect(anuncios.registrar).not.toHaveBeenCalled();
  });

  it('si la base no puede registrar el id, contesta igual', async () => {
    const { service, conversationService, prisma } = crearServicio();
    vi.mocked(prisma.mensajeRecibido.createMany).mockRejectedValue(new Error('sin conexión'));
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: '¡Hola!', imagenes: [] });
    const sock = socketDeChat();

    await recibirMensaje(service, sock);
    await vi.runAllTimersAsync();

    expect(conversationService.responder).toHaveBeenCalledOnce();
  });

  it('con la prueba vigente contesta como siempre', async () => {
    const { service, conversationService } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: '¡Hola!', imagenes: [] });
    const sock = socketDeChat();

    await recibirMensaje(service, sock);
    await vi.runAllTimersAsync();

    expect(conversationService.responder).toHaveBeenCalledOnce();
    expect(sock.sendMessage).toHaveBeenCalledWith(JID, { text: '¡Hola!' });
  });

  it('en un chat en atención humana no contesta, no marca leído y guarda el mensaje (LAU-27)', async () => {
    const { service, conversationService, prisma } = crearServicio();
    vi.mocked(prisma.conversation.findUnique).mockResolvedValue({ id: 'conv-1', atencion: 'humana' } as never);
    const sock = socketDeChat();

    await recibirMensaje(service, sock, '¿me pasás el precio?');
    await vi.runAllTimersAsync();

    expect(conversationService.responder).not.toHaveBeenCalled();
    expect(sock.readMessages).not.toHaveBeenCalled();
    expect(sock.sendMessage).not.toHaveBeenCalled();
    expect(prisma.message.create).toHaveBeenCalledWith({
      data: { conversationId: 'conv-1', role: 'user', content: { content: '¿me pasás el precio?', enAtencionHumana: true } },
    });
  });

  it('si el chat pasó a una persona mientras esperaba la ráfaga, no manda nada', async () => {
    const { service, conversationService } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: '', imagenes: [], enAtencionHumana: true });
    const sock = socketDeChat();

    await recibirMensaje(service, sock);
    await vi.runAllTimersAsync();

    expect(sock.sendMessage).not.toHaveBeenCalled();
  });

  it('si el dueño escribe desde su teléfono en un chat del asistente, el chat pasa a él y se guarda (LAU-81)', async () => {
    const { service, prisma } = crearServicio();
    const sock = socketDeChat();
    const delDueno = (id: string) =>
      (prov(service) as unknown as { handleMessagesUpsert: (u: string, s: unknown, e: unknown) => Promise<void> }).handleMessagesUpsert(
        'user-1',
        sock,
        { type: 'notify', messages: [{ key: { remoteJid: JID, fromMe: true, id }, message: { conversation: 'Te lo hago en roble' } }] },
      );

    // Un chat que el asistente nunca atendió: no se crea nada.
    await delDueno('d-1');
    expect(prisma.conversation.updateMany).not.toHaveBeenCalled();
    expect(prisma.message.create).not.toHaveBeenCalled();

    vi.mocked(prisma.conversation.findUnique).mockResolvedValue({ id: 'conv-1' } as never);
    await delDueno('d-2');
    expect(prisma.conversation.updateMany).toHaveBeenCalledWith({
      where: { id: 'conv-1', userId: 'user-1', atencion: 'asistente' },
      data: expect.objectContaining({ atencion: 'humana' }),
    });
    expect(prisma.message.create).toHaveBeenCalledWith({
      data: { conversationId: 'conv-1', role: 'assistant', content: { content: 'Te lo hago en roble', humano: true } },
    });
  });

  it('un chat en atención humana guarda el mensaje del cliente aunque la suscripción esté vencida', async () => {
    const { service, prisma, subscriptionService, conversationService } = crearServicio();
    vi.mocked(prisma.conversation.findUnique).mockResolvedValue({ id: 'conv-1', atencion: 'humana' } as never);
    vi.mocked(subscriptionService.asistenteActivo).mockResolvedValue(false);

    await recibirMensaje(service, socketDeChat(), 'hola', 'm-1');
    await vi.runAllTimersAsync();

    expect(prisma.message.create).toHaveBeenCalledWith({
      data: { conversationId: 'conv-1', role: 'user', content: { content: 'hola', enAtencionHumana: true } },
    });
    expect(conversationService.responder).not.toHaveBeenCalled();
  });

  it('sin onboarding terminado, o con ventas sin productos, no contesta ni lee el mensaje', async () => {
    const { service, prisma, conversationService } = crearServicio();
    const sock = socketDeChat();

    vi.mocked(prisma.agent.findUnique).mockResolvedValue(null);
    await recibirMensaje(service, sock, 'hola', 'm-1');
    await vi.runAllTimersAsync();

    vi.mocked(prisma.agent.findUnique).mockResolvedValue({ tipoAsistente: 'ventas' } as never);
    vi.mocked(prisma.producto.count).mockResolvedValue(0);
    await recibirMensaje(service, sock, 'hola', 'm-2');
    await vi.runAllTimersAsync();

    expect(conversationService.responder).not.toHaveBeenCalled();
    expect(sock.readMessages).not.toHaveBeenCalled();
    expect(sock.sendMessage).not.toHaveBeenCalled();
  });

  it('ventas con al menos un producto activo atiende', async () => {
    const { service, prisma, conversationService } = crearServicio();
    vi.mocked(prisma.agent.findUnique).mockResolvedValue({ tipoAsistente: 'ventas' } as never);

    await recibirMensaje(service, socketDeChat(), 'hola', 'm-1');
    await vi.runAllTimersAsync();

    expect(prisma.producto.count).toHaveBeenCalledWith({ where: { userId: 'user-1', activo: true, ...SOLO_PAGO_UNICO }, take: 1 });
    expect(conversationService.responder).toHaveBeenCalled();
  });

  /** Una respuesta del cliente que cita el mensaje `citado`. */
  async function recibirRespuestaCitada(service: WhatsappService, sock: unknown, texto: string, citado: string) {
    await (
      prov(service) as unknown as { handleMessagesUpsert: (u: string, s: unknown, e: unknown) => Promise<void> }
    ).handleMessagesUpsert('user-1', sock, {
      type: 'notify',
      messages: [
        {
          key: { remoteJid: JID, fromMe: false, id: 'm-cita' },
          message: { extendedTextMessage: { text: texto, contextInfo: { stanzaId: citado } } },
        },
      ],
    });
  }

  it('le pasa al asistente el mensaje suyo que el cliente citó al responder', async () => {
    const { service, prisma, conversationService } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: 'Anotado', imagenes: [] });
    vi.mocked(prisma.mensajeEnviado.findFirst).mockResolvedValue({ texto: 'Colador con mango de madera\n$ 8.900' } as never);
    const sock = socketDeChat();

    await recibirRespuestaCitada(service, sock, 'quiero este', 'wamid.FOTO');
    await vi.runAllTimersAsync();

    // Se busca sólo en este comercio y este chat.
    expect(prisma.mensajeEnviado.findFirst).toHaveBeenCalledWith({
      where: { idExternoHash: huella('wamid.FOTO'), conversation: { userId: 'user-1', remoteJid: JID } },
      select: { texto: true },
    });
    expect(conversationService.responder).toHaveBeenCalledWith(
      'user-1',
      JID,
      `${PREFIJO_CITA}Colador con mango de madera $ 8.900»]\nquiero este`,
      expect.anything(),
    );
  });

  it('si no encuentra el mensaje citado, contesta el texto del cliente tal cual', async () => {
    const { service, conversationService } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: 'Dale', imagenes: [] });
    const sock = socketDeChat();

    await recibirRespuestaCitada(service, sock, 'este', 'wamid.DESCONOCIDO');
    await vi.runAllTimersAsync();

    expect(conversationService.responder).toHaveBeenCalledWith('user-1', JID, 'este', expect.anything());
  });

  it('espera a que el cliente termine de escribir y contesta la ráfaga entera de una vez', async () => {
    const { service, conversationService } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: 'Dale, ¿qué día?', imagenes: [] });
    const sock = socketDeChat();

    await recibirMensaje(service, sock, 'hola', 'm-1');
    await vi.advanceTimersByTimeAsync(1_000);
    // Se marca leído al segundo de llegar, sin esperar a la ráfaga.
    expect(sock.readMessages).toHaveBeenCalledWith([{ remoteJid: JID, fromMe: false, id: 'm-1' }]);
    await recibirMensaje(service, sock, 'quería un turno', 'm-2');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(conversationService.responder).not.toHaveBeenCalled();

    await vi.runAllTimersAsync();

    expect(conversationService.responder).toHaveBeenCalledOnce();
    expect(conversationService.responder).toHaveBeenCalledWith('user-1', JID, 'hola\nquería un turno', {
      cancelacion: expect.any(Cancelacion),
      yaGuardado: false,
    });
    expect(sock.readMessages).toHaveBeenCalledWith([{ remoteJid: JID, fromMe: false, id: 'm-2' }]);
    expect(sock.sendMessage).toHaveBeenCalledOnce();
  });

  it('muestra "escribiendo…" mientras arma la respuesta y lo apaga al terminar', async () => {
    const { service, conversationService } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: 'Listo', imagenes: [] });
    const sock = socketDeChat();

    await recibirMensaje(service, sock);
    await vi.runAllTimersAsync();

    const estados = sock.sendPresenceUpdate.mock.calls.map(([estado]) => estado);
    expect(estados[0]).toBe('composing');
    expect(estados.at(-1)).toBe('paused');
    expect(sock.sendPresenceUpdate).toHaveBeenCalledWith('composing', JID);
  });

  it('una respuesta con línea en blanco sale en varios mensajes, en orden', async () => {
    const { service, conversationService } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({
      texto: '¡Qué bueno que escribas!\n\nEl jueves tengo:\n* 10:00\n* 15:00',
      imagenes: [],
    });
    const sock = socketDeChat();

    await recibirMensaje(service, sock);
    await vi.runAllTimersAsync();

    expect(sock.sendMessage.mock.calls).toEqual([
      [JID, { text: '¡Qué bueno que escribas!' }],
      [JID, { text: 'El jueves tengo:\n* 10:00\n* 15:00' }],
    ]);
  });

  it('lo que llega mientras contesta espera a que termine esa respuesta', async () => {
    const { service, conversationService } = crearServicio();
    let terminarPrimera: (valor: { texto: string; imagenes: [] }) => void = () => undefined;
    vi.mocked(conversationService.responder)
      .mockImplementationOnce(() => new Promise((resolve) => (terminarPrimera = resolve)))
      .mockResolvedValueOnce({ texto: 'Segunda', imagenes: [] });
    const sock = socketDeChat();

    await recibirMensaje(service, sock, 'hola', 'm-1');
    await vi.advanceTimersByTimeAsync(ESPERA_RAFAGA_MS);
    await recibirMensaje(service, sock, 'y otra cosa', 'm-2');
    await vi.advanceTimersByTimeAsync(ESPERA_RAFAGA_MS);
    expect(conversationService.responder).toHaveBeenCalledOnce();

    terminarPrimera({ texto: 'Primera', imagenes: [] });
    await vi.runAllTimersAsync();

    expect(conversationService.responder).toHaveBeenCalledTimes(2);
    expect(vi.mocked(conversationService.responder).mock.calls[1][2]).toBe('y otra cosa');
    expect(sock.sendMessage.mock.calls.map(([, contenido]) => contenido)).toEqual([
      { text: 'Primera' },
      { text: 'Segunda' },
    ]);
  });

  it('si llega otro mensaje mientras se arma la respuesta, la descarta y contesta todo junto', async () => {
    const { service, conversationService } = crearServicio();
    vi.mocked(conversationService.responder)
      .mockImplementationOnce(
        (_u, _j, _t, opciones) =>
          new Promise((_resolve, reject) =>
            opciones?.cancelacion?.signal.addEventListener('abort', () => reject(new VueltaCancelada())),
          ),
      )
      .mockResolvedValueOnce({ texto: 'Te contesto las dos cosas', imagenes: [] });
    const sock = socketDeChat();

    await recibirMensaje(service, sock, 'hola', 'm-1');
    await vi.advanceTimersByTimeAsync(ESPERA_RAFAGA_MS);
    expect(conversationService.responder).toHaveBeenCalledOnce();

    await recibirMensaje(service, sock, 'y otra cosa', 'm-2');
    await vi.runAllTimersAsync();

    expect(conversationService.responder).toHaveBeenCalledTimes(2);
    expect(vi.mocked(conversationService.responder).mock.calls[1][2]).toBe('hola\ny otra cosa');
    expect(sock.sendMessage.mock.calls.map(([, contenido]) => contenido)).toEqual([{ text: 'Te contesto las dos cosas' }]);
  });

  it('manda las fotos que eligió el asistente antes del texto', async () => {
    const { service, conversationService, imagenes } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({
      texto: '¿Es lo que buscabas?',
      imagenes: [
        { productoId: 'p-1', nombre: 'Mate' },
        { productoId: 'p-1', imagenId: 'img-2', nombre: 'Mate' },
      ],
    });
    const datos = Buffer.from([0xff, 0xd8, 0xff]);
    vi.mocked(imagenes.paraEnviar).mockResolvedValue({ datos, nombre: 'Mate de calabaza' });
    const sock = socketDeChat();

    await recibirMensaje(service, sock);
    await vi.runAllTimersAsync();

    // La principal sin imagenId; la de detalle, por su id.
    expect(vi.mocked(imagenes.paraEnviar).mock.calls).toEqual([
      ['user-1', 'p-1', undefined],
      ['user-1', 'p-1', 'img-2'],
    ]);
    expect(sock.sendMessage.mock.calls).toEqual([
      [JID, { image: datos, mimetype: 'image/jpeg', caption: 'Mate de calabaza' }],
      [JID, { image: datos, mimetype: 'image/jpeg', caption: 'Mate de calabaza' }],
      [JID, { text: '¿Es lo que buscabas?' }],
    ]);
  });

  it('cada foto espera a que le llegue al cliente antes de lo que sigue, con un tope entre todas', async () => {
    const { service, conversationService, imagenes } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({
      texto: '¿Cuál te interesa?',
      imagenes: [
        { productoId: 'p-1', nombre: 'Olla' },
        { productoId: 'p-2', nombre: 'Sartén' },
      ],
    });
    vi.mocked(imagenes.paraEnviar).mockResolvedValue({ datos: Buffer.from([0xff]), nombre: 'Producto' });
    const sock = socketDeChat();

    await recibirMensaje(service, sock);
    await vi.runAllTimersAsync();

    // El texto no espera: lo que importa es que no se adelante a las fotos.
    expect(prov(service).esperas).toEqual([
      { tipo: 'imagen', ms: ESPERA_ENTREGA_FOTOS_MS },
      { tipo: 'imagen', ms: ESPERA_ENTREGA_FOTOS_MS },
    ]);
  });

  it('si una foto falla o ya no existe, el texto sale igual', async () => {
    const { service, conversationService, imagenes } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({
      texto: 'Ahí va.',
      imagenes: [
        { productoId: 'p-borrado', nombre: 'Viejo' },
        { productoId: 'p-1', nombre: 'Mate' },
      ],
    });
    vi.mocked(imagenes.paraEnviar).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('se cayó la base'));
    const sock = socketDeChat();

    await recibirMensaje(service, sock);
    await vi.runAllTimersAsync();

    expect(sock.sendMessage).toHaveBeenCalledOnce();
    expect(sock.sendMessage).toHaveBeenCalledWith(JID, { text: 'Ahí va.' });
  });

  it('vencida: no invoca al grafo, no manda nada ni marca el mensaje como leído', async () => {
    const { service, conversationService, subscriptionService } = crearServicio();
    vi.mocked(subscriptionService.asistenteActivo).mockResolvedValue(false);
    const sock = socketDeChat();

    await recibirMensaje(service, sock);
    await vi.runAllTimersAsync();

    expect(sock.sendMessage).not.toHaveBeenCalled();
    esperarSinAtencion(sock, conversationService.responder);
  });

  it('fuera del horario de atención: silencio, sin grafo ni leído ni "escribiendo…"', async () => {
    const { service, conversationService, horarioAtencion } = crearServicio();
    horarioAtencion.atencion.mockResolvedValue('ignorar');
    const sock = socketDeChat();

    await recibirMensaje(service, sock);
    await vi.runAllTimersAsync();

    expect(horarioAtencion.atencion).toHaveBeenCalledWith('user-1', JID, expect.any(Date));
    expect(sock.sendMessage).not.toHaveBeenCalled();
    esperarSinAtencion(sock, conversationService.responder);
  });

  it('fuera del horario de atención, un chat ya iniciado recibe el aviso y nada más', async () => {
    const { service, conversationService, horarioAtencion } = crearServicio();
    horarioAtencion.atencion.mockResolvedValue('avisar');
    const sock = socketDeChat();

    await recibirMensaje(service, sock);
    await vi.runAllTimersAsync();

    expect(sock.sendMessage).toHaveBeenCalledTimes(1);
    expect(sock.sendMessage).toHaveBeenCalledWith(JID, { text: AVISO_FUERA_DE_HORARIO });
    esperarSinAtencion(sock, conversationService.responder);
  });

  it('si el aviso no sale, no rompe la recepción', async () => {
    const { service, conversationService, horarioAtencion } = crearServicio();
    horarioAtencion.atencion.mockResolvedValue('avisar');
    const sock = socketDeChat();
    sock.sendMessage.mockRejectedValue(new Error('socket caído'));

    await expect(recibirMensaje(service, sock)).resolves.not.toThrow();
    await vi.runAllTimersAsync();

    expect(conversationService.responder).not.toHaveBeenCalled();
  });

  it('vencida: ni siquiera consulta el horario', async () => {
    const { service, subscriptionService, horarioAtencion } = crearServicio();
    vi.mocked(subscriptionService.asistenteActivo).mockResolvedValue(false);

    await recibirMensaje(service, socketDeChat());
    await vi.runAllTimersAsync();

    expect(horarioAtencion.atencion).not.toHaveBeenCalled();
  });
});

/** Socket falso con lo que usa el servicio: creds vinculadas y los métodos de cierre. */
describe('WhatsappService — anuncios e imágenes de clientes (LAU-103)', () => {
  const JID_CLIENTE = '5491177778888@s.whatsapp.net';
  const MEDIA = {
    url: 'https://mmg.whatsapp.net/v/t62.7118-24/456_n.enc?ccb=11-4',
    directPath: '/v/t62.7118-24/456_n.enc?ccb=11-4',
  };
  const ANUNCIO = {
    sourceId: '120210000000000001',
    sourceType: 'ad',
    title: 'Rinconero brick 3c',
    body: 'Sillón con envío incluido',
    ctwaClid: 'clid-que-no-se-guarda',
  };

  beforeEach(() => {
    vi.useFakeTimers();
    descargaDeMedia.mockReset().mockImplementation(async () => Readable.from([Buffer.from('jpeg')]) as never);
  });
  afterEach(() => vi.useRealTimers());

  function socket() {
    return {
      sendMessage: vi.fn().mockResolvedValue(undefined),
      readMessages: vi.fn().mockResolvedValue(undefined),
      sendPresenceUpdate: vi.fn().mockResolvedValue(undefined),
      presenceSubscribe: vi.fn().mockResolvedValue(undefined),
    };
  }

  async function recibir(service: WhatsappService, sock: unknown, message: Record<string, unknown>) {
    (prov(service) as unknown as { sockets: Map<string, unknown> }).sockets.set('user-1', sock);
    const recepcion = (
      prov(service) as unknown as { handleMessagesUpsert: (u: string, s: unknown, e: unknown) => Promise<void> }
    ).handleMessagesUpsert('user-1', sock, {
      type: 'notify',
      messages: [{ key: { remoteJid: JID_CLIENTE, fromMe: false, id: 'x-1' }, message }],
    });
    await vi.runAllTimersAsync();
    await recepcion;
  }

  it('registra el anuncio del primer mensaje y lo pasa a la conversación al contestar', async () => {
    const { service, conversationService, anuncios } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: '¡Hola!', imagenes: [] });

    await recibir(service, socket(), {
      extendedTextMessage: { text: '¡Hola! Quiero más información.', contextInfo: { externalAdReply: ANUNCIO } },
    });

    expect(anuncios.registrar).toHaveBeenCalledWith(
      'user-1',
      JID_CLIENTE,
      expect.objectContaining({ sourceId: ANUNCIO.sourceId, titulo: 'Rinconero brick 3c' }),
      undefined,
    );
    expect(JSON.stringify(anuncios.registrar.mock.calls[0])).not.toContain('clid-que-no-se-guarda');
    expect(conversationService.responder).toHaveBeenCalledWith(
      'user-1',
      JID_CLIENTE,
      '¡Hola! Quiero más información.',
      expect.objectContaining({ anuncioId: 'anuncio-1' }),
    );
  });

  it('un mensaje sin anuncio no registra nada', async () => {
    const { service, conversationService, anuncios } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: '¡Hola!', imagenes: [] });

    await recibir(service, socket(), { conversation: 'Como el sillón de la propaganda' });

    expect(anuncios.registrar).not.toHaveBeenCalled();
    expect(vi.mocked(conversationService.responder).mock.calls[0]![3]).not.toHaveProperty('anuncioId');
  });

  it('en una cuenta de agenda no registra el anuncio', async () => {
    const { service, conversationService, anuncios, prisma } = crearServicio();
    vi.mocked(prisma.agent.findUnique).mockResolvedValue({ tipoAsistente: 'agenda' } as never);
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: '¡Hola!', imagenes: [] });

    await recibir(service, socket(), {
      extendedTextMessage: { text: 'Hola', contextInfo: { externalAdReply: ANUNCIO } },
    });

    expect(anuncios.registrar).not.toHaveBeenCalled();
    expect(conversationService.responder).toHaveBeenCalled();
  });

  it('si falla el registro del anuncio, contesta igual', async () => {
    const { service, conversationService, anuncios } = crearServicio();
    anuncios.registrar.mockRejectedValue(new Error('base caída'));
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: '¡Hola!', imagenes: [] });

    await recibir(service, socket(), {
      extendedTextMessage: { text: 'Hola', contextInfo: { externalAdReply: ANUNCIO } },
    });

    expect(conversationService.responder).toHaveBeenCalledWith('user-1', JID_CLIENTE, 'Hola', expect.anything());
  });

  it('una cuenta vencida no registra el anuncio ni baja nada', async () => {
    const { service, anuncios, subscriptionService } = crearServicio();
    vi.mocked(subscriptionService.asistenteActivo).mockResolvedValue(false);

    await recibir(service, socket(), {
      extendedTextMessage: { text: 'Hola', contextInfo: { externalAdReply: ANUNCIO } },
    });

    expect(anuncios.registrar).not.toHaveBeenCalled();
    expect(descargaDeMedia).not.toHaveBeenCalled();
  });

  it('describe una imagen del cliente y se la pasa al asistente como dato, con el epígrafe', async () => {
    const { service, conversationService, vision } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: 'Es el Rinconero', imagenes: [] });

    await recibir(service, socket(), { imageMessage: { ...MEDIA, mimetype: 'image/jpeg', caption: 'este' } });

    expect(vision.describir).toHaveBeenCalledWith(Buffer.from('jpeg'));
    expect(conversationService.responder).toHaveBeenCalledWith(
      'user-1',
      JID_CLIENTE,
      `${PREFIJO_IMAGEN}Un sillón gris con el texto "Rinconero brick 3c"\nTexto del cliente: este`,
      expect.anything(),
    );
  });

  it('una imagen que no se pudo ver llega como tal, para que el asistente pida una aclaración', async () => {
    const { service, conversationService, vision } = crearServicio();
    vision.describir.mockRejectedValue(new Error('OpenRouter respondió 503'));
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: '¿Me contás cuál?', imagenes: [] });

    await recibir(service, socket(), { imageMessage: { ...MEDIA, mimetype: 'image/jpeg' } });

    expect(conversationService.responder).toHaveBeenCalledWith('user-1', JID_CLIENTE, IMAGEN_NO_VISTA, expect.anything());
  });

  it('no descarga una imagen de otro host ni una más pesada que el tope', async () => {
    const { service, conversationService, vision } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: '¿Me contás cuál?', imagenes: [] });

    await recibir(service, socket(), {
      imageMessage: { url: 'https://169.254.169.254/latest', directPath: '/latest', mimetype: 'image/jpeg' },
    });
    await recibir(service, socket(), { imageMessage: { ...MEDIA, mimetype: 'image/jpeg', fileLength: MAX_BYTES_IMAGEN + 1 } });

    expect(descargaDeMedia).not.toHaveBeenCalled();
    expect(vision.describir).not.toHaveBeenCalled();
  });
});

describe('WhatsappService — canal por comercio: pausa, proveedor y un único emisor (LAU-110)', () => {
  const JID = '5491133334444@s.whatsapp.net';
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function socketDeChat() {
    return {
      sendMessage: vi.fn().mockResolvedValue(undefined),
      readMessages: vi.fn().mockResolvedValue(undefined),
      sendPresenceUpdate: vi.fn().mockResolvedValue(undefined),
      presenceSubscribe: vi.fn().mockResolvedValue(undefined),
    };
  }

  function recibir(service: WhatsappService, sock: unknown, texto: string, id: string) {
    (prov(service) as unknown as { sockets: Map<string, unknown> }).sockets.set('user-1', sock);
    return (prov(service) as unknown as { handleMessagesUpsert: (u: string, s: unknown, e: unknown) => Promise<void> }).handleMessagesUpsert(
      'user-1',
      sock,
      { type: 'notify', messages: [{ key: { remoteJid: JID, fromMe: false, id }, message: { conversation: texto } }] },
    );
  }

  /** Un chat que ya existe y atiende el asistente: ahí se guarda lo que no se contesta. */
  function conChatExistente(prisma: PrismaService) {
    vi.mocked(prisma.conversation.findUnique).mockResolvedValue({ id: 'conv-1', atencion: 'asistente' } as never);
  }

  const guardadoParaElDueno = (texto: string) => ({
    data: { conversationId: 'conv-1', role: 'user', content: { content: texto, enAtencionHumana: true } },
  });

  it('una cuenta sin canal configurado atiende por la API oficial', async () => {
    const { service, conversationService } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: 'Hola', imagenes: [] });
    const sock = socketDeChat();

    await recibir(service, sock, 'hola', 'c-1');
    await vi.runAllTimersAsync();

    expect(conversationService.responder).toHaveBeenCalledOnce();
    expect(sock.sendMessage).toHaveBeenCalledExactlyOnceWith(JID, { text: 'Hola' });
    expect(await service.status('user-1')).toMatchObject({ proveedor: 'cloud', automatizacionPausada: false, fallo: null });
  });

  it('en pausa no contesta, no marca leído y guarda el mensaje para el dueño', async () => {
    const { service, prisma, conversationService } = crearServicio();
    conChatExistente(prisma);
    const sock = socketDeChat();

    await service.pausarAutomatizacion('user-1', true);
    await recibir(service, sock, '¿tenés stock?', 'c-1');
    await vi.runAllTimersAsync();

    expect(conversationService.responder).not.toHaveBeenCalled();
    expect(sock.readMessages).not.toHaveBeenCalled();
    expect(sock.sendPresenceUpdate).not.toHaveBeenCalled();
    expect(sock.sendMessage).not.toHaveBeenCalled();
    expect(prisma.message.create).toHaveBeenCalledExactlyOnceWith(guardadoParaElDueno('¿tenés stock?'));
  });

  it('en pausa una cuenta vencida no transcribe audios', async () => {
    const { service, prisma, subscriptionService, transcripcion } = crearServicio();
    conChatExistente(prisma);
    vi.mocked(subscriptionService.asistenteActivo).mockResolvedValue(false);
    const sock = socketDeChat();
    (prov(service) as unknown as { sockets: Map<string, unknown> }).sockets.set('user-1', sock);

    await service.pausarAutomatizacion('user-1', true);
    await (prov(service) as unknown as { handleMessagesUpsert: (u: string, s: unknown, e: unknown) => Promise<void> }).handleMessagesUpsert(
      'user-1',
      sock,
      {
        type: 'notify',
        messages: [
          {
            key: { remoteJid: JID, fromMe: false, id: 'a-1' },
            message: { audioMessage: { url: 'https://mmg.whatsapp.net/x.enc', directPath: '/x.enc', mimetype: 'audio/ogg', seconds: 5 } },
          },
        ],
      },
    );
    await vi.runAllTimersAsync();

    expect(descargaDeMedia).not.toHaveBeenCalled();
    expect(transcripcion.transcribir).not.toHaveBeenCalled();
    expect(prisma.message.create).not.toHaveBeenCalled();
  });

  it('en pausa un evento repetido no se guarda dos veces', async () => {
    const { service, prisma } = crearServicio();
    conChatExistente(prisma);
    const sock = socketDeChat();

    await service.pausarAutomatizacion('user-1', true);
    await Promise.all([recibir(service, sock, 'hola', 'c-1'), recibir(service, sock, 'hola', 'c-1')]);
    await recibir(service, sock, 'hola', 'c-1');
    await vi.runAllTimersAsync();

    expect(prisma.message.create).toHaveBeenCalledOnce();
  });

  it('el mismo evento entregado dos veces a la vez se contesta una sola vez', async () => {
    const { service, conversationService } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: 'Hola', imagenes: [] });
    const sock = socketDeChat();

    await Promise.all([recibir(service, sock, 'hola', 'c-1'), recibir(service, sock, 'hola', 'c-1')]);
    await vi.runAllTimersAsync();

    expect(conversationService.responder).toHaveBeenCalledExactlyOnceWith('user-1', JID, 'hola', expect.anything());
    expect(sock.sendMessage).toHaveBeenCalledOnce();
  });

  it('al reanudar vuelve a contestar lo que llega', async () => {
    const { service, conversationService } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: 'Hola', imagenes: [] });
    const sock = socketDeChat();

    await service.pausarAutomatizacion('user-1', true);
    await service.pausarAutomatizacion('user-1', false);
    await recibir(service, sock, 'hola', 'c-1');
    await vi.runAllTimersAsync();

    expect(conversationService.responder).toHaveBeenCalledOnce();
    expect(sock.sendMessage).toHaveBeenCalledOnce();
  });

  it('pausar con la ráfaga esperando: no sale nada y el mensaje queda para el dueño', async () => {
    const { service, prisma, conversationService } = crearServicio();
    conChatExistente(prisma);
    const sock = socketDeChat();

    await recibir(service, sock, 'quiero dos', 'c-1');
    await vi.advanceTimersByTimeAsync(1_000);
    await service.pausarAutomatizacion('user-1', true);
    await vi.runAllTimersAsync();

    expect(conversationService.responder).not.toHaveBeenCalled();
    expect(sock.sendMessage).not.toHaveBeenCalled();
    expect(prisma.message.create).toHaveBeenCalledExactlyOnceWith(guardadoParaElDueno('quiero dos'));
  });

  it('pausar mientras se arma la respuesta la corta y deja el mensaje para el dueño', async () => {
    const { service, prisma, conversationService } = crearServicio();
    conChatExistente(prisma);
    vi.mocked(conversationService.responder).mockImplementation(
      (_u, _j, _t, opciones) =>
        new Promise((_, rechazar) => opciones!.cancelacion!.signal.addEventListener('abort', () => rechazar(new VueltaCancelada()))),
    );
    const sock = socketDeChat();

    await recibir(service, sock, 'quiero dos', 'c-1');
    await vi.advanceTimersByTimeAsync(ESPERA_RAFAGA_MS + 100);
    expect(conversationService.responder).toHaveBeenCalledOnce();

    await service.pausarAutomatizacion('user-1', true);
    await vi.runAllTimersAsync();

    expect(sock.sendMessage).not.toHaveBeenCalled();
    expect(conversationService.responder).toHaveBeenCalledOnce();
    expect(prisma.message.create).toHaveBeenCalledExactlyOnceWith(guardadoParaElDueno('quiero dos'));
  });

  it('pausar con la respuesta ya comprometida: lo que faltaba mandar no sale', async () => {
    const { service, conversationService } = crearServicio();
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: 'Primera parte.\n\nSegunda parte.', imagenes: [] });
    const sock = socketDeChat();
    sock.sendMessage.mockImplementationOnce(async () => {
      await service.pausarAutomatizacion('user-1', true);
      return undefined;
    });

    await recibir(service, sock, 'hola', 'c-1');
    await vi.runAllTimersAsync();

    expect(sock.sendMessage).toHaveBeenCalledExactlyOnceWith(JID, { text: 'Primera parte.' });
  });

  it('cambiar de proveedor con mensajes esperando: no salen por ninguno y quedan para el dueño', async () => {
    const { service, prisma, conversationService } = crearServicio();
    conChatExistente(prisma);
    vi.mocked(conversationService.responder).mockResolvedValue({ texto: 'Hola', imagenes: [] });
    const sock = socketDeChat();

    await recibir(service, sock, 'hola', 'c-1');
    await service.cambiarProveedor('user-1', 'cloud');
    await vi.runAllTimersAsync();

    expect(conversationService.responder).not.toHaveBeenCalled();
    expect(sock.sendMessage).not.toHaveBeenCalled();
    expect(prisma.message.create).toHaveBeenCalledExactlyOnceWith(guardadoParaElDueno('hola'));

    // Lo que llega después del cambio se atiende con la generación nueva.
    await recibir(service, sock, 'sigo acá', 'c-2');
    await vi.runAllTimersAsync();
    expect(sock.sendMessage).toHaveBeenCalledExactlyOnceWith(JID, { text: 'Hola' });
  });

  it('lo que llega por un proveedor que no es el del comercio se ignora entero', async () => {
    const { service, canales, prisma, conversationService } = crearServicio();
    (canales as unknown as { cache: Map<string, unknown> }).cache.set('user-1', {
      proveedor: 'oficial',
      automatizacionPausada: false,
      generacion: 3,
      fallo: null,
    });
    const sock = socketDeChat();

    await recibir(service, sock, 'hola', 'c-1');
    await vi.runAllTimersAsync();

    expect(prisma.mensajeRecibido.createMany).not.toHaveBeenCalled();
    expect(conversationService.responder).not.toHaveBeenCalled();
    expect(sock.sendMessage).not.toHaveBeenCalled();
  });

  it('en pausa el aviso de pago no sale, pero el dueño sí puede escribir desde el panel', async () => {
    const { service } = crearServicio();
    const sock = socketDeChat();
    (prov(service) as unknown as { sockets: Map<string, unknown> }).sockets.set('user-1', sock);

    await service.pausarAutomatizacion('user-1', true);

    expect(await service.enviarAlCliente('user-1', JID, 'Tu pago se aprobó')).toBe(false);
    expect(await service.contestarPendientes('user-1', JID, 'hola')).toBe(false);
    expect(await service.enviarDesdePanel('user-1', JID, { texto: 'Te escribo yo' })).toBe(true);
    expect(sock.sendMessage).toHaveBeenCalledExactlyOnceWith(JID, { text: 'Te escribo yo' });
  });

  it('cuando WhatsApp deja de aceptar la sesión, el fallo queda a la vista del dueño', async () => {
    const { service, prisma } = crearServicio();

    service.fallo('user-1', 'cloud', 'volver_a_vincular');
    await vi.runAllTimersAsync();

    expect(prisma.canalWhatsapp.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ create: expect.objectContaining({ userId: 'user-1', ultimoFallo: 'volver_a_vincular' }) }),
    );
    expect((await service.status('user-1')).fallo).toBe('volver_a_vincular');
  });
});

describe('WhatsappService — API oficial (Cloud API)', () => {
  const cloudDe = (service: WhatsappService) => (service as unknown as { cloud: CloudProveedor }).cloud;

  it('conectar por la oficial pasa el comercio a ese proveedor', async () => {
    const { service, canales } = crearServicio();
    const conectar = vi.spyOn(cloudDe(service), 'conectar').mockResolvedValue({ linked: true, phoneNumber: '549' });
    vi.spyOn(cloudDe(service), 'status').mockResolvedValue({ linked: true, phoneNumber: '549' });

    const status = await service.conectarCloud('user-1', { codigo: 'c', wabaId: '1', phoneNumberId: '2', coexistencia: true });

    expect(conectar).toHaveBeenCalledOnce();
    expect((await canales.estado('user-1')).proveedor).toBe('cloud');
    expect(status).toMatchObject({ linked: true, proveedor: 'cloud' });
  });

  const ALTA = { codigo: 'c', wabaId: '1', phoneNumberId: '2', coexistencia: true };

  function conectado() {
    const servicio = crearServicio();
    vi.spyOn(cloudDe(servicio.service), 'conectar').mockResolvedValue({ linked: true, phoneNumber: '549' });
    vi.spyOn(cloudDe(servicio.service), 'status').mockResolvedValue({ linked: true, phoneNumber: '549' });
    return servicio;
  }

  it('la primera conexión con Meta le avisa a un asistente de ventas que configure sus plantillas', async () => {
    const { service, notificaciones } = conectado();

    await service.conectarCloud('user-1', ALTA);

    expect(notificaciones.avisar).toHaveBeenCalledOnce();
    expect(notificaciones.avisar).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ tipo: 'configurar_plantillas', enlace: '/plantillas', clave: 'configurar-plantillas' }),
    );
  });

  it('también avisa si cambió de cuenta de WhatsApp Business, pero no al reconectar la misma', async () => {
    const { service, notificaciones, prisma } = conectado();
    vi.mocked(prisma.cuentaWhatsappCloud.findUnique).mockResolvedValueOnce({ wabaId: '1' } as never);
    await service.conectarCloud('user-1', ALTA);
    expect(notificaciones.avisar).not.toHaveBeenCalled();

    vi.mocked(prisma.cuentaWhatsappCloud.findUnique).mockResolvedValueOnce({ wabaId: 'otra' } as never);
    await service.conectarCloud('user-1', ALTA);
    expect(notificaciones.avisar).toHaveBeenCalledOnce();
  });

  it('a un asistente de agenda no le avisa: no tiene pantalla de plantillas', async () => {
    const { service, notificaciones, prisma } = conectado();
    vi.mocked(prisma.agent.findUnique).mockResolvedValue({ tipoAsistente: 'agenda' } as never);

    await service.conectarCloud('user-1', ALTA);

    expect(notificaciones.avisar).not.toHaveBeenCalled();
  });

  it('si el aviso falla, la conexión igual queda hecha', async () => {
    const { service, notificaciones } = conectado();
    vi.mocked(notificaciones.avisar).mockRejectedValueOnce(new Error('db caída'));

    await expect(service.conectarCloud('user-1', ALTA)).resolves.toMatchObject({ linked: true, proveedor: 'cloud' });
  });

  it('si Meta rechaza la conexión, no avisa nada', async () => {
    const { service, notificaciones } = crearServicio();
    vi.spyOn(cloudDe(service), 'conectar').mockRejectedValue(new Error('rechazada'));

    await expect(service.conectarCloud('user-1', ALTA)).rejects.toThrow('rechazada');
    expect(notificaciones.avisar).not.toHaveBeenCalled();
  });
});
