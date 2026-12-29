import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { EmailService } from '../email/email.service.js';
import type { Notificacion, User } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AVISOS_POR_EMAIL, textoParaWhatsapp, type Aviso, type GrupoEmail } from './avisos.js';

/** Cómo le llega un aviso al dueño fuera del panel. Lo registra WhatsappModule al arrancar. */
export type CanalPropio = (userId: string, texto: string) => Promise<boolean>;

/**
 * Cómo le llega un mensaje a un cliente del negocio (el chat de WhatsApp de
 * donde salió el pedido), por el número del dueño. También lo registra WhatsappModule.
 */
export type CanalCliente = (userId: string, remoteJid: string, texto: string) => Promise<boolean>;

/** Lo que hace falta para avisarle a un cliente que su pago se aprobó. Los datos salen de la venta. */
export type AvisoDePago = {
  userId: string;
  ventaId: string;
  remoteJid: string;
  /** El mensaje de siempre (o el propio del dueño), para cuando se puede mandar un texto libre. */
  texto: string;
  nombreCliente: string | null;
  totalCentavos: number | null;
  moneda: string;
};

/** Cómo sale el aviso de pago: según el proveedor, puede necesitar una plantilla. Lo registra WhatsappModule. */
export type CanalDePago = (aviso: AvisoDePago) => Promise<boolean>;

export const POR_PAGINA = 20;

/** Cada cuánto como mucho una misma conversación puede derivarle una consulta al dueño. */
export const HORAS_ENTRE_CONSULTAS = 6;

export type ListadoNotificaciones = {
  notificaciones: Notificacion[];
  total: number;
  noLeidas: number;
  pagina: number;
  porPagina: number;
};

export type PreferenciasDeEmail = Record<GrupoEmail, boolean> & {
  /** Si la API tiene por dónde mandar emails. */
  disponible: boolean;
  /** Adónde llegan; null si la cuenta no tiene un email verificado. */
  destino: string | null;
};

const SELECT_EMAIL = {
  googleId: true,
  email: true,
  emailRecuperacion: true,
  emailVentas: true,
  emailClientes: true,
  emailNegocio: true,
} as const;

type DatosDeEmail = Pick<User, keyof typeof SELECT_EMAIL>;

/**
 * El email de la cuenta de Google o, en una de WhatsApp, el de recuperación.
 * Sin Google, `email` puede ser el que se escribió para pagar la suscripción:
 * nadie probó que sea suyo, así que ahí no se manda nada.
 */
function destinoDe(user: DatosDeEmail): string | null {
  return (user.googleId ? user.email : null) ?? user.emailRecuperacion;
}

/**
 * Avisos al dueño. Siempre quedan en la base (la campanita del panel) y, si
 * hay un canal registrado y WhatsApp está vinculado, también le llegan a su
 * propio chat. Los que tienen `cuerpoEmail` salen además por email, si el
 * dueño los prendió en Configuración. Las dos cosas son best effort: si fallan, el aviso igual está en el panel.
 *
 * Con la API oficial el chat propio no existe (`CloudProveedor` devuelve
 * false), así que hoy el email es lo único que llega con el panel cerrado.
 *
 * El canal se registra desde afuera (whatsapp/avisos-por-whatsapp.ts) para
 * que este módulo no dependa de WhatsappModule: WhatsApp depende de la
 * conversación, la conversación del comercio y el comercio de los avisos.
 */
@Injectable()
export class NotificacionesService {
  private readonly logger = new Logger(NotificacionesService.name);
  private canal: CanalPropio | null = null;
  private canalCliente: CanalCliente | null = null;
  private canalDePago: CanalDePago | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly emails: EmailService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  usarCanal(canal: CanalPropio): void {
    this.canal = canal;
  }

  usarCanalCliente(canal: CanalCliente): void {
    this.canalCliente = canal;
  }

  usarCanalDePago(canal: CanalDePago): void {
    this.canalDePago = canal;
  }

  /** El aviso de pago aprobado al cliente. Nunca lanza; false si no se mandó o no se sabe. */
  async avisarPagoAlCliente(aviso: AvisoDePago): Promise<boolean> {
    if (!this.canalDePago) return false;
    try {
      return await this.canalDePago(aviso);
    } catch (error) {
      // Sólo el tipo: el mensaje puede copiar el número o el texto.
      this.logger.warn(`Falló el aviso de pago de la venta ${aviso.ventaId}: ${(error as Error).name}`);
      return false;
    }
  }

  /**
   * Un mensaje del negocio al chat de un cliente (por ejemplo, que su reserva
   * está por vencer). Best effort como el aviso al dueño: false si no hay canal, si no
   * hay WhatsApp vinculado o si falló, y nunca lanza.
   */
  async avisarAlCliente(userId: string, remoteJid: string, texto: string): Promise<boolean> {
    if (!this.canalCliente) return false;
    try {
      return await this.canalCliente(userId, remoteJid, texto);
    } catch (error) {
      this.logger.warn(`No se pudo mandar el mensaje al cliente de ${userId}: ${(error as Error).message}`);
      return false;
    }
  }

  /** Guarda el aviso y lo manda. null si ya había uno igual sin leer (misma clave). */
  async avisar(userId: string, aviso: Aviso): Promise<Notificacion | null> {
    if (aviso.clave) {
      const pendiente = await this.prisma.notificacion.findFirst({
        where: { userId, clave: aviso.clave, leidaAt: null },
        select: { id: true },
      });
      if (pendiente) return null;
    }
    const notificacion = await this.prisma.notificacion.create({
      data: {
        userId,
        tipo: aviso.tipo,
        titulo: aviso.titulo,
        cuerpo: aviso.cuerpo,
        enlace: aviso.enlace ?? null,
        clave: aviso.clave ?? null,
      },
    });
    // Sin esperarlo: un SMTP lento no puede demorar la respuesta al cliente ni el webhook del pago.
    if (aviso.cuerpoEmail) void this.mandarPorEmail(userId, aviso, aviso.cuerpoEmail);
    if (this.canal) {
      await this.canal(userId, textoParaWhatsapp(aviso)).catch((error: unknown) =>
        this.logger.warn(`No se pudo mandar el aviso por WhatsApp a ${userId}: ${(error as Error).message}`),
      );
    }
    return notificacion;
  }

  /** Lo que se muestra y se elige en Configuración: a qué dirección van y qué grupos están prendidos. */
  async preferenciasDeEmail(userId: string): Promise<PreferenciasDeEmail> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: SELECT_EMAIL });
    return this.aPreferencias(user);
  }

  /** Cambia sólo los grupos que vienen. */
  async actualizarPreferenciasDeEmail(userId: string, cambios: Partial<Record<GrupoEmail, boolean>>): Promise<PreferenciasDeEmail> {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: { emailVentas: cambios.ventas, emailClientes: cambios.clientes, emailNegocio: cambios.negocio },
      select: SELECT_EMAIL,
    });
    return this.aPreferencias(user);
  }

  private aPreferencias(user: DatosDeEmail): PreferenciasDeEmail {
    return {
      disponible: this.emails.disponible(),
      destino: destinoDe(user),
      ventas: user.emailVentas,
      clientes: user.emailClientes,
      negocio: user.emailNegocio,
    };
  }

  /** Si el dueño prendió ese grupo y tiene adónde recibirlo. Nunca lanza. */
  private async mandarPorEmail(userId: string, aviso: Aviso, cuerpo: string): Promise<void> {
    const grupo = AVISOS_POR_EMAIL[aviso.tipo];
    if (!grupo) return;
    try {
      const preferencias = await this.preferenciasDeEmail(userId);
      if (!preferencias.destino || !preferencias[grupo]) return;
      const front = this.config.get('FRONTEND_URL', { infer: true });
      // Si falla, EmailService ya deja el código del error en el log.
      await this.emails.enviar({
        para: preferencias.destino,
        asunto: aviso.titulo,
        texto:
          `${cuerpo}\n\nVelo en Trato: ${front}${aviso.enlace ?? '/inicio'}\n\n` +
          `Elegí qué avisos recibir por email: ${front}/cuenta#notificaciones`,
      });
    } catch (error) {
      this.logger.warn(`No se pudo mandar el aviso por email a ${userId}: ${(error as Error).name}`);
    }
  }

  /**
   * true si esta conversación ya derivó una consulta hace menos de
   * HORAS_ENTRE_CONSULTAS: un cliente insistente no le llena el chat al dueño.
   */
  async consultaRecienteDe(userId: string, conversationId: string, ahora: Date = new Date()): Promise<boolean> {
    const desde = new Date(ahora.getTime() - HORAS_ENTRE_CONSULTAS * 60 * 60 * 1000);
    const reciente = await this.prisma.notificacion.findFirst({
      where: { userId, clave: `consulta:${conversationId}`, createdAt: { gt: desde } },
      select: { id: true },
    });
    return reciente !== null;
  }

  async listar(userId: string, pagina = 1): Promise<ListadoNotificaciones> {
    const [notificaciones, total, noLeidas] = await Promise.all([
      this.prisma.notificacion.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip: (pagina - 1) * POR_PAGINA,
        take: POR_PAGINA,
      }),
      this.prisma.notificacion.count({ where: { userId } }),
      this.noLeidas(userId),
    ]);
    return { notificaciones, total, noLeidas, pagina, porPagina: POR_PAGINA };
  }

  noLeidas(userId: string): Promise<number> {
    return this.prisma.notificacion.count({ where: { userId, leidaAt: null } });
  }

  async marcarLeida(userId: string, id: string, ahora: Date = new Date()): Promise<boolean> {
    const { count } = await this.prisma.notificacion.updateMany({
      where: { id, userId, leidaAt: null },
      data: { leidaAt: ahora },
    });
    return count > 0;
  }

  async marcarTodas(userId: string, ahora: Date = new Date()): Promise<number> {
    const { count } = await this.prisma.notificacion.updateMany({
      where: { userId, leidaAt: null },
      data: { leidaAt: ahora },
    });
    return count;
  }
}
