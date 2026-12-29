import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { CheckpointerService } from '../conversation/checkpointer.provider.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  DIAS_RETENCION_AVISOS_LEIDOS,
  DIAS_RETENCION_CONSULTAS_ENVIO,
  DIAS_RETENCION_DATOS_CLIENTE,
  DIAS_RETENCION_MENSAJES,
  DIAS_RETENCION_MENSAJES_RECIBIDOS,
  DIAS_RETENCION_SUGERENCIAS,
  fechaLimite,
  fechaLimiteHoras,
  HORAS_ALTA_PENDIENTE,
} from './retention.rules.js';

/** Cada cuánto se pasa la purga. Diario alcanza: los plazos son de meses. */
const CADA_MS = 24 * 60 * 60 * 1000;

/**
 * Purga periódica de los datos que ya pasaron su plazo de retención.
 *
 * Es un `setInterval` y no `@nestjs/schedule` a propósito: una purga diaria no
 * justifica sumar una dependencia. Es idempotente, así que correrla de más no
 * hace daño, y corre también al arrancar porque la API puede estar días sin
 * reiniciarse igual que puede reiniciarse diez veces en una tarde.
 *
 * Ojo con la réplica única: la API ya está pinneada a una sola instancia (ver
 * README), así que no hay dos purgas compitiendo. Si eso cambia,
 * esto necesita un lock.
 */
@Injectable()
export class RetentionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RetentionService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly checkpointer: CheckpointerService,
  ) {}

  onModuleInit(): void {
    void this.purgar();
    this.timer = setInterval(() => void this.purgar(), CADA_MS);
    // Sin unref el proceso no termina solo (tests, Ctrl+C).
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async purgar(): Promise<void> {
    try {
      const mensajes = await this.purgarMensajes();
      const anonimizadas = await this.anonimizarConversaciones();
      const ventas = await this.anonimizarVentas();
      const suscriptores = await this.anonimizarSuscripciones();
      const avisos = await this.purgarAvisos();
      const altas = await this.descartarAltasPendientes();
      const sugerencias = await this.purgarSugerencias();
      const performance = await this.desligarPerformance();
      const preguntas = await this.purgarPreguntas();
      const necesidades = await this.purgarNecesidades();
      const envios = await this.purgarConsultasEnvio();
      const recibidos = await this.purgarMensajesRecibidos();
      const enviados = await this.purgarMensajesEnviados();
      const verificaciones = await this.purgarVerificacionesDeEmail();
      const seguimientos = await this.purgarSeguimientos();
      const tickets = await this.purgarTickets();
      if (
        mensajes > 0 ||
        anonimizadas > 0 ||
        ventas > 0 ||
        suscriptores > 0 ||
        avisos > 0 ||
        altas > 0 ||
        sugerencias > 0 ||
        performance > 0 ||
        preguntas > 0 ||
        necesidades > 0 ||
        envios > 0 ||
        recibidos > 0 ||
        enviados > 0 ||
        verificaciones > 0 ||
        seguimientos > 0 ||
        tickets > 0
      ) {
        this.logger.log(
          `Retención: ${mensajes} mensajes borrados, ${anonimizadas} conversaciones anonimizadas, ` +
            `${ventas} ventas anonimizadas, ${suscriptores} suscripciones terminadas anonimizadas, ${avisos} avisos borrados, ${altas} altas sin terminar descartadas, ` +
            `${sugerencias} sugerencias ya enviadas borradas, ${performance} registros de performance desligados, ` +
            `${preguntas} preguntas de clientes sin texto, ${necesidades} necesidades de clientes purgadas, ${envios} consultas de envío sin resolver borradas, ` +
            `${recibidos} ids de mensajes recibidos borrados, ` +
            `${enviados} mensajes enviados para citas borrados, ` +
            `${verificaciones} verificaciones de email vencidas borradas, ` +
            `${seguimientos} seguimientos cerrados borrados, ${tickets} tickets de soporte borrados.`,
        );
      }
    } catch (error) {
      this.logger.error(`Falló la purga de retención: ${(error as Error).message}`);
    }
  }

  /**
   * Conversaciones sin actividad hace más de `DIAS_RETENCION_MENSAJES`: se
   * borran sus `Message` y su thread en el checkpointer. Las dos cosas juntas,
   * porque el estado del grafo guarda los mismos mensajes: borrar sólo la tabla
   * dejaría el historial vivo en el checkpoint.
   *
   * Sólo toca conversaciones inactivas: borrarle el thread a una charla en
   * curso le haría perder el contexto en medio de la coordinación de un turno.
   */
  private async purgarMensajes(): Promise<number> {
    const limite = fechaLimite(DIAS_RETENCION_MENSAJES);
    const viejas = await this.prisma.conversation.findMany({
      where: { updatedAt: { lt: limite }, messages: { some: {} } },
      select: { id: true },
    });
    if (viejas.length === 0) return 0;

    const ids = viejas.map(({ id }) => id);
    const { count } = await this.prisma.message.deleteMany({
      where: { conversationId: { in: ids } },
    });

    for (const id of ids) {
      try {
        await this.checkpointer.saver.deleteThread(id);
      } catch (error) {
        this.logger.warn(`No se pudo borrar el checkpoint de ${id}: ${(error as Error).message}`);
      }
    }

    return count;
  }

  /**
   * Más allá de `DIAS_RETENCION_DATOS_CLIENTE` se van también los dos campos
   * con datos personales del cliente. La fila de `Conversation` queda: su
   * `remoteJid` es la clave con la que se reconoce a quien vuelve a escribir, y
   * los `Turno` que cuelgan de ella son la agenda del titular.
   */
  private async anonimizarConversaciones(): Promise<number> {
    const limite = fechaLimite(DIAS_RETENCION_DATOS_CLIENTE);
    const { count } = await this.prisma.conversation.updateMany({
      where: {
        updatedAt: { lt: limite },
        OR: [{ resumen: { not: null } }, { nombreCliente: { not: null } }, { analisis: { not: Prisma.DbNull } }],
      },
      data: { resumen: null, nombreCliente: null, analisis: Prisma.DbNull },
    });
    return count;
  }

  /**
   * Las ventas quedan mientras exista la cuenta (montos, productos y fechas son
   * el histórico del comercio), pero pasado `DIAS_RETENCION_DATOS_CLIENTE`
   * desde el pedido pierden el nombre, el teléfono, los datos (dirección,
   * DNI, email…) y las notas (lo que escribió en las preguntas, LAU-100) de
   * quien compró.
   */
  private async anonimizarVentas(ahora: Date = new Date()): Promise<number> {
    const limite = fechaLimite(DIAS_RETENCION_DATOS_CLIENTE, ahora);
    const { count } = await this.prisma.venta.updateMany({
      where: {
        createdAt: { lt: limite },
        OR: [
          { nombreCliente: { not: null } },
          { telefonoCliente: { not: null } },
          { datosCliente: { not: Prisma.DbNull } },
          { notas: { not: Prisma.DbNull } },
          { detalleDerivacion: { not: null } },
          { notaDevolucion: { not: null } },
        ],
      },
      data: {
        nombreCliente: null,
        telefonoCliente: null,
        datosCliente: Prisma.DbNull,
        notas: Prisma.DbNull,
        detalleDerivacion: null,
        notaDevolucion: null,
      },
    });
    return count;
  }

  /**
   * Una suscripción guarda el nombre, el teléfono y el email de quien la
   * contrató mientras se le cobra: el plazo corre desde que se canceló o
   * terminó, o desde que se armó el link si nunca se usó.
   */
  private async anonimizarSuscripciones(ahora: Date = new Date()): Promise<number> {
    const limite = fechaLimite(DIAS_RETENCION_DATOS_CLIENTE, ahora);
    const { count } = await this.prisma.suscripcionCliente.updateMany({
      where: {
        AND: [
          { OR: [{ finalizadaAt: { lt: limite } }, { estado: 'pendiente', createdAt: { lt: limite } }] },
          { OR: [{ nombreCliente: { not: null } }, { telefonoCliente: { not: null } }, { emailCliente: { not: null } }] },
        ],
      },
      data: { nombreCliente: null, telefonoCliente: null, emailCliente: null },
    });
    return count;
  }

  /**
   * Los avisos del panel llevan nombres de clientes y el texto de sus
   * consultas: los leídos se borran a los `DIAS_RETENCION_AVISOS_LEIDOS`, los
   * que nadie leyó al mismo plazo que el resto de los datos del cliente.
   */
  private async purgarAvisos(ahora: Date = new Date()): Promise<number> {
    const { count } = await this.prisma.notificacion.deleteMany({
      where: {
        OR: [
          { leidaAt: { not: null }, createdAt: { lt: fechaLimite(DIAS_RETENCION_AVISOS_LEIDOS, ahora) } },
          { createdAt: { lt: fechaLimite(DIAS_RETENCION_DATOS_CLIENTE, ahora) } },
        ],
      },
    });
    return count;
  }

  /** Los ids de mensajes ya atendidos sólo frenan reentregas recientes (`DIAS_RETENCION_MENSAJES_RECIBIDOS`). */
  private async purgarMensajesRecibidos(ahora: Date = new Date()): Promise<number> {
    const { count } = await this.prisma.mensajeRecibido.deleteMany({
      where: { createdAt: { lt: fechaLimite(DIAS_RETENCION_MENSAJES_RECIBIDOS, ahora) } },
    });
    return count;
  }

  /**
   * Lo que se guardó de cada mensaje enviado para leer las respuestas citadas:
   * es texto de la charla, con el plazo de los mensajes (`DIAS_RETENCION_MENSAJES`)
   * desde que se mandó, sin esperar a que la conversación quede inactiva.
   */
  private async purgarMensajesEnviados(ahora: Date = new Date()): Promise<number> {
    const { count } = await this.prisma.mensajeEnviado.deleteMany({
      where: { createdAt: { lt: fechaLimite(DIAS_RETENCION_MENSAJES, ahora) } },
    });
    return count;
  }

  /**
   * El registro de performance (LAU-30) queda como conteo mientras exista la
   * cuenta, pero a los `DIAS_RETENCION_DATOS_CLIENTE` se desliga del chat: la
   * etapa, desde el último mensaje del cliente; el interés por un producto,
   * desde que se anotó. Sin la conversación ya no hay forma de volver a quién.
   */
  private async desligarPerformance(ahora: Date = new Date()): Promise<number> {
    const limite = fechaLimite(DIAS_RETENCION_DATOS_CLIENTE, ahora);
    const etapas = await this.prisma.etapaChat.updateMany({
      where: { ultimaActividadAt: { lt: limite }, conversationId: { not: null } },
      data: { conversationId: null },
    });
    const intereses = await this.prisma.interesProducto.updateMany({
      where: { createdAt: { lt: limite }, conversationId: { not: null } },
      data: { conversationId: null },
    });
    const soporte = await this.prisma.chatSoporte.updateMany({
      where: { ultimaActividadAt: { lt: limite }, conversationId: { not: null } },
      data: { conversationId: null },
    });
    return etapas.count + intereses.count + soporte.count;
  }

  /**
   * El texto de las preguntas de los clientes (ya saneado) dura lo mismo que
   * los mensajes de donde salió: a los `DIAS_RETENCION_MENSAJES`, o antes si
   * el chat ya se desligó. Quedan el tema, el producto, la etapa y si se
   * resolvió, que son conteos.
   */
  private async purgarPreguntas(ahora: Date = new Date()): Promise<number> {
    const { count } = await this.prisma.preguntaChat.updateMany({
      where: {
        texto: { not: null },
        OR: [{ createdAt: { lt: fechaLimite(DIAS_RETENCION_MENSAJES, ahora) } }, { etapaChat: { conversationId: null } }],
      },
      data: { texto: null },
    });
    const aSoporte = await this.prisma.preguntaSoporte.updateMany({
      where: {
        texto: { not: null },
        OR: [{ createdAt: { lt: fechaLimite(DIAS_RETENCION_MENSAJES, ahora) } }, { chatSoporte: { conversationId: null } }],
      },
      data: { texto: null },
    });
    return count + aSoporte.count;
  }

  /**
   * Recomendaciones aprendidas: el texto de la necesidad de cada chat (ya
   * saneado) dura lo mismo que las preguntas, `DIAS_RETENCION_MENSAJES` o
   * hasta que el chat se desliga. Un grupo sin chats nuevos en ese plazo que
   * el dueño no respondió se borra; uno aceptado, editado o descartado pierde los
   * ejemplos y conserva la necesidad general, para no volver a proponerlo.
   */
  private async purgarNecesidades(ahora: Date = new Date()): Promise<number> {
    const limite = fechaLimite(DIAS_RETENCION_MENSAJES, ahora);
    const textos = await this.prisma.necesidadChat.updateMany({
      where: {
        OR: [{ texto: { not: null } }, { ejemplo: { not: null } }],
        AND: [{ OR: [{ createdAt: { lt: limite } }, { etapaChat: { conversationId: null } }] }],
      },
      data: { texto: null, ejemplo: null },
    });
    const abiertos = await this.prisma.grupoNecesidad.deleteMany({
      where: { estado: { in: ['en_camino', 'sugerida'] }, ultimoChatAt: { lt: limite } },
    });
    const cerrados = await this.prisma.grupoNecesidad.updateMany({
      where: { estado: { in: ['aceptada', 'editada', 'descartada'] }, ultimoChatAt: { lt: limite }, NOT: { ejemplos: { equals: [] } } },
      data: { ejemplos: [] },
    });
    return textos.count + abiertos.count + cerrados.count;
  }

  /**
   * Verificaciones de email de recuperación que vencieron sin confirmarse
   * (LAU-109): la dirección nunca se probó, así que no hay por qué guardarla.
   */
  private async purgarVerificacionesDeEmail(ahora: Date = new Date()): Promise<number> {
    const { count } = await this.prisma.verificacionEmail.deleteMany({ where: { expiraAt: { lt: ahora } } });
    return count;
  }

  /**
   * Seguimientos de compras postergadas ya cerrados (mandados, cancelados o
   * que no salieron) de hace más de `DIAS_RETENCION_MENSAJES`. Lo que se le
   * mandó al cliente queda en `Message`, con su propia retención.
   */
  private async purgarSeguimientos(ahora: Date = new Date()): Promise<number> {
    const { count } = await this.prisma.seguimientoVenta.deleteMany({
      where: { estado: { not: 'programado' }, createdAt: { lt: fechaLimite(DIAS_RETENCION_MENSAJES, ahora) } },
    });
    return count;
  }

  /** Los tickets de soporte son datos del cliente (qué le pasó, su nombre): se borran enteros con el mismo plazo. */
  private async purgarTickets(ahora: Date = new Date()): Promise<number> {
    const { count } = await this.prisma.ticket.deleteMany({
      where: { createdAt: { lt: fechaLimite(DIAS_RETENCION_DATOS_CLIENTE, ahora) } },
    });
    return count;
  }

  /** Consultas de envío sin resolver de hace más de `DIAS_RETENCION_CONSULTAS_ENVIO`. */
  private async purgarConsultasEnvio(ahora: Date = new Date()): Promise<number> {
    const { count } = await this.prisma.consultaEnvioSinResolver.deleteMany({
      where: { createdAt: { lt: fechaLimite(DIAS_RETENCION_CONSULTAS_ENVIO, ahora) } },
    });
    return count;
  }

  /** Sugerencias de mejora que ya están en Linear hace más de `DIAS_RETENCION_SUGERENCIAS`. */
  private async purgarSugerencias(ahora: Date = new Date()): Promise<number> {
    const { count } = await this.prisma.sugerenciaMejora.deleteMany({
      where: { enviadaAt: { lt: fechaLimite(DIAS_RETENCION_SUGERENCIAS, ahora) } },
    });
    return count;
  }

  /**
   * Usuarios sin ninguna identidad: altas por WhatsApp (QR) que nunca
   * terminaron, de cuando existían. Ya no se crean; esto borra las que quedaron.
   */
  private async descartarAltasPendientes(): Promise<number> {
    const { count } = await this.prisma.user.deleteMany({
      where: { googleId: null, phoneNumber: null, createdAt: { lt: fechaLimiteHoras(HORAS_ALTA_PENDIENTE) } },
    });
    return count;
  }
}
