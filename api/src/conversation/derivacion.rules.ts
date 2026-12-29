/**
 * Qué asistente sigue cada chat cuando la cuenta tiene varios prendidos en el
 * mismo número (agents/asistentes.rules.ts). Lo decide el código antes de
 * invocar el grafo, con las preguntas filtro del dueño (las que tienen una
 * respuesta que pasa la charla a un asistente):
 *
 * 1. si el cliente contestó la pregunta con una de las opciones, esa;
 * 2. si no, la que mejor describe lo que necesita según Jev, si está seguro;
 * 3. si no queda claro, sigue el que venía atendiendo o el de por defecto.
 *
 * Se mira en cada mensaje: un cliente que estaba con Soporte y ahora quiere
 * comprar vuelve a Ventas. Todo puro; lo usa derivador.service.ts.
 */
import { AIMessage, type BaseMessage } from '@langchain/core/messages';
import type { Asistente } from '../agents/asistentes.rules.js';
import { normalizarTexto } from '../comercio/catalogo.rules.js';
import type { PedidoDeEleccion } from '../comercio/decisiones.client.js';
import { yaSeHizo, type PreguntaPedido, type RespuestaDelModelo, type RespuestaFiltro } from '../comercio/preguntas-pedido.rules.js';
import { juntarLineas, lineasDeLaCharla } from './ventas/etapa-de-compra.js';
import type { FotoDePregunta } from './ventas/imagenes-de-la-vuelta.js';

/** Sin noticias del cliente en este tiempo, la próxima charla vuelve a empezar por el de por defecto. */
export const HORAS_DE_ASIGNACION = 24;

/** Cuánta seguridad hace falta para elegir asistente, y para sacarle el chat al que ya lo sigue. */
export const CONFIANZA_PARA_ELEGIR = 0.6;
export const CONFIANZA_PARA_CAMBIAR = 0.75;

/** Lo guardado en `Conversation.filtroElegido`. */
export type FiltroElegido = { preguntaId: string; opcionId: string };

/** Lo que cada grafo sabe de los demás asistentes de la cuenta. */
export type Equipo = {
  actual: Asistente;
  /** Los que pueden atender hoy, `actual` incluido. */
  listos: Asistente[];
  /** La respuesta que eligió a `actual`; null si atiende por defecto. */
  filtro: (FiltroElegido & { pregunta: string; opcion: string }) | null;
  /** Sólo en el mensaje en que se eligió: lo que el dueño definió para esa respuesta. */
  reaccion: { textoFijo: string | null; intencion: string | null; imagenId: string | null } | null;
  /** Las preguntas filtro para hacerle si todavía no queda claro qué necesita. */
  sinResolver: Array<{ pregunta: string; opciones: string[] }>;
};

const QUE_HACE: Record<Asistente, string> = {
  ventas: 'mostrar productos, precios y stock, y tomar pedidos',
  soporte: 'resolver problemas con algo que ya compró o contrató',
  agenda: 'dar, cambiar y cancelar turnos',
};

const QUE_HACE_PARA_JEV: Record<Asistente, string> = {
  ventas: 'browsing, asking about products or prices, buying, paying',
  soporte: 'a problem, complaint, return, exchange or question about something already purchased or contracted',
  agenda: 'booking, moving or cancelling an appointment',
};

export function leerFiltroElegido(guardado: unknown): FiltroElegido | null {
  if (typeof guardado !== 'object' || guardado === null) return null;
  const { preguntaId, opcionId } = guardado as Record<string, unknown>;
  return typeof preguntaId === 'string' && typeof opcionId === 'string' ? { preguntaId, opcionId } : null;
}

/**
 * El asistente que venía siguiendo el chat, o null si ya no corresponde: se
 * apagó, pasó mucho tiempo o se resolvió el problema que atendía Soporte. Con
 * un ticket abierto, Soporte no lo suelta por tiempo.
 */
export function asignacionVigente(
  conversation: { asistente?: string | null; asistenteAt?: Date | null },
  listos: Asistente[],
  tickets: { abiertos: number; ultimoResueltoAt: Date | null },
  ahora: Date,
): Asistente | null {
  const asignado = listos.find((asistente) => asistente === conversation.asistente);
  const { asistenteAt } = conversation;
  if (!asignado || !asistenteAt) return null;
  if (asignado === 'soporte') {
    if (tickets.abiertos > 0) return asignado;
    if (tickets.ultimoResueltoAt && tickets.ultimoResueltoAt > asistenteAt) return null;
  }
  return ahora.getTime() - asistenteAt.getTime() < HORAS_DE_ASIGNACION * 60 * 60_000 ? asignado : null;
}

/** La opción que contestó tal cual, si lo último que le dijo el asistente fue esa pregunta. */
export function respuestaExacta(filtros: RespuestaFiltro[], texto: string, ultimoDelAsistente: string | null): RespuestaFiltro | null {
  if (!ultimoDelAsistente) return null;
  const dicho = normalizarTexto(texto).replace(/[.!¡]+/g, '').trim();
  return (
    filtros.find(
      ({ pregunta, opcion }) => normalizarTexto(opcion.texto).replace(/[.!¡]+/g, '').trim() === dicho && yaSeHizo(pregunta, [ultimoDelAsistente]),
    ) ?? null
  );
}

/**
 * Lo que se le pregunta a Jev. Los textos del dueño van con JSON.stringify:
 * son datos, no instrucciones. null si no hay nada que decidir.
 */
export function pedidoDeDerivacion(
  filtros: RespuestaFiltro[],
  mensajes: BaseMessage[],
  nombreCliente: string | null,
): PedidoDeEleccion | null {
  const estado = juntarLineas(lineasDeLaCharla(mensajes, nombreCliente));
  if (filtros.length === 0 || !estado) return null;
  return {
    estado,
    instrucciones:
      'The state is a WhatsApp conversation (in Spanish) between a customer and a business. Decide which option ' +
      "describes what the customer needs NOW, according to the customer's last message. Earlier messages are only context.",
    opciones: Object.fromEntries(
      filtros.map(({ pregunta, opcion, asistente }, indice) => [
        `f${indice}`,
        `The customer would answer ${JSON.stringify(opcion.texto)} to ${JSON.stringify(pregunta.texto)}: ${QUE_HACE_PARA_JEV[asistente]}.`,
      ]),
    ),
    ninguna: 'It is not clear yet (a greeting, thanks, a short reply that just continues the conversation), or it is about something else.',
  };
}

/**
 * La opción que eligió Jev, si está bastante seguro. La confianza se mide por
 * asistente (dos opciones del mismo no compiten entre sí) y sacarle el chat al
 * que ya lo sigue pide más que elegir el primero.
 */
export function respuestaSegunJev(
  filtros: RespuestaFiltro[],
  probabilidades: Record<string, number>,
  actual: Asistente | null,
): RespuestaFiltro | null {
  const conProbabilidad = filtros.map((filtro, indice) => ({ filtro, p: probabilidades[`f${indice}`] ?? 0 }));
  const mejor = conProbabilidad.reduce<(typeof conProbabilidad)[number] | null>((a, b) => (a && a.p >= b.p ? a : b), null);
  if (!mejor) return null;
  const { asistente } = mejor.filtro;
  const confianza = conProbabilidad.reduce((suma, { filtro, p }) => (filtro.asistente === asistente ? suma + p : suma), 0);
  const hace = actual && actual !== asistente ? CONFIANZA_PARA_CAMBIAR : CONFIANZA_PARA_ELEGIR;
  return confianza >= hace ? mejor.filtro : null;
}

/** Junta la decisión: quién atiende este mensaje y qué tiene que saber. */
export function armarEquipo({
  listos,
  vigente,
  porDefecto,
  elegida,
  filtros,
  guardado,
}: {
  listos: Asistente[];
  /** El que venía siguiendo el chat (asignacionVigente). */
  vigente: Asistente | null;
  porDefecto: Asistente;
  /** La respuesta que se reconoció en este mensaje. */
  elegida: RespuestaFiltro | null;
  filtros: RespuestaFiltro[];
  guardado: FiltroElegido | null;
}): Equipo {
  const actual = elegida?.asistente ?? vigente ?? porDefecto;
  const previa = vigente
    ? (filtros.find(({ pregunta, opcion }) => pregunta.id === guardado?.preguntaId && opcion.id === guardado.opcionId) ?? null)
    : null;
  // Seguir con el mismo no es elegirlo de nuevo: no se repite lo que se le contestó aquella vez. Pero
  // si venía por defecto, ésta es la primera vez que contesta.
  const esNueva = elegida !== null && (elegida.asistente !== vigente || previa === null);
  const respondida = elegida ?? previa;
  const respuesta = esNueva ? elegida.opcion.reaccion?.respuesta : null;
  return {
    actual,
    listos,
    filtro: respondida && {
      preguntaId: respondida.pregunta.id,
      opcionId: respondida.opcion.id,
      pregunta: respondida.pregunta.texto,
      opcion: respondida.opcion.texto,
    },
    reaccion: respuesta
      ? {
          textoFijo: respuesta.tipo === 'fija' ? respuesta.texto : null,
          intencion: respuesta.tipo === 'asistente' ? respuesta.intencion : null,
          imagenId: respuesta.imagenId,
        }
      : null,
    sinResolver: respondida ? [] : preguntasParaElegir(filtros),
  };
}

function preguntasParaElegir(filtros: RespuestaFiltro[]): Equipo['sinResolver'] {
  const preguntas = new Map<string, PreguntaPedido>(filtros.map(({ pregunta }) => [pregunta.id, pregunta]));
  return [...preguntas.values()]
    .filter((pregunta) => !pregunta.dependeDe)
    .map((pregunta) => ({ pregunta: pregunta.texto, opciones: pregunta.opciones.map((opcion) => opcion.texto) }));
}

/** Lo que se suma al prompt de cualquiera de los tres. '' con un solo asistente. */
export function bloqueEquipo(equipo: Equipo | undefined): string {
  if (!equipo) return '';
  const { actual, filtro, reaccion, sinResolver } = equipo;
  const otros = equipo.listos.filter((asistente) => asistente !== actual);
  const partes = [
    `En este mismo WhatsApp el negocio también se ocupa de: ${otros.map((asistente) => QUE_HACE[asistente]).join('; ')}. ` +
      `Eso no lo hacés vos: vos te ocupás de ${QUE_HACE[actual]}. Si el cliente pide algo de lo otro, no le digas que no se ` +
      'puede ni lo intentes resolver: pedile en una línea que te cuente qué necesita, y el sistema sigue la charla con quien ' +
      'corresponde. No le expliques que hay varios asistentes.',
  ];
  if (filtro) {
    partes.push(
      `El cliente ya contestó ${JSON.stringify(filtro.opcion)} a ${JSON.stringify(filtro.pregunta)}: no se lo vuelvas a preguntar.`,
    );
  }
  // El de ventas hace sus preguntas en el momento que eligió el dueño (bloquePreguntas).
  if (actual !== 'ventas' && sinResolver.length > 0) {
    partes.push(
      'Si todavía no queda claro qué necesita y no se lo preguntaste, preguntáselo así: ' +
        sinResolver
          .map(({ pregunta, opciones }) => `${JSON.stringify(pregunta)} (opciones: ${opciones.map((opcion) => JSON.stringify(opcion)).join(' / ')})`)
          .join('; ') +
        '.',
    );
  }
  if (reaccion?.textoFijo) {
    partes.push(
      `Tu próximo mensaje ya empieza con este texto del comercio, que agrega el sistema: ${JSON.stringify(reaccion.textoFijo)}. ` +
        'Escribí sólo lo que sigue, sin repetirlo.',
    );
  } else if (reaccion?.intencion) {
    partes.push(`Lo que busca el comercio con tu próximo mensaje: ${JSON.stringify(reaccion.intencion)}. Sin salirte de tus reglas.`);
  }
  return `\n\n${partes.join('\n')}`;
}

/** El texto fijo del dueño va adelante de la respuesta, tal cual, haga lo que haga el modelo. */
export function conTextoFijo<T extends BaseMessage>(respuesta: T, equipo: Equipo | undefined): T | AIMessage {
  const fijo = equipo?.reaccion?.textoFijo;
  if (!fijo || typeof respuesta.content !== 'string') return respuesta;
  if (((respuesta as { tool_calls?: unknown[] }).tool_calls ?? []).length > 0) return respuesta;
  const juntar = (texto: string) => texto.replace(/\s+/g, ' ').trim();
  if (juntar(respuesta.content).includes(juntar(fijo))) return respuesta;
  return new AIMessage({ id: respuesta.id, content: [fijo, respuesta.content.trim()].filter(Boolean).join('\n\n') });
}

/** La imagen de esa respuesta, para mandarla antes del texto. */
export function fotosDeEquipo(equipo: Equipo | undefined): FotoDePregunta[] {
  const imagenId = equipo?.reaccion?.imagenId;
  return imagenId ? [{ imagenPreguntaId: imagenId, nombre: 'Imagen de la respuesta', leyenda: '' }] : [];
}

/** Las preguntas que ya quedaron contestadas por la derivación, para no exigirlas. */
export function filtrosResueltos(equipo: Equipo | undefined): Set<string> {
  return new Set(equipo?.filtro ? [equipo.filtro.preguntaId] : []);
}

/** Las respuestas del pedido con la del filtro, que el modelo no manda: puede ser obligatoria o tener otras que dependen. */
export function conFiltro(respuestas: RespuestaDelModelo[], equipo: Equipo | undefined): RespuestaDelModelo[] {
  const filtro = equipo?.filtro;
  if (!filtro || respuestas.some((respuesta) => respuesta.preguntaId === filtro.preguntaId)) return respuestas;
  return [...respuestas, { preguntaId: filtro.preguntaId, respuesta: filtro.opcion }];
}
