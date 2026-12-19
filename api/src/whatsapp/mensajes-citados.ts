/**
 * Respuestas citadas: cuando el cliente responde citando un mensaje, WhatsApp
 * manda sólo el id del citado. Lo que Trato le mandó queda en
 * `MensajeEnviado` (texto, o el epígrafe de una foto) por la huella de ese id,
 * y al recibir la respuesta el asistente lee qué le citó.
 *
 * Sólo se busca dentro del mismo comercio y del mismo chat: un id que llegue
 * de otro lado no trae texto de otra conversación.
 */
import { createHash } from 'node:crypto';
import type { PrismaService } from '../prisma/prisma.service.js';

/** Lo que se guarda de cada mensaje: alcanza para reconocerlo sin duplicar respuestas largas. */
export const MAX_CARACTERES_GUARDADOS = 1000;

/** Lo que ve el asistente del mensaje citado. */
export const MAX_CARACTERES_CITA = 300;

export const PREFIJO_CITA = '[El cliente responde citando este mensaje que le mandaste: «';

/** El id de un mensaje puede llevar el número del cliente: se guarda sólo su huella. */
export function huella(idExterno: string): string {
  return createHash('sha256').update(idExterno).digest('hex');
}

/** Lo que tiene texto para citar: un texto, o una foto con epígrafe. */
export function textoParaCitar(
  contenido: { texto: string } | { imagen: unknown; leyenda?: string } | { documento: unknown; leyenda?: string },
): string | null {
  const texto = 'texto' in contenido ? contenido.texto : contenido.leyenda;
  const limpio = texto?.trim();
  return limpio ? limpio.slice(0, MAX_CARACTERES_GUARDADOS) : null;
}

/**
 * El mensaje del cliente con lo que citó adelante. En una línea: un salto no
 * puede simular otro mensaje ni el cierre del prefijo.
 */
export function conCita(texto: string, citado: string | null): string {
  if (!citado) return texto;
  const enUnaLinea = citado.replace(/\s+/g, ' ').trim();
  const recortado = enUnaLinea.length > MAX_CARACTERES_CITA ? `${enUnaLinea.slice(0, MAX_CARACTERES_CITA)}…` : enUnaLinea;
  return `${PREFIJO_CITA}${recortado}»]\n${texto}`;
}

/**
 * Anota lo que salió hacia un chat. Si el chat todavía no tiene conversación
 * no hay a qué colgarlo, y no se guarda.
 */
export async function recordarMensajeEnviado(
  prisma: PrismaService,
  userId: string,
  chat: string,
  idExterno: string,
  texto: string,
): Promise<void> {
  const conversacion = await prisma.conversation.findUnique({
    where: { userId_remoteJid: { userId, remoteJid: chat } },
    select: { id: true },
  });
  if (!conversacion) return;
  await prisma.mensajeEnviado.createMany({
    data: [{ conversationId: conversacion.id, idExternoHash: huella(idExterno), texto }],
    skipDuplicates: true,
  });
}

/** El texto del mensaje que citó el cliente, si lo mandó Trato en este mismo chat. */
export async function textoCitado(prisma: PrismaService, userId: string, chat: string, idExterno: string): Promise<string | null> {
  const fila = await prisma.mensajeEnviado.findFirst({
    where: { idExternoHash: huella(idExterno), conversation: { userId, remoteJid: chat } },
    select: { texto: true },
  });
  return fila?.texto ?? null;
}
