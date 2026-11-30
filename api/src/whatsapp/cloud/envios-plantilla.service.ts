import { BadRequestException, ConflictException, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Message } from '../../generated/prisma/client.js';
import { avisoPlantillaSinEntregar } from '../../notificaciones/avisos.js';
import { NotificacionesService } from '../../notificaciones/notificaciones.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CanalesWhatsapp } from '../proveedor/canales.service.js';
import { CloudProveedor } from './cloud.proveedor.js';
import { despachar, EnviosEnCurso, huella } from './despacho.js';
import { motivoDeCodigo, nombreParaPlantilla, type MotivoAviso } from './plantilla-pago.js';
import { armarMensaje, clavesDe, limpiarValor, LARGO_MAX_VALOR, type VariablesPropias } from './plantillas.rules.js';
import { PlantillasWhatsapp } from './plantillas.service.js';
import type { EstadoDeEnvio } from './webhook.js';

/** El chat al que se manda. Quien llama ya verificó que es del dueño. */
export type ChatDestino = { id: string; remoteJid: string; nombreCliente: string | null };

export type PedidoDeEnvio = {
  plantillaId: string;
  /** Lo que escribió el dueño, por clave de variable propia. */
  valores: Record<string, unknown>;
  /** Llave de idempotencia que genera la web. */
  clave: string;
};

const INCIERTO = 'WhatsApp no confirmó el envío. No lo repetimos para no mandarlo dos veces: revisá el chat en tu WhatsApp.';

/** La clave del mensaje en el historial, para sacarlo si al final no llegó. */
function claveDelMensaje(clave: string): string {
  return `plantilla:${clave}`;
}

function textoDe(motivo: MotivoAviso): string {
  if (motivo === 'pago_en_meta') {
    return 'Meta no la mandó por un problema con el medio de pago de tu cuenta de WhatsApp Business. Revisalo en el Administrador de WhatsApp.';
  }
  if (motivo === 'volver_a_vincular') return 'Meta dejó de aceptar la conexión. Volvé a conectar tu WhatsApp desde Vinculación.';
  if (motivo.startsWith('plantilla_')) return 'Meta ya no deja usar esta plantilla. Revisala en Plantillas.';
  return 'No se pudo mandar la plantilla. Probá de nuevo.';
}

/** Con qué se completa cada variable. Lo que el dueño escribe sólo vale para sus variables. */
function valoresPara(
  texto: string,
  base: ReadonlyMap<string, string>,
  variables: VariablesPropias,
  escritos: Record<string, unknown>,
): Map<string, string> {
  const valores = new Map(base);
  for (const clave of clavesDe(texto)) {
    if (base.has(clave)) continue;
    const variable = variables.get(clave);
    if (!variable) throw new ConflictException(`A la plantilla le falta la variable {${clave}}. Revisala en Plantillas.`);
    const escrito = Object.hasOwn(escritos, clave) ? escritos[clave] : undefined;
    if (escrito !== undefined && (typeof escrito !== 'string' || escrito.length > LARGO_MAX_VALOR)) {
      throw new BadRequestException(`«${variable.etiqueta}» puede tener hasta ${LARGO_MAX_VALOR} caracteres.`);
    }
    // El valor guardado de una que se escribe al enviar es sólo el ejemplo para Meta: nunca se manda.
    const valor = limpiarValor(escrito ?? (variable.tipo === 'fija' ? variable.valor : ''));
    if (!valor) throw new BadRequestException(`Completá «${variable.etiqueta}».`);
    valores.set(clave, valor);
  }
  return valores;
}

/**
 * Las plantillas que manda el dueño desde un chat por la API oficial. Como en
 * `AvisosDePago`, la fila se crea antes de llamar a Meta: con la misma llave no
 * sale dos veces, y ante la duda queda "incierto" y no se repite.
 */
@Injectable()
export class EnviosPlantilla implements OnModuleInit {
  private readonly logger = new Logger(EnviosPlantilla.name);
  private readonly enCurso = new EnviosEnCurso();

  constructor(
    private readonly prisma: PrismaService,
    private readonly canales: CanalesWhatsapp,
    private readonly cloud: CloudProveedor,
    private readonly plantillas: PlantillasWhatsapp,
    private readonly notificaciones: NotificacionesService,
  ) {}

  onModuleInit(): void {
    this.cloud.escucharEstados((userId, estado) => {
      this.registrarEstado(userId, estado).catch((error: unknown) =>
        this.logger.error(`No se pudo registrar el estado de una plantilla de ${userId}: ${(error as Error).name}`),
      );
    });
  }

  /**
   * Si el chat admite mensajes libres: "abierta" o "cerrada" (pasaron 24 h y
   * hace falta una plantilla). null si no aplica (Baileys, sin conexión) o no
   * se pudo saber: ante la duda no se frena al dueño.
   */
  async ventana(userId: string, remoteJid: string): Promise<'abierta' | 'cerrada' | null> {
    try {
      const { proveedor } = await this.canales.estado(userId);
      const sesion = proveedor === 'cloud' ? this.cloud.sesionVinculada(userId) : null;
      if (!sesion) return null;
      return (await sesion.ventanaAbierta(remoteJid)) ? 'abierta' : 'cerrada';
    } catch (error) {
      this.logger.warn(`No se pudo leer la ventana de un chat de ${userId}: ${(error as Error).name}`);
      return null;
    }
  }

  /** El mensaje ya mandado con esta llave, si lo hay. Lanza si quedó en la duda o no llegó. */
  async previo(chat: Pick<ChatDestino, 'id'>, clave: string): Promise<Message | null> {
    const envio = await this.prisma.envioPlantilla.findUnique({
      where: { conversationId_clave: { conversationId: chat.id, clave } },
      select: { estado: true },
    });
    if (!envio) return null;
    if (envio.estado === 'aceptado' || envio.estado === 'entregado') {
      const mensaje = await this.prisma.message.findUnique({
        where: { conversationId_clave: { conversationId: chat.id, clave: claveDelMensaje(clave) } },
      });
      if (mensaje) return mensaje;
      throw new ConflictException('Esta plantilla ya se mandó.');
    }
    throw new ConflictException(envio.estado === 'fallido' ? 'WhatsApp no pudo entregar la plantilla.' : INCIERTO);
  }

  /**
   * Manda una plantilla aprobada. `antesDeMandar` corre con todo validado y
   * justo antes del envío: ahí el chat pasa al dueño.
   */
  enviar(userId: string, chat: ChatDestino, pedido: PedidoDeEnvio, antesDeMandar: () => Promise<void>): Promise<Message> {
    return this.enCurso.seguir(userId, this.enviarUnaVez(userId, chat, pedido, antesDeMandar));
  }

  private async enviarUnaVez(
    userId: string,
    chat: ChatDestino,
    { plantillaId, valores: escritos, clave }: PedidoDeEnvio,
    antesDeMandar: () => Promise<void>,
  ): Promise<Message> {
    const canal = await this.canales.estado(userId);
    const sesion = canal.proveedor === 'cloud' ? this.cloud.sesionVinculada(userId) : null;
    if (!sesion) throw new ConflictException('Conectá tu WhatsApp Business con la API oficial primero.');

    const plantilla = await this.plantillas.paraEnviar(userId, plantillaId, sesion);
    if (!plantilla || plantilla.envio !== 'manual') {
      throw new ConflictException('Esa plantilla no se puede mandar desde un chat.');
    }
    const [negocio, variables] = await Promise.all([this.plantillas.negocio(userId), this.plantillas.variables(userId)]);
    const base = new Map([
      ['nombre', nombreParaPlantilla(chat.nombreCliente)],
      ['negocio', negocio],
    ]);
    const mensaje = armarMensaje(plantilla, valoresPara(plantilla.texto, base, variables, escritos));
    if (!mensaje) throw new ConflictException('A la plantilla le falta un dato. Revisala en Plantillas.');
    const estado = await this.plantillas.estado(sesion, plantilla);
    if (estado === 'sin_verificar') {
      throw new ConflictException('No pudimos confirmar con Meta que la plantilla esté aprobada. Probá de nuevo en unos minutos.');
    }
    if (estado !== 'aprobada') throw new ConflictException(textoDe(`plantilla_${estado}`));

    const { count } = await this.prisma.envioPlantilla.createMany({
      data: [{ conversationId: chat.id, clave, userId }],
      skipDuplicates: true,
    });
    if (count === 0) {
      const mismo = await this.previo(chat, clave);
      if (mismo) return mismo;
      throw new ConflictException('Esa plantilla ya se está mandando.');
    }
    const donde = { conversationId_clave: { conversationId: chat.id, clave } };
    try {
      await antesDeMandar();
    } catch (error) {
      await this.prisma.envioPlantilla.delete({ where: donde }).catch(() => undefined);
      throw error;
    }

    const resultado = await despachar(this.canales, canal, sesion, chat.remoteJid, { plantilla: mensaje.template });
    if (resultado.estado !== 'aceptado') {
      this.logger.warn(`Una plantilla de ${userId} quedó ${resultado.estado} (${resultado.motivo}).`);
      if (resultado.estado === 'no_enviado') {
        // Seguro no salió: se libera la llave para poder reintentar.
        await this.prisma.envioPlantilla.delete({ where: donde });
        throw new ConflictException(textoDe(resultado.motivo));
      }
      await this.prisma.envioPlantilla.update({ where: donde, data: { estado: 'incierto', motivo: resultado.motivo } });
      throw new ConflictException(INCIERTO);
    }
    await this.prisma.envioPlantilla.update({
      where: donde,
      data: { estado: 'aceptado', idExternoHash: huella(resultado.idExterno) },
    });
    return this.prisma.message.create({
      data: {
        conversationId: chat.id,
        role: 'assistant',
        content: { content: mensaje.texto, humano: true },
        clave: claveDelMensaje(clave),
      },
    });
  }

  /**
   * Lo que pasó con un mensaje de la cuenta. Sólo cambia uno "aceptado": los
   * repetidos, fuera de orden o de otros mensajes no hacen nada.
   */
  async registrarEstado(userId: string, evento: EstadoDeEnvio): Promise<void> {
    await this.enCurso.esperar(userId);
    const idExternoHash = huella(evento.id);
    const motivo = evento.estado === 'fallido' ? motivoDeCodigo(evento.codigo) : null;
    const { count } = await this.prisma.envioPlantilla.updateMany({
      where: { userId, idExternoHash, estado: 'aceptado' },
      data: { estado: evento.estado, motivo },
    });
    if (count === 0 || !motivo) return;
    const envio = await this.prisma.envioPlantilla.findUnique({
      where: { idExternoHash },
      select: { conversationId: true, clave: true },
    });
    if (!envio) return;
    this.logger.warn(`Una plantilla de ${userId} no se entregó (${motivo}).`);
    // No llegó: que no figure como dicho en el chat ni lo lea así el asistente.
    await this.prisma.message.deleteMany({
      where: { conversationId: envio.conversationId, clave: claveDelMensaje(envio.clave) },
    });
    // El borrado no mueve `ultimoMensajeAt`: se toca el chat para que el panel se entere.
    await this.prisma.conversation.updateMany({
      where: { id: envio.conversationId, userId },
      data: { updatedAt: new Date() },
    });
    await this.notificaciones.avisar(userId, avisoPlantillaSinEntregar(envio.clave, motivo === 'pago_en_meta'));
  }
}
