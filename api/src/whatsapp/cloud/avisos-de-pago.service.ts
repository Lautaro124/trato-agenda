import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { formatearMonto } from '../../comercio/catalogo.rules.js';
import { detalleDeRenglones } from '../../comercio/ventas.rules.js';
import { avisoPagoSinAvisar } from '../../notificaciones/avisos.js';
import { NotificacionesService, type AvisoDePago } from '../../notificaciones/notificaciones.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CanalesWhatsapp, type EstadoCanal } from '../proveedor/canales.service.js';
import { WhatsappService } from '../whatsapp.service.js';
import { CloudProveedor, type SesionCloud } from './cloud.proveedor.js';
import { despachar, EnviosEnCurso, huella } from './despacho.js';
import { motivoDeCodigo, nombreParaPlantilla, type MotivoAviso } from './plantilla-pago.js';
import { armarMensaje, clavesDe } from './plantillas.rules.js';
import { PlantillasWhatsapp } from './plantillas.service.js';
import type { EstadoDeEnvio } from './webhook.js';

/** Un aviso "enviando" más viejo que esto al arrancar quedó de un proceso anterior. */
const ENVIO_ABANDONADO_MS = 60_000;

type Medio = 'texto' | 'plantilla';

type Resultado =
  | { estado: 'aceptado'; medio: Medio; idExterno: string; texto: string }
  | { estado: 'no_enviado' | 'incierto'; medio: Medio | null; motivo: MotivoAviso };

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
 * propio del dueño); afuera, la plantilla que el dueño activó (la de Trato o
 * una propia), sólo si Meta la tiene aprobada, de utilidad, en el idioma y con
 * el texto esperados.
 *
 * Meta no ofrece una clave de idempotencia documentada, así que la fila de
 * `AvisoPago` se crea antes de llamarla y nunca se reintenta: ante la duda
 * queda "incierto" y se le avisa al dueño.
 */
@Injectable()
export class AvisosDePago implements OnModuleInit {
  private readonly logger = new Logger(AvisosDePago.name);
  private readonly enCurso = new EnviosEnCurso();

  constructor(
    private readonly prisma: PrismaService,
    private readonly canales: CanalesWhatsapp,
    private readonly whatsapp: WhatsappService,
    private readonly cloud: CloudProveedor,
    private readonly plantillas: PlantillasWhatsapp,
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
    return this.enCurso.seguir(aviso.userId, this.enviarPorCloud(canal, aviso));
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

    const plantilla = await this.plantillas.paraPago(userId, sesion);
    if (!plantilla) return noEnviado('plantilla_sin_activar');
    const { totalCentavos } = aviso;
    if (totalCentavos === null || !Number.isSafeInteger(totalCentavos) || totalCentavos <= 0) return noEnviado('sin_importe');
    const mensaje = armarMensaje(plantilla, await this.valoresDe(aviso, totalCentavos, clavesDe(plantilla.texto)));
    if (!mensaje) return noEnviado('sin_datos');
    const estado = await this.plantillas.estado(sesion, plantilla);
    if (estado !== 'aprobada') return noEnviado(`plantilla_${estado}`);
    return this.despachar(canal, sesion, aviso, 'plantilla', { plantilla: mensaje.template }, mensaje.texto);
  }

  /** Los valores de la plantilla. Lo del pedido sale siempre de la base; lo que no se usa no se lee. */
  private async valoresDe(
    { userId, ventaId, nombreCliente, moneda }: AvisoDePago,
    totalCentavos: number,
    claves: string[],
  ): Promise<Map<string, string>> {
    const valores = new Map([
      ['nombre', nombreParaPlantilla(nombreCliente)],
      ['total', formatearMonto(totalCentavos, moneda)],
    ]);
    if (claves.includes('negocio')) valores.set('negocio', await this.plantillas.negocio(userId));
    if (claves.includes('detalle')) {
      const items = await this.prisma.itemVenta.findMany({
        where: { ventaId, venta: { userId } },
        orderBy: { id: 'asc' },
      });
      valores.set('detalle', detalleDeRenglones(items, moneda));
    }
    if (claves.some((clave) => !valores.has(clave))) {
      for (const { clave, tipo, valor } of (await this.plantillas.variables(userId)).values()) {
        // La de "escribir al enviar" no tiene valor: lo guardado es sólo el ejemplo para Meta.
        if (tipo === 'fija' && !valores.has(clave)) valores.set(clave, valor);
      }
    }
    return valores;
  }

  /** La única llamada que manda algo. No lanza. */
  private async despachar(
    canal: EstadoCanal,
    sesion: SesionCloud,
    aviso: AvisoDePago,
    medio: Medio,
    contenido: Parameters<SesionCloud['enviarConId']>[1],
    texto: string,
  ): Promise<Resultado> {
    const resultado = await despachar(this.canales, canal, sesion, aviso.remoteJid, contenido);
    if (resultado.estado === 'aceptado') return { ...resultado, medio, texto };
    return { estado: resultado.estado, motivo: resultado.motivo, medio: resultado.llamado ? medio : null };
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
    await this.enCurso.esperar(userId);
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
}
