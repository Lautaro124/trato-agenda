import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { decryptToken, encryptToken } from '../../auth/token-crypto.js';
import type { Env } from '../../config/env.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { recordarMensajeEnviado, textoParaCitar } from '../mensajes-citados.js';
import { claveDelId, idDeWhatsapp, resolverChat } from '../proveedor/contacto.js';
import type {
  ContenidoEntrante,
  ContenidoSaliente,
  EntranteCanal,
  MediaEntrante,
  ProveedorWhatsapp,
  ReceptorCanal,
  SesionCanal,
} from '../proveedor/proveedor.js';
import type { WhatsappStatus } from '../whatsapp.types.js';
import { ErrorDeGraph, GraphClient } from './graph.client.js';
import {
  definicionDePlantilla,
  estadoDePlantilla,
  IDIOMA_PLANTILLAS,
  PLANTILLA_PAGO,
  ventanaAbierta,
  type EstadoPlantilla,
  type PlantillaDeMeta,
  type PlantillaEnviable,
} from './plantilla-pago.js';
import { esIdDeMeta, type ContenidoCloud, type EstadoDeEnvio, type EventoCloud } from './webhook.js';

/** Ids de lo que mandó Trato que se recuerdan por cuenta, para reconocer su eco. */
const MAX_ENVIADOS_RECORDADOS = 500;
/** Estados de envío que llegaron antes de que alguien empezara a esperarlos (el webhook puede ganarle a la respuesta del POST). */
const MAX_ESTADOS_ADELANTADOS = 500;
/** El "escribiendo…" de la Cloud API dura hasta 25 s: no se pide más seguido que esto. */
const RENOVAR_ESCRIBIENDO_MS = 20_000;

/** Lo que manda el navegador al terminar Embedded Signup. */
export type AltaCloud = {
  codigo: string;
  wabaId: string;
  phoneNumberId: string;
  /** El número sigue en la app WhatsApp Business del celular: no se registra. */
  coexistencia: boolean;
  /** PIN de verificación en dos pasos (6 dígitos), sólo sin Coexistence. */
  pin?: string;
};

/** Un número conectado, ya descifrado. Vive en memoria mientras dura el proceso. */
type CuentaCloud = {
  userId: string;
  wabaId: string;
  phoneNumberId: string;
  telefono: string;
  token: string;
  coexistencia: boolean;
  numeroDesde: Date;
  /** Sólo la sesión de pruebas tiene un destinatario único. */
  permitido?: string;
};

function permitidoEnPrueba(cuenta: CuentaCloud, crudo: string): boolean {
  if (!cuenta.permitido) return true;
  const id = idDeWhatsapp(crudo);
  return !!id && claveDelId(id) === claveDelId(cuenta.permitido);
}

/** El chat no tiene un número al que escribirle: no se llegó a llamar a Meta. */
export class SinDestinatario extends Error {}

/**
 * La API oficial de WhatsApp (Cloud API), con el número conectado por
 * Embedded Signup. No hay socket ni QR: Meta manda lo que llega por webhook y
 * se contesta por HTTP. Las cuentas conectadas se cargan al arrancar y se
 * mantienen en memoria (la API corre con una sola réplica), así
 * `sesionVinculada` es sincrónico.
 */
@Injectable()
export class CloudProveedor implements ProveedorWhatsapp, OnModuleInit {
  readonly id = 'cloud' as const;
  private readonly logger = new Logger(CloudProveedor.name);
  private receptor: ReceptorCanal | undefined;
  private readonly porUsuario = new Map<string, CuentaCloud>();
  private readonly porNumero = new Map<string, CuentaCloud>();
  private readonly sesiones = new WeakMap<CuentaCloud, SesionCloud>();
  private readonly altasEnCurso = new Set<string>();
  /** Plantillas que se están creando, por WABA y nombre: dos pedidos juntos comparten el mismo. */
  private readonly preparando = new Map<string, Promise<EstadoPlantilla>>();
  private readonly oyentesDeEstados: ((userId: string, estado: EstadoDeEnvio) => void)[] = [];
  /** Envíos cuya entrega alguien está esperando (`esperarEntrega`), por id de Meta. */
  private readonly esperandoEntrega = new Map<string, () => void>();
  /** Ids de Meta con estado ya recibido, por si alguien lo espera después. Sólo ids. */
  private readonly estadosAdelantados = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
    private readonly graph: GraphClient,
  ) {}

  get configurado(): boolean {
    return this.graph.configurado;
  }

  async onModuleInit(): Promise<void> {
    const prueba = this.config.get('whatsappPrueba', { infer: true });
    if (prueba) {
      // No cargar ni modificar las vinculaciones persistentes, aun si falla Meta.
      try {
        const { email, permitido, wabaId, phoneNumberId, token } = prueba;
        const usuario = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
        if (!usuario) throw new Error('Comercio de prueba inexistente');
        const numeros = await this.graph.numerosDeWaba(wabaId, token);
        const telefono = idDeWhatsapp(numeros.find((n) => n.id === phoneNumberId)?.telefono);
        if (!telefono || claveDelId(telefono) === claveDelId(permitido)) {
          throw new Error('Número de prueba inválido');
        }
        this.recordar({ userId: usuario.id, wabaId, phoneNumberId, telefono, token, permitido,
          coexistencia: false, numeroDesde: new Date() });
        this.logger.log('WhatsApp de prueba listo para un único destinatario.');
      } catch (error) {
        this.logger.error(`WhatsApp de prueba desactivado. Revisá comercio, token y número de la WABA (${resumen(error)}).`);
      }
      return;
    }
    const filas = await this.prisma.cuentaWhatsappCloud.findMany().catch((error: unknown) => {
      this.logger.error(`No se pudieron cargar los números de la API oficial: ${(error as Error).name}`);
      return [];
    });
    for (const fila of filas) {
      try {
        this.recordar({ ...fila, token: decryptToken(fila.tokenCifrado, this.clave()) });
      } catch {
        this.logger.error(`No se pudo descifrar el token de la API oficial de ${fila.userId}.`);
      }
    }
  }

  private clave(): string {
    return this.config.get('TOKEN_ENCRYPTION_KEY', { infer: true });
  }

  private recordar(cuenta: CuentaCloud): void {
    this.olvidar(cuenta.userId);
    this.porUsuario.set(cuenta.userId, cuenta);
    this.porNumero.set(cuenta.phoneNumberId, cuenta);
  }

  private olvidar(userId: string): void {
    const previa = this.porUsuario.get(userId);
    if (!previa) return;
    this.porUsuario.delete(userId);
    if (this.porNumero.get(previa.phoneNumberId) === previa) this.porNumero.delete(previa.phoneNumberId);
  }

  /** Si `cuenta` sigue siendo la conexión del comercio (no se desconectó ni la reemplazó otra). */
  vigente(cuenta: CuentaCloud): boolean {
    return this.porUsuario.get(cuenta.userId) === cuenta;
  }

  escuchar(receptor: ReceptorCanal): void {
    this.receptor = receptor;
  }

  /** Quién se entera de si lo que Meta aceptó llegó o falló. No tiene que lanzar. */
  escucharEstados(oyente: (userId: string, estado: EstadoDeEnvio) => void): void {
    this.oyentesDeEstados.push(oyente);
  }

  /**
   * Espera a que Meta avise que el mensaje `id` llegó o falló, hasta `ms`. Nunca
   * falla: si no avisa a tiempo, sigue igual (el cliente puede estar sin señal).
   */
  esperarEntrega(id: string, ms: number): Promise<void> {
    if (this.estadosAdelantados.delete(id) || ms <= 0) return Promise.resolve();
    return new Promise((resolver) => {
      const terminar = () => {
        clearTimeout(plazo);
        this.esperandoEntrega.delete(id);
        resolver();
      };
      const plazo = setTimeout(terminar, ms);
      this.esperandoEntrega.set(id, terminar);
    });
  }

  private avisarEstado(id: string): void {
    const terminar = this.esperandoEntrega.get(id);
    if (terminar) return terminar();
    this.estadosAdelantados.add(id);
    if (this.estadosAdelantados.size > MAX_ESTADOS_ADELANTADOS) {
      this.estadosAdelantados.delete(this.estadosAdelantados.values().next().value!);
    }
  }

  sesionVinculada(userId: string): SesionCloud | null {
    const cuenta = this.porUsuario.get(userId);
    return cuenta ? this.sesionDe(cuenta) : null;
  }

  /** Busca la plantilla en la WABA de la sesión y la crea sólo si no existe. */
  prepararPlantilla(sesion: SesionCloud, plantilla: PlantillaEnviable): Promise<EstadoPlantilla> {
    const clave = `${sesion.wabaId}\n${plantilla.nombre}`;
    const enCurso = this.preparando.get(clave);
    if (enCurso) return enCurso;
    const tarea = sesion.prepararPlantilla(plantilla).finally(() => this.preparando.delete(clave));
    this.preparando.set(clave, tarea);
    return tarea;
  }

  private sesionDe(cuenta: CuentaCloud): SesionCloud {
    let sesion = this.sesiones.get(cuenta);
    if (!sesion) {
      sesion = new SesionCloud(cuenta, this, this.graph, this.prisma);
      this.sesiones.set(cuenta, sesion);
    }
    return sesion;
  }

  status(userId: string): Promise<WhatsappStatus> {
    const cuenta = this.porUsuario.get(userId);
    return Promise.resolve({ linked: Boolean(cuenta), phoneNumber: cuenta?.telefono ?? null });
  }

  /**
   * Conecta el número que el comercio eligió en Embedded Signup. Nada de lo
   * que manda el navegador se cree: el código se canjea acá y el número tiene
   * que estar en la WABA que ve ese token. El número no puede ser de otra
   * cuenta de Trato.
   */
  async conectar(userId: string, alta: AltaCloud): Promise<WhatsappStatus> {
    if (this.config.get('whatsappPrueba', { infer: true })) throw new ConflictException('WhatsApp está en modo de prueba.');
    if (!this.configurado) throw new ServiceUnavailableException('La conexión oficial de WhatsApp todavía no está disponible.');
    if (!esIdDeMeta(alta.wabaId) || !esIdDeMeta(alta.phoneNumberId)) {
      throw new BadRequestException('Los datos de WhatsApp no son válidos.');
    }
    if (!alta.coexistencia && !/^\d{6}$/.test(alta.pin ?? '')) {
      throw new BadRequestException('Ingresá el PIN de 6 dígitos de la verificación en dos pasos del número.');
    }
    if (this.altasEnCurso.has(userId)) throw new ConflictException('Ya estamos conectando tu WhatsApp: esperá un momento.');
    this.altasEnCurso.add(userId);
    try {
      return await this.conectarSinPisarse(userId, alta);
    } finally {
      this.altasEnCurso.delete(userId);
    }
  }

  private async conectarSinPisarse(userId: string, alta: AltaCloud): Promise<WhatsappStatus> {
    const token = await this.graph.canjearCodigo(alta.codigo).catch((error: unknown) => {
      this.logger.warn(`No se pudo canjear el código de Embedded Signup de ${userId}: ${(error as Error).message}`);
      throw new BadRequestException('Meta no aceptó la conexión: probá de nuevo desde el principio.');
    });
    const numeros = await this.graph.numerosDeWaba(alta.wabaId, token).catch((error: unknown) => {
      this.logger.warn(`No se pudieron leer los números de la WABA de ${userId}: ${(error as Error).message}`);
      throw new BadRequestException('No pudimos leer tu cuenta de WhatsApp Business: probá de nuevo.');
    });
    const numero = numeros.find((candidato) => candidato.id === alta.phoneNumberId);
    const telefono = idDeWhatsapp(numero?.telefono);
    if (!numero || !telefono) throw new BadRequestException('Ese número no está en tu cuenta de WhatsApp Business.');

    const [dueno, ocupado, yaConectada] = await Promise.all([
      this.prisma.user.findUnique({ where: { phoneNumber: telefono }, select: { id: true } }),
      this.prisma.cuentaWhatsappCloud.findUnique({ where: { phoneNumberId: alta.phoneNumberId }, select: { userId: true } }),
      this.prisma.cuentaWhatsappCloud.count({ where: { userId } }),
    ]);
    if ((dueno && dueno.id !== userId) || (ocupado && ocupado.userId !== userId)) {
      throw new ConflictException({ message: 'Ese WhatsApp ya es la cuenta de otra persona en Trato.', motivo: 'numero_en_uso' });
    }

    try {
      if (!alta.coexistencia) await this.graph.registrar(alta.phoneNumberId, token, alta.pin!);
      await this.graph.suscribir(alta.wabaId, token);
    } catch (error) {
      this.logger.warn(`No se pudo dejar listo el número de la API oficial de ${userId}: ${(error as Error).message}`);
      throw new BadRequestException(
        alta.coexistencia
          ? 'Meta no terminó de conectar el número: probá de nuevo en unos minutos.'
          : 'Meta no aceptó el número. Revisá el PIN de la verificación en dos pasos y probá de nuevo.',
      );
    }

    // Si sigue el mismo número, la ventana de 24 h y lo que aceptó el dueño siguen valiendo.
    const previa = this.porUsuario.get(userId);
    const numeroDesde = previa?.phoneNumberId === alta.phoneNumberId ? previa.numeroDesde : new Date();
    const datos = {
      wabaId: alta.wabaId,
      phoneNumberId: alta.phoneNumberId,
      telefono,
      tokenCifrado: encryptToken(token, this.clave()),
      coexistencia: alta.coexistencia,
      numeroDesde,
      // Otra WABA es otra facturación: hay que volver a aceptarlo.
      ...(previa?.wabaId === alta.wabaId ? {} : { plantillaPago: null, plantillaSeguimiento: null }),
    };
    try {
      await this.prisma.$transaction([
        this.prisma.cuentaWhatsappCloud.upsert({ where: { userId }, create: { userId, ...datos }, update: datos }),
        this.prisma.user.update({ where: { id: userId }, data: { phoneNumber: telefono } }),
      ]);
    } catch (error) {
      // Otra cuenta se quedó con el número entre la consulta y la escritura.
      if ((error as { code?: string }).code === 'P2002') {
        throw new ConflictException({ message: 'Ese WhatsApp ya es la cuenta de otra persona en Trato.', motivo: 'numero_en_uso' });
      }
      throw error;
    }
    this.receptor?.sesionCerrada(userId);
    const cuenta: CuentaCloud = {
      userId,
      wabaId: alta.wabaId,
      phoneNumberId: alta.phoneNumberId,
      telefono,
      token,
      coexistencia: alta.coexistencia,
      numeroDesde,
    };
    this.recordar(cuenta);
    this.receptor?.fallo(userId, this.id, null);
    // Sin esperarla y sin frenar el alta: si falla, el dueño la prepara desde el panel.
    if (yaConectada === 0 && this.config.get('META_PLANTILLA_PAGO_AUTOMATICA', { infer: true })) {
      void this.prepararPlantilla(this.sesionDe(cuenta), PLANTILLA_PAGO).catch((error: unknown) =>
        this.logger.warn(`No se pudo preparar la plantilla de pago de ${userId}: ${resumen(error)}`),
      );
    }
    return this.status(userId);
  }

  /**
   * Desconecta el número de Trato: deja de recibir sus webhooks y borra el
   * token. El número sigue en Meta (y, con Coexistence, en el celular).
   */
  async unlink(userId: string): Promise<void> {
    const cuenta = this.porUsuario.get(userId);
    this.receptor?.sesionCerrada(userId);
    this.olvidar(userId);
    if (this.config.get('whatsappPrueba', { infer: true })) return;
    await this.prisma.cuentaWhatsappCloud.deleteMany({ where: { userId } });
    if (!cuenta) return;
    // La suscripción es de toda la WABA: si otro comercio tiene un número en ella, sigue recibiendo.
    const compartida = await this.prisma.cuentaWhatsappCloud
      .count({ where: { wabaId: cuenta.wabaId } })
      .then((otras) => otras > 0)
      .catch(() => true);
    if (compartida) return;
    await this.graph.desuscribir(cuenta.wabaId, cuenta.token).catch((error: unknown) =>
      this.logger.warn(`No se pudo dar de baja el webhook de ${userId}: ${(error as Error).message}`),
    );
  }

  /** La Cloud API no puede escribirle al propio número: los códigos de acceso no salen por acá. */
  enviarAlPropioChat(): Promise<boolean> {
    return Promise.resolve(false);
  }

  /** Los chats de la API oficial ya son el número del cliente. */
  telefonoDeChat(): Promise<string | null> {
    return Promise.resolve(null);
  }

  /** El token dejó de servir: el dueño tiene que volver a conectar. */
  tokenRechazado(cuenta: CuentaCloud): void {
    if (this.vigente(cuenta)) this.receptor?.fallo(cuenta.userId, this.id, 'volver_a_vincular');
  }

  // ─── Webhook ────────────────────────────────────────────────────────────────

  /**
   * Lo que llegó por el webhook (con la firma ya verificada). Cada comercio
   * recibe su lote, en el orden en que vino; lo de un número que no está
   * conectado se ignora.
   */
  async recibirWebhook(eventos: EventoCloud[]): Promise<void> {
    const porCuenta = new Map<CuentaCloud, EntranteCanal[]>();
    for (const evento of eventos) {
      if (evento.tipo === 'desconectado') {
        await this.desconectadoDesdeMeta(evento.wabaId);
        continue;
      }
      const cuenta = this.porNumero.get(evento.phoneNumberId);
      if (!cuenta) continue;
      if (evento.tipo === 'estado') {
        this.avisarEstado(evento.id);
        for (const oyente of this.oyentesDeEstados) oyente(cuenta.userId, evento);
        continue;
      }
      if (!permitidoEnPrueba(cuenta, evento.tipo === 'mensaje' ? evento.de : evento.para)) continue;
      const entrante = await this.aEntrante(cuenta, evento).catch((error: unknown) => {
        this.logger.warn(`No se pudo leer un mensaje de la API oficial de ${cuenta.userId}: ${(error as Error).name}`);
        return null;
      });
      if (!entrante) continue;
      const lote = porCuenta.get(cuenta) ?? [];
      lote.push(entrante);
      porCuenta.set(cuenta, lote);
    }
    const receptor = this.receptor;
    if (!receptor) return;
    await Promise.all([...porCuenta.values()].map((lote) => receptor.recibir(lote)));
  }

  /**
   * El comercio quitó a Trato desde Meta o desde la app: se borra lo guardado y se le avisa.
   * La baja es de toda la WABA (Trato pierde acceso a todos sus números), así que alcanza a
   * cada cuenta conectada con un número de ella.
   */
  private async desconectadoDesdeMeta(wabaId: string): Promise<void> {
    const cuentas = [...this.porUsuario.values()].filter((cuenta) => cuenta.wabaId === wabaId);
    for (const cuenta of cuentas) {
      this.receptor?.sesionCerrada(cuenta.userId);
      this.receptor?.fallo(cuenta.userId, this.id, 'volver_a_vincular');
      this.olvidar(cuenta.userId);
      if (cuenta.permitido) continue;
      await this.prisma.cuentaWhatsappCloud.deleteMany({ where: { userId: cuenta.userId, wabaId } });
      this.logger.warn(`El comercio ${cuenta.userId} desconectó a Trato de su WhatsApp Business.`);
    }
  }

  private async aEntrante(cuenta: CuentaCloud, evento: Exclude<EventoCloud, { tipo: 'desconectado' | 'estado' }>): Promise<EntranteCanal | null> {
    const deMi = evento.tipo === 'eco';
    const resolucion = await resolverChat(this.prisma, cuenta.userId, deMi ? evento.para : evento.de);
    if (resolucion.tipo === 'ambiguo' || resolucion.tipo === 'invalido') {
      this.logger.warn(`Mensaje de la API oficial de ${cuenta.userId} sin chat: ${resolucion.tipo}.`);
      return null;
    }
    const waId = idDeWhatsapp(deMi ? evento.para : evento.de)!;
    // Un chat LID de antes (de cuando se usaba Baileys) no trae el número en el JID: se guarda aparte.
    const telefono = resolucion.chat.endsWith('@lid') ? waId : null;
    const sesion = this.sesionDe(cuenta);
    if (evento.tipo === 'mensaje') {
      sesion.recibido(resolucion.chat, evento.id);
      if (!evento.sistema) await sesion.abrirVentana(resolucion.chat, evento.enviadoEn);
    }
    return {
      sesion,
      chat: resolucion.chat,
      idExterno: evento.id,
      deMi,
      telefono,
      enviadoEn: evento.enviadoEn,
      anuncio: evento.tipo === 'mensaje' && evento.anuncio ? { ...evento.anuncio, miniatura: null } : null,
      ...(evento.tipo === 'mensaje' && evento.citado ? { citado: evento.citado } : {}),
      contenido:
        evento.tipo === 'eco'
          ? evento.texto
            ? { tipo: 'texto', texto: evento.texto }
            : { tipo: 'otro' }
          : this.contenidoEntrante(cuenta, evento.contenido),
      ref: evento.id,
    };
  }

  private contenidoEntrante(cuenta: CuentaCloud, contenido: ContenidoCloud): ContenidoEntrante {
    switch (contenido.tipo) {
      case 'texto':
        return contenido;
      // La Cloud API no dice la duración ni el peso: los topes los aplica la descarga.
      case 'audio':
        return { tipo: 'audio', segundos: 0, media: this.media(cuenta, contenido.mediaId, contenido.mime) };
      case 'imagen':
        return { tipo: 'imagen', caption: contenido.caption, media: this.media(cuenta, contenido.mediaId, contenido.mime) };
      default:
        return { tipo: 'otro' };
    }
  }

  private media(cuenta: CuentaCloud, mediaId: string, mime: string | null): MediaEntrante {
    return {
      bytes: 0,
      mime,
      descargable: true,
      descargar: async (maxBytes, plazoMs) => {
        const { url, bytes } = await this.graph.urlDeMedia(mediaId, cuenta.token);
        if (bytes !== null && bytes > maxBytes) return null;
        return this.graph.descargar(url, cuenta.token, maxBytes, plazoMs);
      },
    };
  }
}

/** Un error sin datos personales: los de Graph traen sólo códigos; del resto, el tipo. */
function resumen(error: unknown): string {
  if (error instanceof ErrorDeGraph) return error.message;
  return error instanceof Error ? error.name : 'error desconocido';
}

/** Un número de la API oficial visto como `SesionCanal`: uno por conexión. */
export class SesionCloud implements SesionCanal {
  readonly proveedor = 'cloud' as const;
  private readonly logger = new Logger('SesionCloud');
  private readonly enviados = new Set<string>();
  /** El último mensaje de cada chat: el "escribiendo…" de la Cloud API va atado a uno. */
  private readonly ultimoRecibido = new Map<string, string>();
  private readonly escribiendoDesde = new Map<string, number>();
  /** Último mensaje de cada chat: cubre al cliente nuevo, que todavía no tiene conversación. */
  private readonly ultimoEntrante = new Map<string, number>();

  constructor(
    private readonly cuenta: CuentaCloud,
    private readonly duenio: CloudProveedor,
    private readonly graph: GraphClient,
    private readonly prisma: PrismaService,
  ) {}

  get userId(): string {
    return this.cuenta.userId;
  }

  get wabaId(): string {
    return this.cuenta.wabaId;
  }

  vigente(): boolean {
    return this.duenio.vigente(this.cuenta);
  }

  /**
   * El cliente escribió: se anota la hora de Meta (nunca una futura). Sólo
   * avanza: un webhook viejo o repetido no reabre ni achica la ventana.
   */
  async abrirVentana(chat: string, enviadoEn: number | null): Promise<void> {
    const ahora = Date.now();
    const momento = Math.min(enviadoEn ?? ahora, ahora);
    const ultimo = Math.max(momento, this.ultimoEntrante.get(chat) ?? 0);
    this.ultimoEntrante.delete(chat);
    this.ultimoEntrante.set(chat, ultimo);
    if (this.ultimoEntrante.size > MAX_ENVIADOS_RECORDADOS) {
      this.ultimoEntrante.delete(this.ultimoEntrante.keys().next().value!);
    }
    const fecha = new Date(momento);
    await this.prisma.conversation
      .updateMany({
        where: {
          userId: this.userId,
          remoteJid: chat,
          OR: [{ ultimoEntranteCloudAt: null }, { ultimoEntranteCloudAt: { lt: fecha } }],
        },
        data: { ultimoEntranteCloudAt: fecha },
      })
      // Que no se pueda anotar no frena la atención del mensaje.
      .catch((error: unknown) => this.logger.warn(`No se pudo anotar la ventana de un chat de ${this.userId}: ${resumen(error)}`));
  }

  /**
   * Si se le puede mandar un texto libre a este chat. Cuenta sólo lo que el
   * cliente le escribió a este número por la API oficial. Sin esa marca
   * (cuentas de antes, o un cliente nuevo tras un reinicio) se usa el último
   * mensaje suyo guardado desde que se conectó el número.
   */
  async ventanaAbierta(chat: string, ahora = Date.now()): Promise<boolean> {
    const enMemoria = this.ultimoEntrante.get(chat) ?? null;
    if (ventanaAbierta(enMemoria, ahora)) return true;
    const { numeroDesde } = this.cuenta;
    const conversacion = await this.prisma.conversation.findUnique({
      where: { userId_remoteJid: { userId: this.userId, remoteJid: chat } },
      select: { id: true, ultimoEntranteCloudAt: true },
    });
    if (!conversacion) return false;
    const { ultimoEntranteCloudAt: anotado } = conversacion;
    if (anotado) return anotado >= numeroDesde && ventanaAbierta(anotado.getTime(), ahora);
    if (enMemoria !== null) return false;
    const mensaje = await this.prisma.message.findFirst({
      where: { conversationId: conversacion.id, role: 'user', createdAt: { gte: numeroDesde } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    return ventanaAbierta(mensaje?.createdAt.getTime() ?? null, ahora);
  }

  /** Cómo está ahora en Meta una plantilla. Se consulta siempre: cambia sola. */
  async estadoPlantilla({ nombre, cuerpo }: Pick<PlantillaEnviable, 'nombre' | 'cuerpo'>): Promise<EstadoPlantilla> {
    const { wabaId, token } = this.cuenta;
    return estadoDePlantilla(
      await this.conToken(() => this.graph.buscarPlantilla(wabaId, token, nombre, IDIOMA_PLANTILLAS)),
      cuerpo,
    );
  }

  /** Todas las de la WABA, por nombre. */
  async plantillas(): Promise<Map<string, PlantillaDeMeta>> {
    const { wabaId, token } = this.cuenta;
    return this.conToken(() => this.graph.listarPlantillas(wabaId, token, IDIOMA_PLANTILLAS));
  }

  /** La crea sólo si no existe. Usar `CloudProveedor.prepararPlantilla`, que evita hacerlo dos veces a la vez. */
  async prepararPlantilla(plantilla: PlantillaEnviable): Promise<EstadoPlantilla> {
    const actual = await this.estadoPlantilla(plantilla);
    if (actual !== 'no_existe') return actual;
    const { wabaId, token } = this.cuenta;
    const definicion = definicionDePlantilla(plantilla);
    try {
      const creada = await this.conToken(() => this.graph.crearPlantilla(wabaId, token, definicion));
      return estadoDePlantilla(
        { ...creada, formato: definicion.parameter_format, componentes: definicion.components },
        plantilla.cuerpo,
      );
    } catch (error) {
      // Pudo crearse igual (venció el plazo) o la creó otro: se mira una vez, nunca se repite la creación.
      const despues = await this.estadoPlantilla(plantilla).catch(() => 'no_existe' as const);
      if (despues !== 'no_existe') return despues;
      throw error;
    }
  }

  private async conToken<T>(llamada: () => Promise<T>): Promise<T> {
    try {
      return await llamada();
    } catch (error) {
      if (error instanceof ErrorDeGraph && error.tokenInvalido) this.duenio.tokenRechazado(this.cuenta);
      throw error;
    }
  }

  recibido(chat: string, idExterno: string): void {
    this.ultimoRecibido.delete(chat);
    this.ultimoRecibido.set(chat, idExterno);
    if (this.ultimoRecibido.size > MAX_ENVIADOS_RECORDADOS) {
      this.ultimoRecibido.delete(this.ultimoRecibido.keys().next().value!);
    }
  }

  /** El `wa_id` de un chat: el del JID, o el número guardado aparte de un chat LID de cuando se usaba Baileys. */
  private async destinatario(chat: string): Promise<string> {
    const [usuario, dominio] = chat.split('@');
    if (dominio === 's.whatsapp.net') {
      const id = idDeWhatsapp(usuario);
      if (id) return id;
    } else if (dominio === 'lid') {
      const conversacion = await this.prisma.conversation.findUnique({
        where: { userId_remoteJid: { userId: this.userId, remoteJid: chat } },
        select: { telefono: true },
      });
      const id = idDeWhatsapp(conversacion?.telefono);
      if (id) return id;
    }
    throw new SinDestinatario('El chat no tiene un número al que mandar por la API oficial.');
  }

  async enviar(chat: string, contenido: ContenidoSaliente, opciones: { esperarEntregaMs?: number } = {}): Promise<void> {
    const id = await this.enviarConId(chat, contenido);
    if (id && opciones.esperarEntregaMs) await this.duenio.esperarEntrega(id, opciones.esperarEntregaMs);
  }

  /**
   * Como `enviar`, y además acepta una plantilla. Devuelve el id que le puso
   * Meta, para seguirlo: que lo acepte no quiere decir que haya llegado.
   */
  async enviarConId(
    chat: string,
    contenido: ContenidoSaliente | { plantilla: Record<string, unknown> },
  ): Promise<string | null> {
    const para = await this.destinatario(chat);
    if (!permitidoEnPrueba(this.cuenta, para)) throw new SinDestinatario('Destinatario fuera de la prueba.');
    const { phoneNumberId, token } = this.cuenta;
    return this.conToken(async () => {
      const cuerpo = await this.cuerpoDe(contenido);
      const enviarA = (to: string) => this.graph.enviar(phoneNumberId, token, {
        recipient_type: 'individual',
        to,
        ...cuerpo,
      });
      const id = await enviarA(para).catch((error: unknown) => {
        // El panel de pruebas de Meta guarda móviles de AMBA como 54 11 15 …,
        // aunque el webhook devuelve 54 9 11 … . Sólo ante rechazo explícito
        // de la lista de prueba repetimos con el mismo celular ya autorizado.
        const permitido = this.cuenta.permitido;
        if (
          !permitido || !/^54911\d{8}$/.test(permitido) ||
          !(error instanceof ErrorDeGraph) || error.estado !== 400 || error.codigo !== 131030
        ) throw error;
        return enviarA('541115' + permitido.slice(5));
      });
      if (id) this.recordarEnviado(id);
      if (id && !('plantilla' in contenido)) this.recordarParaCitas(chat, id, contenido);
      this.escribiendoDesde.delete(chat);
      return id;
    });
  }

  /** Para que el asistente sepa qué le citan si el cliente responde a este mensaje. Nunca frena el envío. */
  private recordarParaCitas(chat: string, id: string, contenido: ContenidoSaliente): void {
    const texto = textoParaCitar(contenido);
    if (!texto) return;
    void recordarMensajeEnviado(this.prisma, this.userId, chat, id, texto).catch((error: unknown) =>
      this.logger.warn(`No se pudo anotar un mensaje enviado de ${this.userId}: ${resumen(error)}`),
    );
  }

  private async cuerpoDe(contenido: ContenidoSaliente | { plantilla: Record<string, unknown> }): Promise<Record<string, unknown>> {
    if ('plantilla' in contenido) return { type: 'template', template: contenido.plantilla };
    if ('texto' in contenido) return { type: 'text', text: { body: contenido.texto, preview_url: false } };
    if ('documento' in contenido) {
      const { phoneNumberId, token } = this.cuenta;
      return {
        type: 'document',
        document: {
          id: await this.graph.subirMedia(phoneNumberId, token, contenido.documento, contenido.mime, contenido.nombre),
          filename: contenido.nombre,
          ...(contenido.leyenda ? { caption: contenido.leyenda } : {}),
        },
      };
    }
    return {
      type: 'image',
      image: {
        id: await this.graph.subirImagen(this.cuenta.phoneNumberId, this.cuenta.token, contenido.imagen),
        ...(contenido.leyenda ? { caption: contenido.leyenda } : {}),
      },
    };
  }

  private recordarEnviado(id: string): void {
    this.enviados.add(id);
    if (this.enviados.size > MAX_ENVIADOS_RECORDADOS) this.enviados.delete(this.enviados.values().next().value!);
  }

  esEnviadoPorTrato(idExterno: string | null | undefined): boolean {
    return Boolean(idExterno && this.enviados.has(idExterno));
  }

  chatPropio(): string | null {
    return null;
  }

  marcarLeido(entrante: EntranteCanal): void {
    if (typeof entrante.ref !== 'string') return;
    this.estadoDeLectura(entrante.ref, false);
  }

  escribiendo(chat: string, escribe: boolean): void {
    // La Cloud API no tiene "dejó de escribir": se apaga sola o con la respuesta.
    if (!escribe) return;
    const id = this.ultimoRecibido.get(chat);
    const desde = this.escribiendoDesde.get(chat) ?? 0;
    if (!id || Date.now() - desde < RENOVAR_ESCRIBIENDO_MS) return;
    this.escribiendoDesde.set(chat, Date.now());
    this.estadoDeLectura(id, true);
  }

  /** La Cloud API no avisa cuándo escribe el cliente: queda el silencio fijo de la ráfaga. */
  seguirPresencia(): void {
    // Nada que suscribir: la ráfaga espera su silencio fijo.
  }

  /** Lo cosmético nunca frena ni falla. */
  private estadoDeLectura(messageId: string, escribiendo: boolean): void {
    void this.graph
      .enviar(this.cuenta.phoneNumberId, this.cuenta.token, {
        status: 'read',
        message_id: messageId,
        ...(escribiendo ? { typing_indicator: { type: 'text' } } : {}),
      })
      .catch((error: unknown) => this.logger.debug(`Sin marcar leído en ${this.userId}: ${(error as Error).message}`));
  }
}
