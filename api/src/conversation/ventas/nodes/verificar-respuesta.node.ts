/**
 * Control de la respuesta final del asistente de ventas, todo código. Las
 * reglas del prompt ya prohíben inventar precios, pero el modelo igual lo hacía
 * cuando le pedían algo que no está en el catálogo. Acá se revisa cada monto
 * "$ …" de la respuesta contra lo que de verdad le llegó en esta charla
 * (resultados del catálogo, pedidos, lo que escribió el cliente):
 *
 * - si hay alguno sin respaldo, se descarta la respuesta y el modelo vuelve a
 *   intentarlo con una nota que le dice qué corregir;
 * - si en el segundo intento insiste, se reemplaza por una pregunta fija y se
 *   avisa a Sentry (sólo códigos e ids, nunca el texto).
 *
 * También revisa que no repita, con su precio, los productos que ya le llegaron
 * en foto con el nombre y el precio al pie (el listado de ver_catalogo): se le
 * pide que corrija y, si insiste, se quitan esas líneas.
 *
 * Y que un texto fijo que el comercio definió para una respuesta
 * (registrar_respuesta) salga tal cual: se pide una corrección y, si insiste,
 * lo pone el código.
 */
import { AIMessage, RemoveMessage, type BaseMessage, type ToolMessage } from '@langchain/core/messages';
import { Logger } from '@nestjs/common';
import { avisarASentry } from '../../../observabilidad/aviso-a-sentry.js';
import { filtrosResueltos } from '../../derivacion.rules.js';
import { preguntasDeInicioPendientes } from '../../graph/preguntas-inicio.js';
import { mensajesVisibles } from '../../graph/ventana-historial.js';
import { MENSAJE_CUAL_TE_INTERESA, MENSAJE_PRECIO_SIN_VERIFICAR } from '../../mensajes.js';
import { imagenesDeLaVuelta } from '../imagenes-de-la-vuelta.js';
import { preguntasSinHacer, yaSeHizo } from '../../../comercio/preguntas-pedido.rules.js';
import {
  correccionDeListaConFotos,
  correccionDeListaEnTextoFijo,
  correccionDeListaRepetida,
  correccionDePreguntaAlElegir,
  correccionDePreguntasDeInicio,
  correccionDePreguntasPendientes,
  correccionDeTextoFijo,
  lineasDeListado,
  correccionDePrecios,
  ofreceCerrar,
  lineasQueRepitenFotos,
  lineasQueRepitenTextoFijo,
  preciosSinRespaldo,
  sinLineasRepetidas,
  suscripcionNombrada,
  type FotoConLeyenda,
} from '../reglas-ventas.js';
import { SIN_REACCIONES, type EstadoVentasUpdate, type EstadoVentasValue } from '../state.js';

function textoDe(mensaje: BaseMessage): string {
  return typeof mensaje.content === 'string' ? mensaje.content : JSON.stringify(mensaje.content);
}

/** Si en esta vuelta (desde el último mensaje del cliente) una búsqueda mandó fotos de productos. */
function busquedaConFotosEnLaVuelta(messages: BaseMessage[]): boolean {
  let desde = messages.length;
  while (desde > 0 && messages[desde - 1].getType() !== 'human') desde--;
  return messages.slice(desde).some((mensaje) => {
    if (mensaje.getType() !== 'tool' || (mensaje as ToolMessage).name !== 'buscar_productos') return false;
    const artifact = (mensaje as ToolMessage).artifact as unknown;
    return Array.isArray(artifact) && artifact.length > 0;
  });
}

/**
 * De dónde puede salir un monto: el prompt (pedidos) y los resultados de
 * herramientas; aparte, lo que dijo el cliente, que sólo vale tal cual.
 */
export function fuentesDeMontos(state: Pick<EstadoVentasValue, 'messages' | 'inicioVisible' | 'contexto'>): {
  fuentes: string[];
  delCliente: string[];
} {
  const visibles = mensajesVisibles(state.messages, state.inicioVisible ?? 0);
  return {
    fuentes: [
      state.contexto.bloqueSistema,
      ...visibles.filter((mensaje) => mensaje.getType() === 'tool').map(textoDe),
    ],
    delCliente: visibles.filter((mensaje) => mensaje.getType() === 'human').map(textoDe),
  };
}

export function crearNodoVerificarRespuesta() {
  const logger = new Logger('VerificarRespuestaNode');

  function verificarFotosRepetidas(state: EstadoVentasValue, id: string, texto: string): EstadoVentasUpdate {
    const fotos: FotoConLeyenda[] = imagenesDeLaVuelta(state.messages).flatMap(({ nombre, leyenda }) =>
      leyenda ? [{ nombre, leyenda }] : [],
    );
    // Si la búsqueda mandó las fotos, ellas son la lista: ningún renglón con precio, de esos productos o de otros.
    const conFotosDeBusqueda = busquedaConFotosEnLaVuelta(state.messages);
    const repetidas = [
      ...new Set([...lineasQueRepitenFotos(texto, fotos), ...(conFotosDeBusqueda ? lineasDeListado(texto) : [])]),
    ];
    if (repetidas.length === 0) return {};

    const { conversation } = state.contexto;
    if (!state.correccion) {
      logger.warn(`Lista repetida de productos en foto en la conversación ${conversation.id}: se le pide al modelo que corrija.`);
      return {
        messages: [new RemoveMessage({ id })],
        correccion: conFotosDeBusqueda ? correccionDeListaConFotos() : correccionDeListaRepetida(),
      };
    }

    logger.warn(`Lista repetida de productos en foto otra vez en la conversación ${conversation.id}: se quitan esas líneas.`);
    // Mismo id: el reducer reemplaza la respuesta en vez de sumar otra.
    return {
      messages: [new AIMessage({ id, content: sinLineasRepetidas(texto, repetidas) ?? MENSAJE_CUAL_TE_INTERESA })],
    };
  }

  /**
   * Las preguntas del pedido (LAU-100) van antes de "¿algo más o te lo
   * anoto?": si ofrece cerrar con preguntas globales sin hacer, se le pide que
   * las haga primero. Una sola vez: si insiste, sale igual y el bloqueo de
   * `crear_pedido` las exige antes de anotar.
   */
  function verificarPreguntasAntesDelCierre(state: EstadoVentasValue, id: string, texto: string): EstadoVentasUpdate {
    const preguntas = state.contexto.preguntas ?? [];
    if (state.correccion || preguntas.length === 0 || !ofreceCerrar(texto)) return {};
    const anteriores = state.messages
      .slice(state.inicioVisible ?? 0, -1)
      .filter((mensaje) => mensaje.getType() === 'ai')
      .map(textoDe);
    const faltan = preguntasSinHacer(preguntas.filter((pregunta) => pregunta.momento !== 'cierre'), [], anteriores, filtrosResueltos(state.equipo));
    if (faltan.length === 0) return {};
    logger.warn(`Cierre antes de las preguntas del pedido en la conversación ${state.contexto.conversation.id}: se le pide que pregunte.`);
    return { messages: [new RemoveMessage({ id })], correccion: correccionDePreguntasPendientes(faltan, preguntas) };
  }

  /**
   * Cuando el cliente elige una suscripción que ya se le mostró ("el de 100 GB
   * me gusta"), la primera pregunta del pedido que falta sale en ese mensaje.
   * Con un producto común la frena la validación de cada paso del pedido; una
   * suscripción no pasa por ellos hasta contratarla, y el modelo se iba con
   * otra pregunta (la de una recomendación). Una sola vez: si insiste, sale
   * igual y contratar_suscripcion la exige antes de mandar el link.
   */
  function verificarPreguntaAlElegir(state: EstadoVentasValue, id: string, texto: string): EstadoVentasUpdate {
    const preguntas = state.contexto.preguntas ?? [];
    const suscripciones = state.contexto.suscripciones ?? [];
    if (state.correccion || state.reacciones?.derivada || preguntas.length === 0 || suscripciones.length === 0) return {};
    const enLaVuelta = state.messages.slice(state.indiceDesde ?? 0);
    const delCliente = enLaVuelta.find((mensaje) => mensaje.getType() === 'human');
    if (!delCliente) return {};
    // Ya la contrató o pasó al equipo: el cliente está con otra cosa.
    if (enLaVuelta.some((mensaje) => mensaje.getType() === 'tool' && ['contratar_suscripcion', 'derivar_consulta'].includes((mensaje as ToolMessage).name ?? ''))) {
      return {};
    }
    const anteriores = mensajesVisibles(state.messages, state.inicioVisible ?? 0).slice(0, -1);
    const mostrados = anteriores.filter((mensaje) => mensaje.getType() !== 'human').map(textoDe);
    const elegida = suscripcionNombrada(textoDe(delCliente), suscripciones, mostrados);
    if (!elegida) return {};
    const dichos = anteriores.filter((mensaje) => mensaje.getType() === 'ai').map(textoDe).filter((dicho) => dicho.trim() !== '');
    const faltan = preguntasSinHacer(
      preguntas.filter((pregunta) => pregunta.momento === 'pedido'),
      [elegida.id],
      dichos,
      filtrosResueltos(state.equipo),
    );
    if (faltan.length === 0 || yaSeHizo(faltan[0], [texto])) return {};
    logger.warn(`Eligió una suscripción sin la pregunta del pedido en la conversación ${state.contexto.conversation.id}: se le pide que pregunte.`);
    return { messages: [new RemoveMessage({ id })], correccion: correccionDePreguntaAlElegir(elegida.nombre, faltan, preguntas) };
  }

  /**
   * Las preguntas para empezar la charla salen en los primeros mensajes: si la
   * respuesta no trae ninguna y falta alguna, se le pide que la sume. Una vez
   * por mensaje, y sólo al principio: en una charla ya avanzada no interrumpe
   * (el bloqueo del pedido las exige antes de anotarlo).
   */
  function verificarPreguntasDeInicio(state: EstadoVentasValue, id: string, texto: string): EstadoVentasUpdate {
    if (state.correccion || state.reacciones?.derivada) return {};
    const faltan = preguntasDeInicioPendientes(state.contexto.preguntas ?? [], state.messages.slice(0, -1), state.equipo);
    if (faltan.length === 0) return {};
    // Pidió hablar con alguien y se avisó: no es momento de preguntarle nada.
    const enLaVuelta = state.messages.slice(state.indiceDesde ?? 0);
    if (enLaVuelta.some((mensaje) => mensaje.getType() === 'tool' && (mensaje as ToolMessage).name === 'derivar_consulta')) return {};
    // Ya pregunta una de la cuenta (la que sigue o la que eligió una respuesta): va de a una por mensaje.
    if ((state.contexto.preguntas ?? []).some((pregunta) => yaSeHizo(pregunta, [texto]))) return {};
    return {
      messages: [new RemoveMessage({ id })],
      correccion: correccionDePreguntasDeInicio(faltan, state.contexto.preguntas ?? []),
    };
  }

  /**
   * Los textos fijos de esta vuelta salen con las palabras del comercio, pase
   * lo que pase con el modelo. Si uno ya muestra los productos (la acción de
   * mostrarlos quedó cubierta por él), la lista no sale otra vez.
   */
  function conTextosFijos(state: EstadoVentasValue, id: string, texto: string, revision: EstadoVentasUpdate): EstadoVentasUpdate {
    const { textos, derivada, listados } = state.reacciones ?? SIN_REACCIONES;
    if (textos.length === 0) return revision;
    const mensajes = (revision.messages ?? []) as BaseMessage[];
    // La respuesta ya se descartó por otro motivo: se revisa la próxima.
    if (mensajes.some((mensaje) => mensaje.getType() === 'remove')) return revision;
    const reemplazo = mensajes.at(-1);
    const final = reemplazo ? textoDe(reemplazo) : texto;
    const juntar = (valor: string) => valor.replace(/\s+/g, ' ').trim();
    const faltan = textos.filter((fijo) => !juntar(final).includes(juntar(fijo)));
    // Al pasarle la charla a una persona, el texto del comercio es todo el mensaje.
    if (derivada) return { messages: [new AIMessage({ id, content: textos.join('\n\n') })] };
    const repetidas = listados.length > 0 ? lineasQueRepitenTextoFijo(final, listados) : [];
    if (faltan.length === 0 && repetidas.length === 0) return revision;
    if (!state.correccion) {
      logger.warn(
        faltan.length > 0
          ? `Falta un texto fijo en la respuesta de la conversación ${state.contexto.conversation.id}: se le pide al modelo que corrija.`
          : `Lista repetida después de un texto fijo en la conversación ${state.contexto.conversation.id}: se le pide al modelo que corrija.`,
      );
      return {
        messages: [new RemoveMessage({ id })],
        correccion: faltan.length > 0 ? correccionDeTextoFijo(faltan) : correccionDeListaEnTextoFijo(),
      };
    }
    const resto = repetidas.length > 0 ? sinLineasRepetidas(final, repetidas) : final;
    return { messages: [new AIMessage({ id, content: [...faltan, ...(resto ? [resto] : [])].join('\n\n') })] };
  }

  return (state: EstadoVentasValue): EstadoVentasUpdate => {
    const ultimo = state.messages.at(-1);
    if (!ultimo || ultimo.getType() !== 'ai' || !ultimo.id) return {};
    return conTextosFijos(state, ultimo.id, textoDe(ultimo), revisar(state));
  };

  function revisar(state: EstadoVentasValue): EstadoVentasUpdate {
    const ultimo = state.messages.at(-1);
    if (!ultimo || ultimo.getType() !== 'ai' || !ultimo.id) return {};

    const { fuentes, delCliente } = fuentesDeMontos(state);
    const sinRespaldo = preciosSinRespaldo(textoDe(ultimo), fuentes, delCliente);
    if (sinRespaldo.length === 0) {
      const fotos = verificarFotosRepetidas(state, ultimo.id, textoDe(ultimo));
      if (Object.keys(fotos).length > 0) return fotos;
      const antesDelCierre = verificarPreguntasAntesDelCierre(state, ultimo.id, textoDe(ultimo));
      if (Object.keys(antesDelCierre).length > 0) return antesDelCierre;
      const alElegir = verificarPreguntaAlElegir(state, ultimo.id, textoDe(ultimo));
      if (Object.keys(alElegir).length > 0) return alElegir;
      return verificarPreguntasDeInicio(state, ultimo.id, textoDe(ultimo));
    }

    const { conversation, agent } = state.contexto;
    if (!state.correccion) {
      logger.warn(`Precio sin respaldo en la conversación ${conversation.id}: se le pide al modelo que corrija.`);
      return { messages: [new RemoveMessage({ id: ultimo.id })], correccion: correccionDePrecios(sinRespaldo) };
    }

    logger.warn(`Precio sin respaldo otra vez en la conversación ${conversation.id}: se responde la pregunta fija.`);
    avisarASentry('El asistente de ventas insistió con un precio que no sale del catálogo', {
      fingerprint: ['precio-sin-respaldo'],
      tags: { conversacion: conversation.id, montos: sinRespaldo.length },
      userId: agent.userId,
    });
    // Mismo id: el reducer reemplaza la respuesta inventada en vez de sumar otra.
    return { messages: [new AIMessage({ id: ultimo.id, content: MENSAJE_PRECIO_SIN_VERIFICAR })] };
  }
}
