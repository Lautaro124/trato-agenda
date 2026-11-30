import { createHash } from 'node:crypto';
import { BadGatewayException, ConflictException, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { avisoPagoSinAvisar } from '../../notificaciones/avisos.js';
import { NotificacionesService, type AvisoDePago } from '../../notificaciones/notificaciones.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CanalesWhatsapp, type EstadoCanal } from '../proveedor/canales.service.js';
import { WhatsappService } from '../whatsapp.service.js';
import { CloudProveedor, SinDestinatario, type SesionCloud } from './cloud.proveedor.js';
import { ErrorDeGraph } from './graph.client.js';
import { mensajeDePlantilla, motivoDeCodigo, type EstadoPlantilla, type MotivoAviso } from './plantilla-pago.js';
import type { EstadoDeEnvio } from './webhook.js';

/** Un aviso "enviando" más viejo que esto al arrancar quedó de un proceso anterior. */
const ENVIO_ABANDONADO_MS = 60_000;

type Medio = 'texto' | 'plantilla';

type Resultado =
  | { estado: 'aceptado'; medio: Medio; idExterno: string; texto: string }
  | { estado: 'no_enviado' | 'incierto'; medio: Medio | null; motivo: MotivoAviso };

/** Lo que ve el dueño de su plantilla de aviso de pago. */
export type ConfiguracionAvisoDePago = { activo: boolean; plantilla: EstadoPlantilla };

/** El id de un mensaje puede llevar el número del cliente: se guarda sólo su huella. */
function huella(idExterno: string): string {
  return createHash('sha256').update(idExterno).digest('hex');
}

function claveDelMensaje(ventaId: string): string {
  return `aviso-pago:${ventaId}`;
}

function noEnviado(motivo: MotivoAviso, medio: Medio | null = null): Resultado {
  return { estado: 'no_enviado', medio, motivo };
}

/** Qué le sirve saber al dueño de un motivo. */
function causaDe(motivo: MotivoAviso): Parameters<typeof avisoPagoSinAvisar>[1] {
  if (motivo.startsWith('plantilla_')) return 'plantilla';
  if (motivo === 'pago_en_meta') return 'cobro_meta';
  if (motivo === 'sin_respuesta' || motivo === 'reinicio') return 'incierto';
  return 'otra';
}

/**
 * El aviso de pago aprobado al cliente. Por Baileys sale como siempre. Por la
 * API oficial, dentro de la ventana de 24 h va el texto de siempre (o el
 * propio del dueño); afuera, la plantilla, sólo si el dueño la activó y Meta
 * la tiene aprobada, de utilidad, en el idioma y con el texto esperados.
 *
 * Meta no ofrece una clave de idempotencia documentada, así que la fila de
 * `AvisoPago` se crea antes de llamarla y nunca se reintenta: ante la duda
 * queda "incierto" y se le avisa al dueño.
 */
@Injectable()
export class AvisosDePago implements OnModuleInit {
  private readonly logger = new Logger(AvisosDePago.name);
  /** Envíos en curso por cuenta: un estado del webhook puede llegar antes que la respuesta de Meta. */
  private readonly enCurso = new Map<string, Set<Promise<unknown>>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly canales: CanalesWhatsapp,
    private readonly whatsapp: WhatsappService,
    private readonly cloud: CloudProveedor,
    private readonly notificaciones: NotificacionesService,
  ) {}

  onModuleInit(): void {
    this.notificaciones.usarCanalDePago((aviso) => this.enviar(aviso));
    this.cloud.escucharEstados((userId, estado) => {
      this.registrarEstado(userId, estado).catch((error: unknown) =>
        this.logger.error(`No se pudo registrar el estado de un envío de ${userId}: ${(error as Error).name}`),
      );
    });
    this.cerrarAbandonados().catch((error: unknown) =>
      this.logger.error(`No se pudieron cerrar los avisos de pago abandonados: ${(error as Error).name}`),
    );
  }

  // ─── Envío ──────────────────────────────────────────────────────────────────

  /** true sólo si salió (por la API oficial: si Meta lo aceptó, que no es lo mismo que entregado). */
  async enviar(aviso: AvisoDePago): Promise<boolean> {
    const canal = await this.canales.estado(aviso.userId);
    if (canal.proveedor !== 'cloud') {
      return this.whatsapp.enviarAlCliente(aviso.userId, aviso.remoteJid, aviso.texto);
    }
    const tarea = this.enviarPorCloud(canal, aviso);
    const deLaCuenta = this.enCurso.get(aviso.userId) ?? new Set<Promise<unknown>>();
    this.enCurso.set(aviso.userId, deLaCuenta.add(tarea));
    try {
      return await tarea;
    } finally {
      deLaCuenta.delete(tarea);
      if (deLaCuenta.size === 0) this.enCurso.delete(aviso.userId);
    }
  }

  private async enviarPorCloud(canal: EstadoCanal, aviso: AvisoDePago): Promise<boolean> {
    const { userId, ventaId } = aviso;
    const { count } = await this.prisma.avisoPago.createMany({ data: [{ ventaId, userId }], skipDuplicates: true });
    // Ya se intentó: salga como haya salido, no se repite.
    if (count === 0) return false;

    const resultado = await this.intentar(canal, aviso).catch((error: unknown) => {
      // `despachar` no lanza: lo que falla acá es anterior a llamar a Meta para mandar.
      this.logger.error(`Falló el aviso de pago de la venta ${ventaId} antes de mandarlo: ${(error as Error).name}`);
      return noEnviado('error_interno');
    });
    if (resultado.estado !== 'aceptado') {
      await this.cerrar(userId, ventaId, resultado);
      return false;
    }
    await this.prisma.avisoPago.update({
      where: { ventaId },
      data: { estado: 'aceptado', medio: resultado.medio, idExternoHash: huella(resultado.idExterno) },
    });
    await this.guardarEnHistorial(aviso, resultado.texto).catch((error: unknown) =>
      this.logger.error(`No se guardó en el chat el aviso de pago de la venta ${ventaId}: ${(error as Error).name}`),
    );
    return true;
  }

  private async intentar(canal: EstadoCanal, aviso: AvisoDePago): Promise<Resultado> {
    const { userId, remoteJid, texto } = aviso;
    if (canal.automatizacionPausada) return noEnviado('automatizacion_pausada');
    const sesion = this.cloud.sesionVinculada(userId);
    if (!sesion) return noEnviado('sin_conexion');

    if (await sesion.ventanaAbierta(remoteJid)) {
      const libre = await this.despachar(canal, sesion, aviso, 'texto', { texto }, texto);
      // Meta dijo que no porque la ventana ya cerró: no salió nada, así que se puede probar con la plantilla.
      if (libre.estado !== 'no_enviado' || libre.motivo !== 'ventana_cerrada') return libre;
    }

    const cuenta = await this.prisma.cuentaWhatsappCloud.findUnique({
      where: { userId },
      select: { avisosPorPlantilla: true },
    });
    if (!cuenta?.avisosPorPlantilla) return noEnviado('plantilla_sin_activar');
    const mensaje = mensajeDePlantilla(aviso);
    if (!mensaje) return noEnviado('sin_importe');
    const estado = await this.estadoPlantilla(sesion);
    if (estado !== 'aprobada') return noEnviado(`plantilla_${estado}`);
    return this.despachar(canal, sesion, aviso, 'plantilla', { plantilla: mensaje.template }, mensaje.texto);
  }

  /** La única llamada que manda algo. No lanza: separa lo que seguro no salió de lo que no se sabe. */
  private async despachar(
    canal: EstadoCanal,
    sesion: SesionCloud,
    aviso: AvisoDePago,
    medio: Medio,
    contenido: Parameters<SesionCloud['enviarConId']>[1],
    texto: string,
  ): Promise<Resultado> {
    // Mientras se consultaba pudieron pausar, desconectar o cambiar de número.
    if (!sesion.vigente() || !this.canales.vigente(aviso.userId, 'cloud', canal.generacion)) {
      return noEnviado('canal_cambiado');
    }
    try {
      const idExterno = await sesion.enviarConId(aviso.remoteJid, contenido);
      // Un 200 sin id no dice si salió.
      return idExterno
        ? { estado: 'aceptado', medio, idExterno, texto }
        : { estado: 'incierto', medio, motivo: 'sin_respuesta' };
    } catch (error) {
      if (error instanceof SinDestinatario) return noEnviado('sin_numero');
      // Sólo un 4xx es un rechazo. Un 5xx, un corte o un plazo vencido pudieron salir igual.
      if (error instanceof ErrorDeGraph && error.estado >= 400 && error.estado < 500) {
        return noEnviado(error.tokenInvalido ? 'volver_a_vincular' : motivoDeCodigo(error.codigo), medio);
      }
      return { estado: 'incierto', medio, motivo: 'sin_respuesta' };
    }
  }

  private async estadoPlantilla(sesion: SesionCloud): Promise<EstadoPlantilla> {
    return sesion.estadoPlantillaPago().catch((error: unknown) => {
      this.logger.warn(
        `No se pudo consultar la plantilla de pago de ${sesion.userId}: ${error instanceof ErrorDeGraph ? error.message : (error as Error).name}`,
      );
      return 'sin_verificar' as const;
    });
  }

  /** Deja el resultado en la base, en los logs (sólo códigos e ids propios) y en el panel del dueño. */
  private async cerrar(
    userId: string,
    ventaId: string,
    { estado, medio, motivo }: Exclude<Resultado, { estado: 'aceptado' }>,
  ): Promise<void> {
    this.logger.warn(`Aviso de pago de la venta ${ventaId}: ${estado} (${motivo}).`);
    await this.prisma.avisoPago.updateMany({
      where: { ventaId, userId, estado: 'enviando' },
      data: { estado, medio, motivo },
    });
    await this.notificaciones.avisar(userId, avisoPagoSinAvisar(ventaId, causaDe(motivo)));
  }

  /** Mismo formato que un mensaje del asistente. La clave permite sacarlo si al final no llegó. */
  private async guardarEnHistorial({ userId, ventaId, remoteJid }: AvisoDePago, texto: string): Promise<void> {
    const conversation = await this.prisma.conversation.findUnique({
      where: { userId_remoteJid: { userId, remoteJid } },
      select: { id: true },
    });
    if (!conversation) return;
    await this.prisma.message.create({
      data: {
        conversationId: conversation.id,
        role: 'assistant',
        content: { content: texto },
        clave: claveDelMensaje(ventaId),
      },
    });
  }

  // ─── Estados del webhook ────────────────────────────────────────────────────

  /**
   * Lo que pasó con un mensaje de la cuenta. Sólo cambia un aviso "aceptado",
   * así un estado repetido o fuera de orden no hace nada; los de otros
   * mensajes no coinciden con ninguna huella.
   */
  async registrarEstado(userId: string, evento: EstadoDeEnvio): Promise<void> {
    await Promise.allSettled(this.enCurso.get(userId) ?? []);
    const idExternoHash = huella(evento.id);
    const motivo = evento.estado === 'fallido' ? motivoDeCodigo(evento.codigo) : null;
    const { count } = await this.prisma.avisoPago.updateMany({
      where: { userId, idExternoHash, estado: 'aceptado' },
      data: { estado: evento.estado, motivo },
    });
    if (count === 0 || !motivo) return;
    const aviso = await this.prisma.avisoPago.findUnique({ where: { idExternoHash }, select: { ventaId: true } });
    if (!aviso) return;
    this.logger.warn(`Aviso de pago de la venta ${aviso.ventaId}: fallido (${motivo}).`);
    // No llegó: que no figure como dicho en el chat ni lo lea así el asistente.
    await this.prisma.message.deleteMany({
      where: { conversation: { userId }, clave: claveDelMensaje(aviso.ventaId) },
    });
    await this.notificaciones.avisar(userId, avisoPagoSinAvisar(aviso.ventaId, causaDe(motivo)));
  }

  /** Los que quedaron a mitad de un envío cuando se apagó la API: no se sabe si salieron. */
  private async cerrarAbandonados(): Promise<void> {
    const abandonados = await this.prisma.avisoPago.findMany({
      where: { estado: 'enviando', createdAt: { lt: new Date(Date.now() - ENVIO_ABANDONADO_MS) } },
      select: { ventaId: true, userId: true },
    });
    for (const { ventaId, userId } of abandonados) {
      await this.cerrar(userId, ventaId, { estado: 'incierto', medio: null, motivo: 'reinicio' });
    }
  }

  // ─── Panel ──────────────────────────────────────────────────────────────────

  async configuracion(userId: string): Promise<ConfiguracionAvisoDePago> {
    const sesion = this.sesionDe(userId);
    const [cuenta, plantilla] = await Promise.all([
      this.prisma.cuentaWhatsappCloud.findUnique({ where: { userId }, select: { avisosPorPlantilla: true } }),
      this.estadoPlantilla(sesion),
    ]);
    return { activo: cuenta?.avisosPorPlantilla ?? false, plantilla };
  }

  /** El dueño acepta (o deja de aceptar) que Meta le cobre los avisos fuera de la ventana. */
  async activar(userId: string, activo: boolean): Promise<{ activo: boolean }> {
    const { wabaId } = this.sesionDe(userId);
    const { count } = await this.prisma.cuentaWhatsappCloud.updateMany({
      where: { userId, wabaId },
      data: { avisosPorPlantilla: activo },
    });
    if (count === 0) throw new ConflictException('Tu WhatsApp cambió: actualizá la página y probá de nuevo.');
    return { activo };
  }

  /** Crea la plantilla en la WABA del dueño si todavía no existe. No activa el envío. */
  async preparar(userId: string): Promise<{ plantilla: EstadoPlantilla }> {
    try {
      return { plantilla: await this.cloud.prepararPlantillaPago(this.sesionDe(userId)) };
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      this.logger.warn(
        `No se pudo preparar la plantilla de pago de ${userId}: ${error instanceof ErrorDeGraph ? error.message : (error as Error).name}`,
      );
      throw new BadGatewayException('Meta no pudo preparar la plantilla. Probá de nuevo en unos minutos.');
    }
  }

  private sesionDe(userId: string): SesionCloud {
    const sesion = this.cloud.sesionVinculada(userId);
    if (!sesion) throw new ConflictException('Conectá tu WhatsApp Business con la API oficial primero.');
    return sesion;
  }
}
