import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { claveDelMensaje } from '../../seguimientos/seguimientos.service.js';
import { SubscriptionService } from '../../subscription/subscription.service.js';
import { CanalesWhatsapp } from '../proveedor/canales.service.js';
import { CloudProveedor } from './cloud.proveedor.js';
import { despachar, EnviosEnCurso, huella } from './despacho.js';
import { motivoDeCodigo, nombreParaPlantilla, type MotivoAviso } from './plantilla-pago.js';
import { armarMensaje, clavesDe } from './plantillas.rules.js';
import { PlantillasWhatsapp } from './plantillas.service.js';
import type { EstadoDeEnvio } from './webhook.js';

const CADA_MS = 60_000;
/** Cuántos salen por vuelta: el resto queda para la próxima. */
const POR_VUELTA = 20;
/** Uno "enviando" más viejo que esto al arrancar quedó de un proceso anterior. */
const ENVIO_ABANDONADO_MS = 60_000;
/**
 * Lo que el cliente escribe apenas se programa ("dale, gracias") no cuenta.
 * Si vuelve a escribir después, la charla siguió sola y el asistente ya pudo
 * reprogramarlo: el que quedó no sale.
 */
const GRACIA_DESPEDIDA_MS = 30 * 60_000;

/** Por qué no salió. Códigos fijos: van a la base y a los logs. */
type Motivo = MotivoAviso | 'suscripcion_vencida';
/** Por qué ya no tiene sentido mandarlo. */
type MotivoCancelacion = 'sin_chat' | 'atencion_humana' | 'trato_cancelado' | 'compro' | 'volvio_a_escribir';

type Pendiente = { id: string; userId: string; conversationId: string; mensaje: string; createdAt: Date };

type Resultado =
  | { estado: 'aceptado'; idExterno: string; texto: string }
  | { estado: 'no_enviado' | 'incierto'; motivo: Motivo }
  | { estado: 'cancelado'; motivo: MotivoCancelacion };

function noEnviado(motivo: Motivo): Resultado {
  return { estado: 'no_enviado', motivo };
}

/**
 * Manda los seguimientos de compras postergadas cuando les llega la hora, con
 * la plantilla de seguimiento que activó el dueño. Como `AvisosDePago`: la fila
 * pasa a "enviando" antes de llamar a Meta y nunca se reintenta; ante la duda
 * queda "incierto". Después de mandarlo no se hace nada más: si el cliente no
 * contesta, el chat queda como está.
 *
 * `setInterval` y réplica única, igual que ConciliacionService. Los logs
 * llevan sólo ids y códigos.
 */
@Injectable()
export class EnvioSeguimientos implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EnvioSeguimientos.name);
  private readonly enCurso = new EnviosEnCurso();
  private timer?: NodeJS.Timeout;
  private corriendo = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly canales: CanalesWhatsapp,
    private readonly cloud: CloudProveedor,
    private readonly plantillas: PlantillasWhatsapp,
    private readonly suscripciones: SubscriptionService,
  ) {}

  onModuleInit(): void {
    this.cloud.escucharEstados((userId, estado) => {
      this.registrarEstado(userId, estado).catch((error: unknown) =>
        this.logger.error(`No se pudo registrar el estado de un seguimiento de ${userId}: ${(error as Error).name}`),
      );
    });
    this.cerrarAbandonados().catch((error: unknown) =>
      this.logger.error(`No se pudieron cerrar los seguimientos abandonados: ${(error as Error).name}`),
    );
    this.timer = setInterval(() => void this.barrer(), CADA_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async barrer(ahora: () => Date = () => new Date()): Promise<void> {
    if (this.corriendo) return;
    this.corriendo = true;
    try {
      const vencidos = await this.prisma.seguimientoVenta.findMany({
        where: { estado: 'programado', programadoPara: { lte: ahora() } },
        select: { id: true, userId: true, conversationId: true, mensaje: true, createdAt: true },
        orderBy: { programadoPara: 'asc' },
        take: POR_VUELTA,
      });
      for (const seguimiento of vencidos) await this.enviar(seguimiento);
    } catch (error) {
      this.logger.error(`Falló el barrido de seguimientos: ${(error as Error).name}`);
    } finally {
      this.corriendo = false;
    }
  }

  // ─── Envío ──────────────────────────────────────────────────────────────────

  private async enviar(seguimiento: Pendiente): Promise<void> {
    const { id, userId } = seguimiento;
    // Se toma antes de mandar: si otra vuelta o el asistente lo cambiaron, no sale.
    const { count } = await this.prisma.seguimientoVenta.updateMany({
      where: { id, estado: 'programado' },
      data: { estado: 'enviando' },
    });
    if (count === 0) return;

    const resultado = await this.enCurso.seguir(userId, this.intentar(seguimiento)).catch((error: unknown) => {
      // `despachar` no lanza: lo que falla acá es anterior a llamar a Meta para mandar.
      this.logger.error(`Falló el seguimiento ${id} antes de mandarlo: ${(error as Error).name}`);
      return noEnviado('error_interno');
    });
    if (resultado.estado !== 'aceptado') {
      this.logger.log(`Seguimiento ${id}: ${resultado.estado} (${resultado.motivo}).`);
      await this.prisma.seguimientoVenta.updateMany({
        where: { id, estado: 'enviando' },
        data: { estado: resultado.estado, motivo: resultado.motivo, mensaje: '' },
      });
      return;
    }
    await this.prisma.seguimientoVenta.update({
      where: { id },
      data: { estado: 'aceptado', idExternoHash: huella(resultado.idExterno), enviadoAt: new Date(), mensaje: '' },
    });
    await this.guardarEnHistorial(seguimiento, resultado.texto).catch((error: unknown) =>
      this.logger.error(`No se guardó en el chat el seguimiento ${id}: ${(error as Error).name}`),
    );
  }

  private async intentar({ userId, conversationId, mensaje, createdAt }: Pendiente): Promise<Resultado> {
    const chat = await this.prisma.conversation.findFirst({
      where: { id: conversationId, userId },
      select: { remoteJid: true, nombreCliente: true, atencion: true, tratoCanceladoAt: true },
    });
    if (!chat) return { estado: 'cancelado', motivo: 'sin_chat' };
    // Lo atiende una persona: que decida ella si le escribe.
    if (chat.atencion === 'humana') return { estado: 'cancelado', motivo: 'atencion_humana' };
    if (chat.tratoCanceladoAt && chat.tratoCanceladoAt > createdAt) return { estado: 'cancelado', motivo: 'trato_cancelado' };
    // Compró mientras tanto: no hay nada que retomar.
    const compro = await this.prisma.venta.count({ where: { conversationId, userId, createdAt: { gt: createdAt } } });
    if (compro > 0) return { estado: 'cancelado', motivo: 'compro' };
    const volvio = await this.prisma.message.count({
      where: { conversationId, role: 'user', createdAt: { gt: new Date(createdAt.getTime() + GRACIA_DESPEDIDA_MS) } },
    });
    if (volvio > 0) return { estado: 'cancelado', motivo: 'volvio_a_escribir' };
    if (!(await this.suscripciones.asistenteActivo(userId))) return noEnviado('suscripcion_vencida');

    const canal = await this.canales.estado(userId);
    if (canal.automatizacionPausada) return noEnviado('automatizacion_pausada');
    const sesion = canal.proveedor === 'cloud' ? this.cloud.sesionVinculada(userId) : null;
    if (!sesion) return noEnviado('sin_conexion');

    const plantilla = await this.plantillas.paraSeguimiento(userId, sesion);
    if (!plantilla) return noEnviado('plantilla_sin_activar');
    const valores = await this.valoresDe(userId, chat.nombreCliente, mensaje, clavesDe(plantilla.texto));
    const armado = armarMensaje(plantilla, valores);
    if (!armado) return noEnviado('sin_datos');
    const estado = await this.plantillas.estado(sesion, plantilla);
    if (estado !== 'aprobada') return noEnviado(`plantilla_${estado}`);

    const resultado = await despachar(this.canales, canal, sesion, chat.remoteJid, { plantilla: armado.template });
    if (resultado.estado === 'aceptado') return { ...resultado, texto: armado.texto };
    return { estado: resultado.estado, motivo: resultado.motivo };
  }

  /**
   * Cómo saldría hoy, para mostrárselo al dueño en el chat: la plantilla activa
   * con los datos del cliente. Sin plantilla, sin conexión o sin datos, null
   * (la web muestra sólo el mensaje). No llama a Meta.
   */
  async vistaPrevia(userId: string, nombreCliente: string | null, mensaje: string): Promise<string | null> {
    const sesion = this.cloud.sesionVinculada(userId);
    if (!sesion || !mensaje) return null;
    const plantilla = await this.plantillas.paraSeguimiento(userId, sesion);
    if (!plantilla) return null;
    return armarMensaje(plantilla, await this.valoresDe(userId, nombreCliente, mensaje, clavesDe(plantilla.texto)))?.texto ?? null;
  }

  /** Los valores de la plantilla: lo de Trato y las variables fijas del dueño. Lo que no se usa no se lee. */
  private async valoresDe(userId: string, nombreCliente: string | null, mensaje: string, claves: string[]): Promise<Map<string, string>> {
    const valores = new Map([
      ['nombre', nombreParaPlantilla(nombreCliente)],
      ['seguimiento', mensaje],
    ]);
    if (claves.includes('negocio')) valores.set('negocio', await this.plantillas.negocio(userId));
    if (claves.some((clave) => !valores.has(clave))) {
      for (const { clave, tipo, valor } of (await this.plantillas.variables(userId)).values()) {
        // La de "escribir al enviar" no tiene valor: lo guardado es sólo el ejemplo para Meta.
        if (tipo === 'fija' && !valores.has(clave)) valores.set(clave, valor);
      }
    }
    return valores;
  }

  /** Mismo formato que un mensaje del asistente: así lo ven el dueño en Chats y el asistente si el cliente contesta. */
  private async guardarEnHistorial({ id, conversationId }: Pendiente, texto: string): Promise<void> {
    await this.prisma.message.create({
      data: { conversationId, role: 'assistant', content: { content: texto }, clave: claveDelMensaje(id) },
    });
    // Mueve el chat en el panel, como cualquier mensaje nuevo.
    await this.prisma.conversation.updateMany({ where: { id: conversationId }, data: { updatedAt: new Date() } });
  }

  // ─── Estados del webhook ────────────────────────────────────────────────────

  /** Lo que pasó con un seguimiento ya aceptado. Los repetidos, fuera de orden o de otros mensajes no hacen nada. */
  async registrarEstado(userId: string, evento: EstadoDeEnvio): Promise<void> {
    await this.enCurso.esperar(userId);
    const idExternoHash = huella(evento.id);
    const motivo = evento.estado === 'fallido' ? motivoDeCodigo(evento.codigo) : null;
    const { count } = await this.prisma.seguimientoVenta.updateMany({
      where: { userId, idExternoHash, estado: 'aceptado' },
      data: { estado: evento.estado, motivo },
    });
    if (count === 0 || !motivo) return;
    const seguimiento = await this.prisma.seguimientoVenta.findUnique({ where: { idExternoHash }, select: { id: true } });
    if (!seguimiento) return;
    this.logger.warn(`Seguimiento ${seguimiento.id}: fallido (${motivo}).`);
    // No llegó: que no figure como dicho en el chat ni lo lea así el asistente.
    await this.prisma.message.deleteMany({ where: { conversation: { userId }, clave: claveDelMensaje(seguimiento.id) } });
  }

  /** Los que quedaron a mitad de un envío cuando se apagó la API: no se sabe si salieron. */
  private async cerrarAbandonados(): Promise<void> {
    const { count } = await this.prisma.seguimientoVenta.updateMany({
      where: { estado: 'enviando', updatedAt: { lt: new Date(Date.now() - ENVIO_ABANDONADO_MS) } },
      data: { estado: 'incierto', motivo: 'reinicio', mensaje: '' },
    });
    if (count > 0) this.logger.warn(`${count} seguimientos quedaron a mitad del envío: quedan inciertos.`);
  }
}
