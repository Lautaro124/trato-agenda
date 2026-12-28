import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { Prisma, type IntentoRetencion, type SuscripcionCliente } from '../generated/prisma/client.js';
import {
  avisoCobroDeSuscripcion,
  avisoSuscripcionCancelada,
  avisoSuscripcionNueva,
  avisoSuscripcionPausada,
  type Aviso,
} from '../notificaciones/avisos.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { RegistroPerformanceService } from '../performance/registro.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MercadoPagoClient, MercadoPagoError, type PagoMp, type Preapproval } from '../subscription/mercadopago.client.js';
import {
  NotificacionesSuscripcionesService,
  type NotificacionSuscripcion,
} from '../subscription/notificaciones-suscripciones.service.js';
import { CuentaMercadoPagoService } from './cuenta-mercadopago.service.js';
import { leerSuscripcion, SOLO_SUSCRIPCIONES } from './suscripcion-producto.rules.js';
import {
  DIAS_LINK_SUSCRIPCION,
  estadoSegunMp,
  ESTADOS_VIVOS,
  estaViva,
  MAX_SUSCRIPCIONES_PENDIENTES,
  mensajeFinDeRebaja,
  mensajeSuscripcionActiva,
  recurrenciaDe,
  type QuienCancela,
} from './suscripciones-clientes.rules.js';
import { telefonoDeJid } from './ventas.rules.js';

const MS_POR_MINUTO = 60 * 1000;
const MS_POR_DIA = 24 * 60 * MS_POR_MINUTO;

/** Cada cuánto se vuelve a mirar cada una en Mercado Pago, por si se perdió un webhook. */
const MINUTOS_ENTRE_REVISIONES = { pendiente: 15, viva: 6 * 60 } as const;
const MAX_POR_BARRIDO = 50;

export const SUSCRIPTORES_POR_PAGINA = 20;

const QUE_LA_ACTIVE_EL_EQUIPO = 'Pasáselo al equipo con derivar_consulta y su id en suscripcionId.';

/**
 * Un motivo para no contratar o no cancelar. `message` es el texto para el
 * modelo; `paraElDueno`, el que ve el dueño en el panel (sin nombres de
 * herramientas).
 */
export class SuscripcionRechazadaError extends Error {
  constructor(
    message: string,
    readonly paraElDueno: string = message,
  ) {
    super(message);
  }
}

/** Con cuántos cobros lleva hechos y, si tiene una rebaja de retención vigente, cuál. */
export type SuscripcionConCobros = SuscripcionCliente & {
  _count: { ventas: number };
  intentosRetencion?: Array<Pick<IntentoRetencion, 'porcentaje' | 'cobros' | 'precioRebajadoCentavos' | 'cobrosAlAceptar'>>;
};

export type ContratarInput = {
  userId: string;
  conversationId: string;
  remoteJid: string;
  nombreCliente: string;
  /** Ya validado (leerEmail). */
  email: string;
  productoId: string;
  /** Desde el banco de pruebas del Home. */
  dePrueba: boolean;
};

/**
 * Las suscripciones que los clientes contratan por el chat. Mercado Pago las
 * cobra solo, con el token del comercio: acá se crea el link, se sigue en qué
 * estado está y se guarda cada cobro aprobado como una venta.
 *
 * El webhook sólo dispara la relectura: el estado y los pagos se piden siempre
 * a Mercado Pago, así que una notificación repetida o fuera de orden no cambia
 * nada, y la conciliación periódica hace lo mismo sin esperarla.
 */
@Injectable()
export class SuscripcionesClientesService {
  private readonly logger = new Logger(SuscripcionesClientesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mp: MercadoPagoClient,
    private readonly cuentas: CuentaMercadoPagoService,
    private readonly notificaciones: NotificacionesService,
    private readonly registro: RegistroPerformanceService,
    private readonly config: ConfigService<Env, true>,
    webhook: NotificacionesSuscripcionesService,
  ) {
    webhook.usarReceptor((notificacion) => this.procesarNotificacion(notificacion));
  }

  // --- Contratar ------------------------------------------------------------

  /**
   * El link para que el cliente autorice la suscripción. Si ya tiene uno sin
   * usar con el mismo precio y email, es ese; con otro email o con el precio
   * cambiado, el anterior se cancela antes, para que no queden dos que cobren.
   */
  async contratar(input: ContratarInput, ahora: Date = new Date()): Promise<SuscripcionCliente> {
    const producto = await this.prisma.producto.findFirst({
      where: { id: input.productoId, userId: input.userId, activo: true, moneda: 'ARS', ...SOLO_SUSCRIPCIONES },
    });
    const condiciones = producto && leerSuscripcion(producto.suscripcion);
    if (!producto || !condiciones) {
      throw new SuscripcionRechazadaError(
        'Ese producto no es una suscripción activa: si es de pago único, seguí con crear_pedido; si no, volvé a buscarlo.',
        'Ese producto no es una suscripción activa en pesos.',
      );
    }
    const token = await this.cuentas.tokenDe(input.userId);
    if (!token) {
      throw new SuscripcionRechazadaError(
        `El negocio no tiene Mercado Pago conectado. ${QUE_LA_ACTIVE_EL_EQUIPO}`,
        'Conectá Mercado Pago en Ventas para generar links de suscripción.',
      );
    }

    const vivas = await this.prisma.suscripcionCliente.findMany({
      where: { userId: input.userId, conversationId: input.conversationId, estado: { in: [...ESTADOS_VIVOS] } },
    });
    const mismas = vivas.filter((suscripcion) => suscripcion.productoId === producto.id);
    if (mismas.some((suscripcion) => suscripcion.estado !== 'pendiente')) {
      throw new SuscripcionRechazadaError('Este cliente ya tiene esa suscripción: no le mandes otro link.');
    }
    const vigente = mismas.find(
      (suscripcion) =>
        suscripcion.linkPago !== null &&
        suscripcion.mpUserId === token.mpUserId &&
        suscripcion.emailCliente === input.email &&
        suscripcion.precioCentavos === producto.precioCentavos &&
        suscripcion.frecuencia === condiciones.frecuencia &&
        suscripcion.cobros === condiciones.cobros &&
        suscripcion.diasPrueba === condiciones.diasPrueba &&
        !this.linkVencido(suscripcion, ahora),
    );
    if (vigente) return vigente;
    // Las de otra cuenta de Mercado Pago no se pueden leer ni cancelar desde ésta.
    for (const vieja of mismas.filter(({ mpUserId }) => mpUserId === token.mpUserId)) {
      if (!(await this.descartarLink(vieja, ahora))) {
        throw new SuscripcionRechazadaError('Este cliente ya autorizó esa suscripción: no le mandes otro link.');
      }
    }
    if (vivas.filter(({ estado }) => estado === 'pendiente').length - mismas.length >= MAX_SUSCRIPCIONES_PENDIENTES) {
      throw new SuscripcionRechazadaError('Este cliente ya tiene varios links de suscripción sin usar: que use o cancele alguno.');
    }

    // La fila va primero: su id es la referencia con la que Mercado Pago la nombra.
    const fila = await this.prisma.suscripcionCliente.create({
      data: {
        userId: input.userId,
        conversationId: input.conversationId,
        productoId: producto.id,
        codigo: producto.codigo,
        nombreProducto: producto.nombre,
        precioCentavos: producto.precioCentavos,
        ...condiciones,
        nombreCliente: input.nombreCliente,
        telefonoCliente: telefonoDeJid(input.remoteJid),
        emailCliente: input.email,
        mpUserId: token.mpUserId,
        dePrueba: input.dePrueba,
        revisadaAt: ahora,
      },
    });
    try {
      const creada = await this.mp.crearSuscripcionDeCliente(token.accessToken, {
        reason: producto.nombre.slice(0, 250),
        externalReference: fila.id,
        payerEmail: input.email,
        backUrl: await this.vueltaAlChat(input.userId),
        recurrencia: recurrenciaDe(producto.precioCentavos, condiciones),
      });
      return await this.prisma.suscripcionCliente.update({
        where: { id: fila.id },
        data: { mpPreapprovalId: creada.id, linkPago: creada.init_point },
      });
    } catch (error) {
      await this.prisma.suscripcionCliente.deleteMany({ where: { id: fila.id, mpPreapprovalId: null } });
      if (!(error instanceof MercadoPagoError)) throw error;
      this.logger.error(`No se pudo crear la suscripción de un cliente de ${input.userId}: ${error.message}`);
      throw new SuscripcionRechazadaError(
        `Mercado Pago no pudo generar el link. ${QUE_LA_ACTIVE_EL_EQUIPO}`,
        'Mercado Pago no pudo generar el link. Revisá el email del cliente y probá de nuevo.',
      );
    }
  }

  /**
   * Cancela un link sin usar. Antes le pregunta a Mercado Pago: si el cliente lo
   * autorizó y el aviso todavía no llegó, cancelarlo le sacaría la que contrató.
   * false si ya no se puede descartar.
   */
  private async descartarLink(suscripcion: SuscripcionCliente, ahora: Date): Promise<boolean> {
    let actual: SuscripcionCliente | null;
    try {
      actual = await this.sincronizar(suscripcion, ahora);
    } catch (error) {
      if (!(error instanceof MercadoPagoError)) throw error;
      throw new SuscripcionRechazadaError(
        `Mercado Pago no pudo cambiar el link. ${QUE_LA_ACTIVE_EL_EQUIPO}`,
        'Mercado Pago no pudo cambiar el link. Probá de nuevo en un rato.',
      );
    }
    if (actual?.estado === 'cancelada') return true;
    if (actual?.estado !== 'pendiente') return false;
    return (await this.cancelar(actual, 'sistema', ahora)).estado === 'cancelada';
  }

  /** Al terminar en Mercado Pago, el cliente vuelve al WhatsApp del negocio. */
  private async vueltaAlChat(userId: string): Promise<string> {
    const cuenta = await this.prisma.cuentaWhatsappCloud.findFirst({ where: { userId }, select: { telefono: true } });
    const telefono = cuenta?.telefono.replace(/\D/g, '');
    return telefono ? `https://wa.me/${telefono}` : this.config.get('FRONTEND_URL', { infer: true });
  }

  private linkVencido(suscripcion: SuscripcionCliente, ahora: Date): boolean {
    return suscripcion.createdAt.getTime() + DIAS_LINK_SUSCRIPCION * MS_POR_DIA <= ahora.getTime();
  }

  // --- Leer -----------------------------------------------------------------

  /** Las del chat que el dueño tiene que ver en el panel: las vivas y las últimas que terminaron. */
  delChat(userId: string, conversationId: string): Promise<SuscripcionConCobros[]> {
    return this.prisma.suscripcionCliente.findMany({
      where: { userId, conversationId, dePrueba: false, OR: [{ estado: { not: 'cancelada' } }, { activadaAt: { not: null } }] },
      include: { _count: { select: { ventas: true } } },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
  }

  /** Si el link de una pendiente todavía sirve para mandárselo al cliente. */
  linkVigente(suscripcion: SuscripcionCliente, ahora: Date = new Date()): string | null {
    return suscripcion.estado === 'pendiente' && suscripcion.linkPago && !this.linkVencido(suscripcion, ahora)
      ? suscripcion.linkPago
      : null;
  }

  /** Las que todavía pueden cobrar en este chat, para el asistente. */
  vivasDeConversacion(conversationId: string): Promise<SuscripcionConCobros[]> {
    return this.prisma.suscripcionCliente.findMany({
      where: { conversationId, estado: { in: [...ESTADOS_VIVOS] } },
      include: {
        _count: { select: { ventas: true } },
        intentosRetencion: {
          where: { estado: 'aceptado', restauradoAt: null },
          select: { porcentaje: true, cobros: true, precioRebajadoCentavos: true, cobrosAlAceptar: true },
          take: 1,
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
  }

  /** Los suscriptores del dueño, también los de prueba, que Mercado Pago cobra igual. Los links que nadie usó no lo son. */
  async listar(userId: string, pagina: number) {
    const where: Prisma.SuscripcionClienteWhereInput = {
      userId,
      OR: [{ estado: { not: 'cancelada' } }, { activadaAt: { not: null } }],
    };
    const [suscripciones, total, activas, cuenta] = await Promise.all([
      this.prisma.suscripcionCliente.findMany({
        where,
        include: { _count: { select: { ventas: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (pagina - 1) * SUSCRIPTORES_POR_PAGINA,
        take: SUSCRIPTORES_POR_PAGINA,
      }),
      this.prisma.suscripcionCliente.count({ where }),
      this.prisma.suscripcionCliente.count({ where: { userId, dePrueba: false, estado: 'activa' } }),
      this.prisma.cuentaMercadoPago.findUnique({ where: { userId }, select: { mpUserId: true } }),
    ]);
    return { suscripciones, total, activas, mpUserId: cuenta?.mpUserId ?? null };
  }

  // --- Cancelar -------------------------------------------------------------

  /** La baja que pide el cliente en su chat. null si no es de este chat o ya no está viva. */
  async cancelarDelCliente(conversationId: string, id: string): Promise<SuscripcionCliente | null> {
    const suscripcion = await this.prisma.suscripcionCliente.findFirst({ where: { id, conversationId } });
    if (!suscripcion || !estaViva(suscripcion.estado)) return null;
    const cancelada = await this.cancelar(suscripcion, 'cliente');
    await this.registrarBajaEnRetencion(suscripcion);
    return cancelada;
  }

  /**
   * Para el rendimiento de la retención: la negociación abierta termina en
   * baja, y una baja sin negociación queda igual registrada. Si se va después
   * de una rebaja ya terminada, se marca en esa rebaja.
   */
  private async registrarBajaEnRetencion(suscripcion: SuscripcionCliente, ahora: Date = new Date()): Promise<void> {
    try {
      const { count } = await this.prisma.intentoRetencion.updateMany({
        where: { suscripcionClienteId: suscripcion.id, estado: { in: ['abierto', 'aplicando'] } },
        data: { estado: 'baja', cerradoAt: ahora },
      });
      if (count === 0) {
        await this.prisma.intentoRetencion.create({
          data: {
            userId: suscripcion.userId,
            suscripcionClienteId: suscripcion.id,
            motivo: 'sin_motivo',
            estado: 'baja',
            precioListaCentavos: suscripcion.precioCentavos,
            dePrueba: suscripcion.dePrueba,
            cerradoAt: ahora,
          },
        });
      }
      await this.prisma.intentoRetencion.updateMany({
        where: { suscripcionClienteId: suscripcion.id, estado: 'aceptado', bajaDespuesAt: null },
        data: { bajaDespuesAt: ahora },
      });
    } catch (error) {
      // La baja ya está hecha en Mercado Pago: esto es sólo para las métricas.
      this.logger.warn(`No se pudo registrar la baja de ${suscripcion.id} en la retención: ${(error as Error).name}`);
    }
  }

  /**
   * Cambia lo que Mercado Pago le cobra de acá en adelante (la rebaja de la
   * retención). Sólo con la suscripción activa: pausada, Mercado Pago no lo acepta.
   */
  async cambiarMonto(suscripcion: SuscripcionCliente, centavos: number): Promise<void> {
    if (!suscripcion.mpPreapprovalId || suscripcion.estado !== 'activa') {
      throw new SuscripcionRechazadaError('La suscripción no está activa: no se le puede cambiar el precio.');
    }
    const accessToken = await this.tokenPara(suscripcion);
    if (!accessToken) {
      throw new SuscripcionRechazadaError('La cuenta de Mercado Pago que cobra esta suscripción no está conectada.');
    }
    try {
      await this.mp.cambiarMontoSuscripcionDeCliente(accessToken, suscripcion.mpPreapprovalId, centavos / 100);
    } catch (error) {
      if (!(error instanceof MercadoPagoError)) throw error;
      this.logger.error(`No se pudo cambiar el monto de la suscripción de cliente ${suscripcion.id}: ${error.message}`);
      throw new SuscripcionRechazadaError('Mercado Pago no aceptó el cambio de precio.');
    }
  }

  async cancelarDelDueno(userId: string, id: string): Promise<SuscripcionCliente | null> {
    const suscripcion = await this.prisma.suscripcionCliente.findFirst({ where: { id, userId } });
    if (!suscripcion || !estaViva(suscripcion.estado)) return null;
    return this.cancelar(suscripcion, 'dueno');
  }

  /**
   * Antes de borrar la cuenta del comercio: sin esto Mercado Pago les seguiría
   * cobrando a los clientes. Devuelve cuántas no se pudieron cancelar.
   */
  async cancelarTodas(userId: string): Promise<number> {
    const vivas = await this.prisma.suscripcionCliente.findMany({
      where: { userId, estado: { in: [...ESTADOS_VIVOS] }, mpPreapprovalId: { not: null } },
    });
    let fallidas = 0;
    for (const suscripcion of vivas) {
      try {
        await this.cancelarEnMp(suscripcion);
      } catch (error) {
        fallidas++;
        this.logger.error(`No se pudo cancelar la suscripción de cliente ${suscripcion.id}: ${(error as Error).message}`);
      }
    }
    return fallidas;
  }

  /** Sólo se da por cancelada cuando Mercado Pago lo confirma: si no, seguiría cobrando sin que nadie lo vea. */
  private async cancelar(suscripcion: SuscripcionCliente, por: QuienCancela, ahora: Date = new Date()): Promise<SuscripcionCliente> {
    if (suscripcion.mpPreapprovalId) {
      // Antes de pedirlo: el webhook de la baja puede llegar primero y tiene que saber quién fue.
      await this.prisma.suscripcionCliente.update({ where: { id: suscripcion.id }, data: { canceladaPor: por } });
      try {
        await this.cancelarEnMp(suscripcion);
      } catch (error) {
        await this.prisma.suscripcionCliente.updateMany({
          where: { id: suscripcion.id, estado: { in: [...ESTADOS_VIVOS] } },
          data: { canceladaPor: null },
        });
        if (error instanceof SuscripcionRechazadaError) throw error;
        if (!(error instanceof MercadoPagoError)) throw error;
        this.logger.error(`No se pudo cancelar la suscripción de cliente ${suscripcion.id}: ${error.message}`);
        throw new SuscripcionRechazadaError('Mercado Pago no pudo cancelar la suscripción. Probá de nuevo en un rato.');
      }
    }
    await this.pasarA(suscripcion, 'cancelada', { canceladaPor: por, finalizadaAt: ahora });
    return this.prisma.suscripcionCliente.findUniqueOrThrow({ where: { id: suscripcion.id } });
  }

  private async cancelarEnMp(suscripcion: SuscripcionCliente): Promise<void> {
    if (!suscripcion.mpPreapprovalId) return;
    const accessToken = await this.tokenPara(suscripcion);
    if (!accessToken) {
      throw new SuscripcionRechazadaError(
        'La cuenta de Mercado Pago que cobra esta suscripción no está conectada: cancelala desde Mercado Pago.',
      );
    }
    try {
      await this.mp.cancelarSuscripcionDeCliente(accessToken, suscripcion.mpPreapprovalId);
    } catch (error) {
      // Cancelar una que ya estaba cancelada da error: se mira cómo quedó antes de darlo por fallido.
      const actual = await this.mp.obtenerSuscripcionDeCliente(accessToken, suscripcion.mpPreapprovalId).catch(() => null);
      if (actual?.status !== 'cancelled') throw error;
    }
  }

  /** El token del comercio, sólo si sigue conectada la cuenta que cobra esta suscripción. */
  private async tokenPara(suscripcion: Pick<SuscripcionCliente, 'userId' | 'mpUserId'>): Promise<string | null> {
    const token = await this.cuentas.tokenDe(suscripcion.userId);
    return token && token.mpUserId === suscripcion.mpUserId ? token.accessToken : null;
  }

  // --- Seguir en Mercado Pago -----------------------------------------------

  /** Un webhook ya verificado. false si no es de un cliente de un comercio. */
  async procesarNotificacion({ tipo, id, mpUserId }: NotificacionSuscripcion): Promise<boolean> {
    const preapprovalId = tipo === 'preapproval' ? id : await this.suscripcionDelCobro(id, mpUserId);
    if (!preapprovalId) return false;
    const suscripcion = await this.prisma.suscripcionCliente.findUnique({ where: { mpPreapprovalId: preapprovalId } });
    if (!suscripcion) return false;
    await this.sincronizar(suscripcion);
    return true;
  }

  /** De qué suscripción es un cobro: se le pregunta a Mercado Pago con el token de la cuenta que cobra. */
  private async suscripcionDelCobro(cobroId: string, mpUserId: string | null): Promise<string | null> {
    if (!mpUserId) return null;
    const cuenta = await this.prisma.cuentaMercadoPago.findFirst({ where: { mpUserId }, select: { userId: true } });
    const token = cuenta && (await this.cuentas.tokenDe(cuenta.userId));
    return token ? (await this.mp.obtenerCobro(token.accessToken, cobroId)).preapproval_id : null;
  }

  /** Red de seguridad del webhook, y la baja de los links que nadie usó. Devuelve cuántas miró. */
  async conciliar(ahora: Date = new Date()): Promise<number> {
    const hace = (minutos: number) => new Date(ahora.getTime() - minutos * MS_POR_MINUTO);
    const sinRevisar = (minutos: number) => ({ OR: [{ revisadaAt: null }, { revisadaAt: { lt: hace(minutos) } }] });
    // Un corte justo al crear el link deja la fila sin nada que cobrar.
    await this.prisma.suscripcionCliente.deleteMany({
      where: { estado: 'pendiente', mpPreapprovalId: null, createdAt: { lt: hace(60) } },
    });
    const aMirar = await this.prisma.suscripcionCliente.findMany({
      where: {
        mpPreapprovalId: { not: null },
        OR: [
          { estado: 'pendiente', ...sinRevisar(MINUTOS_ENTRE_REVISIONES.pendiente) },
          { estado: { in: ['activa', 'pausada'] }, ...sinRevisar(MINUTOS_ENTRE_REVISIONES.viva) },
        ],
      },
      orderBy: { revisadaAt: { sort: 'asc', nulls: 'first' } },
      take: MAX_POR_BARRIDO,
    });
    for (const suscripcion of aMirar) {
      try {
        const actual = await this.sincronizar(suscripcion, ahora);
        if (actual?.estado === 'pendiente' && this.linkVencido(actual, ahora)) await this.cancelar(actual, 'sistema', ahora);
      } catch (error) {
        this.logger.warn(`No se pudo revisar la suscripción de cliente ${suscripcion.id}: ${(error as Error).message}`);
      }
    }
    return aMirar.length;
  }

  /** Relee la suscripción y sus cobros, y aplica lo que cambió. null si no hay con qué token preguntar. */
  private async sincronizar(suscripcion: SuscripcionCliente, ahora: Date = new Date()): Promise<SuscripcionCliente | null> {
    // Se marca antes de preguntar: una que falla siempre no le saca el turno a las demás.
    await this.prisma.suscripcionCliente.update({ where: { id: suscripcion.id }, data: { revisadaAt: ahora } });
    const accessToken = await this.tokenPara(suscripcion);
    if (!accessToken || !suscripcion.mpPreapprovalId) return null;

    const enMp = await this.mp.obtenerSuscripcionDeCliente(accessToken, suscripcion.mpPreapprovalId);
    const hechos = await this.registrarCobros(suscripcion, accessToken, ahora);
    await this.aplicarEstado(suscripcion, enMp, hechos, ahora);
    await this.terminarRebaja(suscripcion, accessToken, hechos, ahora);
    return this.prisma.suscripcionCliente.findUnique({ where: { id: suscripcion.id } });
  }

  private async aplicarEstado(suscripcion: SuscripcionCliente, enMp: Preapproval, hechos: number, ahora: Date): Promise<void> {
    // Cancelada o terminada es definitivo: una lectura vieja no la revive.
    if (!estaViva(suscripcion.estado)) return;
    const estado = estadoSegunMp(enMp.status, suscripcion.cobros, hechos);
    if (!estado) {
      this.logger.warn(`Mercado Pago devolvió un estado desconocido para la suscripción de cliente ${suscripcion.id}.`);
      return;
    }
    const proximo = enMp.next_payment_date ? new Date(enMp.next_payment_date) : null;
    const proximoCobroAt = estado === 'activa' && proximo && !Number.isNaN(proximo.getTime()) ? proximo : null;
    if (estado === suscripcion.estado) {
      if (proximoCobroAt?.getTime() !== suscripcion.proximoCobroAt?.getTime()) {
        await this.prisma.suscripcionCliente.update({ where: { id: suscripcion.id }, data: { proximoCobroAt } });
      }
      return;
    }
    const primeraVez = suscripcion.activadaAt === null && (estado === 'activa' || hechos > 0);
    const paso = await this.pasarA(suscripcion, estado, {
      proximoCobroAt,
      ...(primeraVez ? { activadaAt: ahora } : {}),
      ...(estado === 'cancelada' ? { canceladaPor: suscripcion.canceladaPor ?? 'mercadopago' } : {}),
      ...(estaViva(estado) ? {} : { finalizadaAt: ahora }),
    });
    if (!paso) return;
    this.logger.log(`Suscripción de cliente ${suscripcion.id}: de "${suscripcion.estado}" a "${estado}".`);
    if (primeraVez && (estado === 'activa' || estado === 'terminada')) await this.alActivarse(suscripcion);
  }

  /**
   * Cambia el estado una sola vez aunque lleguen dos avisos juntos, y le cuenta
   * al dueño lo que tiene que saber. false si otro ya lo había cambiado.
   */
  private async pasarA(
    suscripcion: SuscripcionCliente,
    estado: SuscripcionCliente['estado'],
    datos: Prisma.SuscripcionClienteUpdateManyMutationInput,
  ): Promise<boolean> {
    const { count } = await this.prisma.suscripcionCliente.updateMany({
      where: { id: suscripcion.id, estado: suscripcion.estado },
      data: { ...datos, estado, ...(estado === 'cancelada' ? { proximoCobroAt: null } : {}) },
    });
    if (count === 0) return false;
    // Un link que no se llegó a usar no es noticia, y el dueño ya sabe lo que canceló él.
    const teniaVida = suscripcion.estado !== 'pendiente';
    if (estado === 'pausada' && teniaVida) await this.avisar(suscripcion, avisoSuscripcionPausada(suscripcion));
    if (estado === 'cancelada' && teniaVida && datos.canceladaPor !== 'dueno') {
      await this.avisar(suscripcion, avisoSuscripcionCancelada(suscripcion, datos.canceladaPor === 'cliente'));
    }
    return true;
  }

  private async alActivarse(suscripcion: SuscripcionCliente): Promise<void> {
    await this.avisar(suscripcion, avisoSuscripcionNueva(suscripcion));
    if (suscripcion.dePrueba || !suscripcion.conversationId) return;
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: suscripcion.conversationId },
      select: { remoteJid: true },
    });
    if (!conversation) return;
    // Nunca lanza; Mercado Pago además le manda su propio email.
    await this.notificaciones.avisarAlCliente(suscripcion.userId, conversation.remoteJid, mensajeSuscripcionActiva(suscripcion));
  }

  /**
   * Cuando ya se cobraron todos los cobros con rebaja, Mercado Pago vuelve al
   * precio de lista desde el próximo y se le avisa al cliente. Si Mercado Pago
   * no lo acepta (por ejemplo, está pausada) se reintenta en la próxima revisión.
   */
  private async terminarRebaja(suscripcion: SuscripcionCliente, accessToken: string, hechos: number, ahora: Date): Promise<void> {
    const rebaja = await this.prisma.intentoRetencion.findFirst({
      where: { suscripcionClienteId: suscripcion.id, estado: 'aceptado', restauradoAt: null },
    });
    if (!rebaja || rebaja.cobrosAlAceptar === null || rebaja.cobros === null) return;
    if (hechos < rebaja.cobrosAlAceptar + rebaja.cobros) return;
    const actual = await this.prisma.suscripcionCliente.findUnique({ where: { id: suscripcion.id } });
    if (!actual || actual.estado !== 'activa' || !actual.mpPreapprovalId) return;
    try {
      await this.mp.cambiarMontoSuscripcionDeCliente(accessToken, actual.mpPreapprovalId, actual.precioCentavos / 100);
    } catch (error) {
      this.logger.warn(`No se pudo volver al precio de lista la suscripción de cliente ${actual.id}: ${(error as Error).message}`);
      return;
    }
    const { count } = await this.prisma.intentoRetencion.updateMany({
      where: { id: rebaja.id, restauradoAt: null },
      data: { restauradoAt: ahora },
    });
    if (count === 0 || actual.dePrueba || !actual.conversationId) return;
    const conversation = await this.prisma.conversation.findUnique({ where: { id: actual.conversationId }, select: { remoteJid: true } });
    if (conversation) await this.notificaciones.avisarAlCliente(actual.userId, conversation.remoteJid, mensajeFinDeRebaja(actual));
  }

  /** Guarda como venta cada cobro aprobado que falte. Devuelve cuántos lleva la suscripción. */
  private async registrarCobros(suscripcion: SuscripcionCliente, accessToken: string, ahora: Date): Promise<number> {
    const cobros = await this.mp.buscarCobros(accessToken, suscripcion.mpPreapprovalId as string);
    const aprobados = [
      ...new Set(cobros.flatMap(({ payment }) => (payment?.id && payment.status === 'approved' ? [String(payment.id)] : []))),
    ];
    const guardados = new Set(
      (await this.prisma.venta.findMany({ where: { mpPaymentId: { in: aprobados } }, select: { mpPaymentId: true } })).map(
        (venta) => venta.mpPaymentId,
      ),
    );
    for (const pagoId of aprobados) {
      if (guardados.has(pagoId)) continue;
      const pago = await this.mp.obtenerPago(accessToken, pagoId);
      if (pago.status !== 'approved' || pago.currency_id !== suscripcion.moneda || pago.transaction_amount <= 0) continue;
      if (pago.collector_id !== undefined && String(pago.collector_id) !== suscripcion.mpUserId) continue;
      await this.registrarCobro(suscripcion, pago, ahora);
    }
    return this.prisma.venta.count({ where: { suscripcionClienteId: suscripcion.id } });
  }

  private async registrarCobro(suscripcion: SuscripcionCliente, pago: PagoMp, ahora: Date): Promise<void> {
    // Lo que de verdad se cobró: el comercio puede haber cambiado el monto en Mercado Pago.
    const cobrado = Math.round(pago.transaction_amount * 100);
    const aprobado = pago.date_approved ? new Date(pago.date_approved) : ahora;
    const pagadaAt = Number.isNaN(aprobado.getTime()) ? ahora : aprobado;
    try {
      const venta = await this.prisma.venta.create({
        data: {
          userId: suscripcion.userId,
          conversationId: suscripcion.conversationId,
          suscripcionClienteId: suscripcion.id,
          nombreCliente: suscripcion.nombreCliente,
          telefonoCliente: suscripcion.telefonoCliente,
          estado: 'pagada',
          medioPago: 'mercadopago',
          totalCentavos: cobrado,
          moneda: suscripcion.moneda,
          mpPaymentId: String(pago.id),
          dePrueba: suscripcion.dePrueba,
          pagadaAt,
          // El histórico va por fecha del pedido: la de un cobro es la del pago.
          createdAt: pagadaAt,
          items: {
            create: [
              {
                productoId: suscripcion.productoId,
                codigo: suscripcion.codigo,
                nombreProducto: suscripcion.nombreProducto,
                cantidad: 1,
                precioUnitarioCentavos: cobrado,
                subtotalCentavos: cobrado,
              },
            ],
          },
        },
      });
      await this.registro.avanzarPorVenta(venta, 'pagado');
      await this.avisar(suscripcion, avisoCobroDeSuscripcion(suscripcion, venta));
    } catch (error) {
      // Dos avisos del mismo cobro a la vez: `mpPaymentId` es único y el otro ya lo guardó.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return;
      throw error;
    }
  }

  /** Un aviso que falla no frena lo demás. */
  private async avisar(suscripcion: SuscripcionCliente, aviso: Aviso): Promise<void> {
    try {
      await this.notificaciones.avisar(suscripcion.userId, aviso);
    } catch (error) {
      this.logger.error(`No se pudo guardar el aviso ${aviso.tipo} para ${suscripcion.userId}: ${(error as Error).name}`);
    }
  }
}
