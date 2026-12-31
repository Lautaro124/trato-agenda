/**
 * Validación de las tool calls del asistente de ventas: código puro, sin base
 * ni red. Revisa que la herramienta exista para este agente y que los
 * argumentos cumplan su schema. Lo que rechaza vuelve al modelo como
 * ToolMessage; lo que pasa, lo ejecuta el nodo `catalogo`.
 */
import { ToolMessage, type BaseMessage } from '@langchain/core/messages';
import { esAccionDeVentas } from '../../../agents/agent-catalog.js';
import { herramientaDelRubro } from '../../../agents/rubro.rules.js';
import { normalizarTexto } from '../../../comercio/catalogo.rules.js';
import { leerConfigDatosCliente, problemaDeNombre, validarDatosPedido } from '../../../comercio/datos-cliente.rules.js';
import { MAX_IMAGENES_POR_MENSAJE } from '../../../comercio/imagenes.rules.js';
import { describirPregunta, preguntasSinHacer, tieneReaccion, yaSeHizo, type RespuestaDelModelo } from '../../../comercio/preguntas-pedido.rules.js';
import { problemaDeBaja } from '../../baja-de-suscripcion.js';
import {
  ESQUEMA_ACEPTAR_RETENCION,
  ESQUEMA_OFRECER_RETENCION,
  HERRAMIENTA_ACEPTAR_RETENCION,
  HERRAMIENTA_OFRECER_RETENCION,
} from '../../retencion-de-suscripcion.js';
import { leerEmail } from '../../../comercio/suscripciones-clientes.rules.js';
import { agruparItems, problemaDeForma, type ItemPedido } from '../../../comercio/ventas.rules.js';
import { LARGO_MAX_CONSULTA } from '../../../notificaciones/avisos.js';
import type { EsquemaHerramienta } from '../../conversation-tools.js';
import { filtrosResueltos } from '../../derivacion.rules.js';
import { llamadasDe, type OperacionPendiente } from '../../graph/state.js';
import { mensajesVisibles } from '../../graph/ventana-historial.js';
import { mensajeDeSeguimiento, programar } from '../../../seguimientos/seguimiento.rules.js';
import { MAX_BUSQUEDAS_POR_MENSAJE, productosMostrados } from '../reglas-ventas.js';
import { claveDeFoto, fotosMandadas, HERRAMIENTA_IMAGEN, imagenesDeLaVuelta } from '../imagenes-de-la-vuelta.js';
import {
  accionesDeVentas,
  ESQUEMA_BAJA,
  ESQUEMA_CONTRATAR,
  HERRAMIENTA_BAJA,
  HERRAMIENTA_CONTRATAR,
  ESQUEMA_CANCELAR_SEGUIMIENTO,
  ESQUEMA_COBERTURA,
  ESQUEMA_ENVIO,
  ESQUEMA_RECOMENDACION,
  ESQUEMA_RESPUESTA,
  ESQUEMA_SEGUIMIENTO,
  HERRAMIENTA_CANCELAR_SEGUIMIENTO,
  HERRAMIENTA_SEGUIMIENTO,
  HERRAMIENTA_RECOMENDACION,
  HERRAMIENTA_RESPUESTA,
  ESQUEMA_IMAGENES_PREGUNTA,
  ESQUEMAS_PROPIETARIO_VENTAS,
  ESQUEMAS_VENTAS,
  HERRAMIENTA_COBERTURA,
  HERRAMIENTA_ENVIO,
  HERRAMIENTA_IMAGENES_PREGUNTA,
} from '../ventas-tools.js';
import type { EstadoVentasUpdate, EstadoVentasValue } from '../state.js';

/** Largo máximo de una consulta al catálogo: lo que pase de eso no es una búsqueda. */
export const MAX_LARGO_CONSULTA = 200;

/** Largo máximo de un id de producto: un cuid tiene 25. */
const MAX_LARGO_ID = 64;

type Veredicto = { ok: true; operacion: OperacionPendiente } | { ok: false; motivo: string };

/** Lo que la validación necesita saber de la charla, además de la llamada. */
export type HistorialValidacion = {
  /** buscar_productos ya aprobadas en este mensaje del cliente. */
  busquedasEnElMensaje: number;
  /** Ids de producto que aparecieron en búsquedas dentro de la ventana que ve el modelo. */
  productosVistos: Set<string>;
  /**
   * Productos cuya foto ya sale en esta vuelta: las que mandó el nodo
   * `catalogo` desde el último mensaje del cliente más las aprobadas en esta
   * misma respuesta. Con eso vale `MAX_IMAGENES_POR_MENSAJE` aunque el modelo
   * las pida de a una, en varias idas y vueltas.
   */
  fotosEnElMensaje: Set<string>;
  /**
   * Cuántas de esas pidió el modelo con enviar_imagen_producto: el tope es
   * para esas. Las del listado de ver_catalogo salen solas y no lo gastan.
   */
  fotosPedidas: number;
  /** Fotos (claveDeFoto) que ya le llegaron al cliente en la parte de la charla que ve el modelo. */
  fotosYaMandadas: Set<string>;
  /** Lo que dijo el asistente en la parte de la charla que ve el modelo: para saber si ya hizo las preguntas del pedido. */
  mensajesDelAsistente?: string[];
  /** Lo que escribió el cliente en esa misma parte: un email que no está acá lo inventó el modelo. */
  mensajesDelCliente?: string[];
};

/**
 * Las preguntas del pedido (LAU-100) que el asistente todavía no le hizo al
 * cliente con estos productos. Mientras falten, no se avanza con el pedido: es
 * lo que hace que las pregunte apenas elige el producto y no recién al cerrar.
 * Las que van antes de cerrar sólo frenan la creación del pedido; las del
 * principio o de cuando ve un producto ya tendrían que estar hechas.
 */
function bloqueoPorPreguntas(
  state: EstadoVentasValue,
  items: ItemPedido[],
  historial: HistorialValidacion,
  { respuestas = [], alCrear = false }: { respuestas?: RespuestaDelModelo[]; alCrear?: boolean } = {},
): string | null {
  const todas = state.contexto.preguntas ?? [];
  if (todas.length === 0 || items.length === 0) return null;
  const sinHacer = preguntasSinHacer(
    alCrear ? todas : todas.filter((pregunta) => pregunta.momento !== 'cierre'),
    items.map((item) => item.productoId),
    historial.mensajesDelAsistente ?? [],
    // La pregunta filtro ya la resolvió la derivación, aunque nunca se la hayan hecho.
    new Set([...respuestas.map((respuesta) => respuesta.preguntaId), ...filtrosResueltos(state.equipo)]),
  );
  if (sinHacer.length === 0) return null;
  return (
    'Antes de seguir con el pedido todavía no le hiciste estas preguntas al cliente. Preguntáselas ahora (con las ' +
    'palabras de la pregunta, una respuesta por vez si son varias) y esperá lo que conteste; no sigas con envío, ' +
    `formas de pago ni creación del pedido hasta entonces:\n${sinHacer.map((pregunta) => `- ${describirPregunta(pregunta, todas)}`).join('\n')}`
  );
}

/**
 * Si en un mensaje anterior de la charla ya se registró esa misma respuesta y
 * se hizo lo que definió el comercio. Volver a registrarla repetía el texto
 * fijo y la acción (por ejemplo, la lista de productos) cuando el cliente sólo
 * decía que no había entendido. Con otra respuesta, el cliente la cambió: vale.
 */
export function respuestaYaRegistrada(
  state: Pick<EstadoVentasValue, 'messages' | 'inicioVisible' | 'indiceDesde'>,
  preguntaId: string,
  respuesta: string,
): boolean {
  const anteriores = state.messages.slice(state.inicioVisible ?? 0, state.indiceDesde ?? state.messages.length);
  // Las rechazadas (o que fallaron) vuelven con status "error": ésas no se hicieron.
  const hechas = new Set(
    anteriores.flatMap((mensaje) => {
      if (mensaje.getType() !== 'tool') return [];
      const resultado = mensaje as ToolMessage;
      return resultado.name === HERRAMIENTA_RESPUESTA && resultado.status !== 'error' ? [resultado.tool_call_id] : [];
    }),
  );
  const buscada = normalizarTexto(respuesta);
  return anteriores.some((mensaje) => {
    if (mensaje.getType() !== 'ai') return false;
    const llamadas = (mensaje as { tool_calls?: Array<{ id?: string; name: string; args?: Record<string, unknown> }> }).tool_calls ?? [];
    return llamadas.some(
      (llamada) =>
        llamada.name === HERRAMIENTA_RESPUESTA &&
        llamada.id !== undefined &&
        hechas.has(llamada.id) &&
        String(llamada.args?.preguntaId ?? '').trim() === preguntaId &&
        normalizarTexto(String(llamada.args?.respuesta ?? '')) === buscada,
    );
  });
}

/**
 * El id tiene que haber salido de una búsqueda de esta charla: uno recordado
 * de antes de la ventana o inventado es un producto que nadie le mostró.
 */
/** Las respuestas que mandó el modelo con la forma esperada; las malformadas se descartan (el servicio exige las obligatorias). */
function respuestasDe(crudas: unknown): RespuestaDelModelo[] {
  if (!Array.isArray(crudas)) return [];
  return crudas.flatMap((cruda: unknown) => {
    const { preguntaId, productoId, respuesta } = (cruda ?? {}) as Record<string, unknown>;
    if (typeof preguntaId !== 'string' || preguntaId.length > MAX_LARGO_ID || typeof respuesta !== 'string') return [];
    return [
      {
        preguntaId,
        ...(typeof productoId === 'string' && productoId.trim() ? { productoId: productoId.trim() } : {}),
        respuesta,
      },
    ];
  });
}

/** Los emails enteros que hay en un texto, normalizados. */
function emailsDe(texto: string): string[] {
  return texto.split(/[\s<>"'(),;:]+/).flatMap((palabra) => leerEmail(palabra.replace(/[.!?]+$/, '')) ?? []);
}

function productosNoVistos(items: ItemPedido[], historial: HistorialValidacion): string | null {
  return items.some((item) => !historial.productosVistos.has(item.productoId))
    ? 'Hay productos que no salieron de ninguna búsqueda de esta charla. Buscá cada producto con ' +
        'buscar_productos y usá el id [producto …] que te devuelva.'
    : null;
}

/** Cuenta las búsquedas de esta vuelta y junta los productos que se le mostraron al modelo. */
export function historialValidacion(state: EstadoVentasValue): HistorialValidacion {
  const textoDe = (mensaje: BaseMessage) =>
    typeof mensaje.content === 'string' ? mensaje.content : JSON.stringify(mensaje.content);
  const resultados = mensajesVisibles(state.messages, state.inicioVisible ?? 0).filter(
    (mensaje) => mensaje.getType() === 'tool',
  );
  return {
    busquedasEnElMensaje: state.messages
      .slice(state.indiceDesde ?? 0)
      .filter((mensaje) => mensaje.getType() === 'tool' && (mensaje as ToolMessage).name === 'buscar_productos').length,
    // Por el contenido y no por el nombre: los ToolMessage sembrados desde la tabla Message no lo traen.
    productosVistos: productosMostrados(resultados.map(textoDe)),
    fotosEnElMensaje: new Set(imagenesDeLaVuelta(state.messages.slice(state.indiceDesde ?? 0)).map(claveDeFoto)),
    fotosPedidas: fotosMandadas(
      state.messages
        .slice(state.indiceDesde ?? 0)
        .filter(
          (mensaje) =>
            mensaje.getType() === 'tool' &&
            [HERRAMIENTA_IMAGEN, HERRAMIENTA_IMAGENES_PREGUNTA].includes((mensaje as ToolMessage).name ?? ''),
        ),
    ).size,
    // El asistente las manda solo cuando muestra productos: se corta repetir una.
    fotosYaMandadas: fotosMandadas(mensajesVisibles(state.messages, state.inicioVisible ?? 0)),
    // Sin `mensajesVisibles`: descarta el mensaje con las llamadas pendientes, que puede traer la pregunta.
    mensajesDelAsistente: state.messages
      .slice(state.inicioVisible ?? 0)
      .filter((mensaje) => mensaje.getType() === 'ai')
      .map(textoDe)
      .filter((texto) => texto.trim() !== ''),
    mensajesDelCliente: state.messages
      .slice(state.inicioVisible ?? 0)
      .filter((mensaje) => mensaje.getType() === 'human')
      .map(textoDe),
  };
}

function esquemaPara(state: EstadoVentasValue, nombre: string): EsquemaHerramienta | undefined {
  const { agent } = state.contexto;
  if (!herramientaDelRubro(agent, nombre)) return undefined;
  if (esAccionDeVentas(nombre) && accionesDeVentas(agent.allowedActions).includes(nombre)) {
    return ESQUEMAS_VENTAS[nombre];
  }
  if (nombre === HERRAMIENTA_ENVIO) return state.contexto.enviosActivo ? ESQUEMA_ENVIO : undefined;
  if (nombre === HERRAMIENTA_COBERTURA) return state.contexto.coberturaActiva ? ESQUEMA_COBERTURA : undefined;
  if (nombre === HERRAMIENTA_RECOMENDACION) return state.contexto.recomendacionesActivas ? ESQUEMA_RECOMENDACION : undefined;
  if (nombre === HERRAMIENTA_RESPUESTA) return state.contexto.preguntasConReaccion ? ESQUEMA_RESPUESTA : undefined;
  if (nombre === HERRAMIENTA_SEGUIMIENTO) return state.contexto.seguimientoActivo ? ESQUEMA_SEGUIMIENTO : undefined;
  if (nombre === HERRAMIENTA_CANCELAR_SEGUIMIENTO) {
    return state.contexto.seguimientoActivo ? ESQUEMA_CANCELAR_SEGUIMIENTO : undefined;
  }
  if (nombre === HERRAMIENTA_CONTRATAR) return state.contexto.cobraSuscripciones ? ESQUEMA_CONTRATAR : undefined;
  if (nombre === HERRAMIENTA_BAJA) return state.contexto.suscripcionesDelChat?.length ? ESQUEMA_BAJA : undefined;
  if (nombre === HERRAMIENTA_OFRECER_RETENCION) return state.contexto.retencionActiva ? ESQUEMA_OFRECER_RETENCION : undefined;
  if (nombre === HERRAMIENTA_ACEPTAR_RETENCION) return state.contexto.retencionActiva ? ESQUEMA_ACEPTAR_RETENCION : undefined;
  if (nombre === HERRAMIENTA_IMAGENES_PREGUNTA) {
    const vende = accionesDeVentas(agent.allowedActions).includes('crear_pedido');
    return state.contexto.preguntasConImagenes && vende ? ESQUEMA_IMAGENES_PREGUNTA : undefined;
  }
  if (state.esPropietario) return ESQUEMAS_PROPIETARIO_VENTAS[nombre];
  return undefined;
}

export function validarLlamadaVentas(
  state: EstadoVentasValue,
  llamada: OperacionPendiente,
  historial: HistorialValidacion,
): Veredicto {
  const esquema = esquemaPara(state, llamada.nombre);
  if (!esquema) {
    return { ok: false, motivo: `La herramienta ${llamada.nombre} no existe. Usá sólo las que tenés disponibles.` };
  }
  if (state.reacciones?.derivada) {
    return { ok: false, motivo: 'Esta charla ya pasó a una persona del equipo: despedite del cliente y no hagas nada más.' };
  }
  const parseo = esquema.schema.safeParse(llamada.args);
  if (!parseo.success) {
    return {
      ok: false,
      motivo: `Argumentos inválidos para ${llamada.nombre}: ${parseo.error.issues.map((issue) => issue.message).join('; ')}.`,
    };
  }
  const args = parseo.data;

  if (llamada.nombre === 'buscar_productos' || llamada.nombre === 'consultar_stock') {
    const consulta = String(args.consulta ?? '').trim();
    if (!consulta) return { ok: false, motivo: 'La consulta está vacía: decí qué producto buscás.' };
    if (consulta.length > MAX_LARGO_CONSULTA) {
      return { ok: false, motivo: `La consulta es demasiado larga: resumila en menos de ${MAX_LARGO_CONSULTA} caracteres.` };
    }
    if (llamada.nombre === 'buscar_productos' && historial.busquedasEnElMensaje >= MAX_BUSQUEDAS_POR_MENSAJE) {
      return {
        ok: false,
        motivo:
          `Ya buscaste ${MAX_BUSQUEDAS_POR_MENSAJE} veces para este mensaje. Si no apareció lo que pide, no lo ` +
          'tenés: decíselo al cliente sin inventar precio ni stock, y preguntale si busca otra cosa.',
      };
    }
    return { ok: true, operacion: { ...llamada, args: { ...args, consulta } } };
  }

  if (llamada.nombre === 'ver_catalogo') {
    const categoria = typeof args.categoria === 'string' ? args.categoria.trim() : '';
    if (categoria.length > MAX_LARGO_CONSULTA) {
      return { ok: false, motivo: `La categoría es demasiado larga: usá el nombre tal como se la sugeriste.` };
    }
    return { ok: true, operacion: { ...llamada, args: categoria ? { categoria } : {} } };
  }

  if (llamada.nombre === 'ver_descuentos') {
    return { ok: true, operacion: { ...llamada, args: {} } };
  }

  if (llamada.nombre === 'ver_formas_de_pago') {
    if (args.items === undefined) return { ok: true, operacion: { ...llamada, args: {} } };
    const items = args.items as ItemPedido[];
    const problema = problemaDeForma(items) ?? productosNoVistos(items, historial) ?? bloqueoPorPreguntas(state, items, historial);
    if (problema) return { ok: false, motivo: problema };
    return { ok: true, operacion: { ...llamada, args: { items: agruparItems(items) } } };
  }

  if (llamada.nombre === HERRAMIENTA_ENVIO) {
    const ubicacion: Record<string, string> = {};
    for (const campo of ['provincia', 'localidad', 'codigoPostal'] as const) {
      const valor = typeof args[campo] === 'string' ? args[campo].trim() : '';
      if (valor) ubicacion[campo] = valor;
    }
    if (Object.keys(ubicacion).length === 0) {
      return {
        ok: false,
        motivo: 'Falta la ubicación: preguntale al cliente la localidad (o el código postal) y después llamá consultar_envio.',
      };
    }
    if (args.items === undefined) return { ok: true, operacion: { ...llamada, args: ubicacion } };
    const items = args.items as ItemPedido[];
    const problema = problemaDeForma(items) ?? productosNoVistos(items, historial) ?? bloqueoPorPreguntas(state, items, historial);
    if (problema) return { ok: false, motivo: problema };
    return { ok: true, operacion: { ...llamada, args: { ...ubicacion, items: agruparItems(items) } } };
  }

  if (llamada.nombre === HERRAMIENTA_COBERTURA) {
    const ubicacion: Record<string, string> = {};
    for (const campo of ['provincia', 'localidad', 'codigoPostal', 'direccion'] as const) {
      const valor = typeof args[campo] === 'string' ? args[campo].trim() : '';
      if (valor) ubicacion[campo] = valor;
    }
    if (Object.keys(ubicacion).length === 0) {
      return {
        ok: false,
        motivo: 'Falta la ubicación: preguntale al cliente dónde necesita el servicio (barrio o localidad) y después llamá consultar_cobertura.',
      };
    }
    return { ok: true, operacion: { ...llamada, args: ubicacion } };
  }

  if (llamada.nombre === 'listar_ventas' || llamada.nombre === 'resumen_ventas') {
    for (const campo of ['desde', 'hasta'] as const) {
      const valor = args[campo];
      if (valor !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(valor))) {
        return { ok: false, motivo: `${campo} tiene que ser un día AAAA-MM-DD.` };
      }
    }
    return { ok: true, operacion: { ...llamada, args } };
  }

  if (llamada.nombre === 'derivar_consulta') {
    const resumen = String(args.resumen ?? '').trim();
    if (!resumen) return { ok: false, motivo: 'El resumen de la consulta está vacío.' };
    const suscripcionId = typeof args.suscripcionId === 'string' ? args.suscripcionId.trim() : '';
    if (suscripcionId && !historial.productosVistos.has(suscripcionId)) {
      return {
        ok: false,
        motivo: 'Esa suscripción no salió de ninguna búsqueda de esta charla. Buscala con buscar_productos y usá su id [producto …].',
      };
    }
    return {
      ok: true,
      operacion: { ...llamada, args: { resumen: resumen.slice(0, LARGO_MAX_CONSULTA), ...(suscripcionId ? { suscripcionId } : {}) } },
    };
  }

  if (llamada.nombre === HERRAMIENTA_IMAGEN) {
    const productoId = String(args.productoId ?? '').trim();
    if (!productoId || productoId.length > MAX_LARGO_ID) {
      return { ok: false, motivo: 'Falta el id del producto: usá el que figura entre corchetes en la búsqueda.' };
    }
    if (args.detalles === true) {
      // Las fotos de detalle son hasta MAX_IMAGENES_POR_MENSAJE - 1: van solas en la respuesta.
      const clave = `${productoId}#detalles`;
      if (historial.fotosEnElMensaje.has(clave)) {
        return { ok: false, motivo: 'Esas fotos ya salen con esta respuesta: no las pidas de nuevo.' };
      }
      if (historial.fotosPedidas > 0) {
        return {
          ok: false,
          motivo: 'Las fotos de detalle van solas: mandá esta respuesta con lo que ya pediste y ofrecele las demás después.',
        };
      }
      historial.fotosEnElMensaje.add(clave);
      historial.fotosPedidas = MAX_IMAGENES_POR_MENSAJE;
      return { ok: true, operacion: { ...llamada, args: { productoId, detalles: true } } };
    }
    const clave = claveDeFoto({ productoId });
    const fotos = historial.fotosEnElMensaje;
    if (fotos.has(clave)) {
      return { ok: false, motivo: 'Esa foto ya sale con esta respuesta: no la pidas de nuevo.' };
    }
    if (historial.fotosYaMandadas.has(clave)) {
      return { ok: false, motivo: 'Esa foto ya se la mandaste en esta charla: no se la mandes de nuevo, seguí la conversación.' };
    }
    if (historial.fotosPedidas >= MAX_IMAGENES_POR_MENSAJE) {
      return {
        ok: false,
        motivo:
          `Ya van ${MAX_IMAGENES_POR_MENSAJE} fotos en esta respuesta, que es el máximo. Mandá esas y, si quiere ` +
          'ver otra, que te la pida en el próximo mensaje.',
      };
    }
    // Se anota acá y no al aprobar en el nodo: dos pedidos de foto en la misma respuesta también cuentan.
    fotos.add(clave);
    historial.fotosPedidas += 1;
    return { ok: true, operacion: { ...llamada, args: { productoId } } };
  }

  if (llamada.nombre === HERRAMIENTA_IMAGENES_PREGUNTA) {
    const preguntaId = String(args.preguntaId ?? '').trim();
    if (!preguntaId || preguntaId.length > MAX_LARGO_ID) {
      return { ok: false, motivo: 'Falta el id de la pregunta: usá el que figura entre corchetes, [pregunta …].' };
    }
    // Como las fotos de detalle: van solas en la respuesta, una pregunta por vez.
    if (historial.fotosPedidas > 0) {
      return {
        ok: false,
        motivo: 'Las imágenes de una pregunta van solas: mandá esta respuesta y hacé la pregunta en el próximo mensaje.',
      };
    }
    historial.fotosPedidas = MAX_IMAGENES_POR_MENSAJE;
    const segun = typeof args.segun === 'string' ? args.segun.trim().slice(0, MAX_LARGO_CONSULTA) : '';
    return { ok: true, operacion: { ...llamada, args: { preguntaId, ...(segun ? { segun } : {}) } } };
  }

  if (llamada.nombre === HERRAMIENTA_RESPUESTA) {
    const pregunta = (state.contexto.preguntas ?? []).find((candidata) => candidata.id === String(args.preguntaId).trim());
    if (!pregunta) return { ok: false, motivo: 'No existe esa pregunta: usá el id que figura entre corchetes, [pregunta …].' };
    if (!tieneReaccion(pregunta)) return { ok: false, motivo: 'Esa pregunta no tiene nada definido: seguí la charla.' };
    // Puede pasarle la charla a una persona: tiene que haberla contestado, no que el modelo lo suponga.
    if (!yaSeHizo(pregunta, historial.mensajesDelAsistente ?? [])) {
      return { ok: false, motivo: `Todavía no se la hiciste. Preguntale ${JSON.stringify(pregunta.texto)} y esperá lo que conteste.` };
    }
    const respuesta = String(args.respuesta).trim();
    if (respuestaYaRegistrada(state, pregunta.id, respuesta)) {
      return {
        ok: false,
        motivo:
          'Esa respuesta ya la registraste en un mensaje anterior y el cliente ya recibió lo que definió el comercio: no ' +
          'la registres de nuevo ni le repitas ese texto o esa lista. Si no entendió algo, explicáselo con tus palabras ' +
          'y seguí con el paso pendiente.',
      };
    }
    const segun = typeof args.segun === 'string' ? args.segun.trim() : '';
    return {
      ok: true,
      operacion: {
        ...llamada,
        args: { preguntaId: pregunta.id, respuesta, ...(segun ? { segun } : {}) },
      },
    };
  }

  if (llamada.nombre === HERRAMIENTA_RECOMENDACION) {
    const reglaIds = [...new Set((args.reglaIds as string[]).map((id) => id.trim()).filter(Boolean))];
    if (reglaIds.length === 0) return { ok: false, motivo: 'Mandá los ids [recomendacion …] que coinciden con lo que dice el cliente.' };
    const productoId = typeof args.productoId === 'string' ? args.productoId.trim() : '';
    const respuesta = typeof args.respuesta === 'string' ? args.respuesta.trim() : '';
    return {
      ok: true,
      operacion: {
        ...llamada,
        args: {
          reglaIds,
          ...(productoId ? { productoId } : {}),
          ...(respuesta ? { respuesta } : {}),
          ...(args.requisito ? { requisito: args.requisito } : {}),
        },
      },
    };
  }

  if (llamada.nombre === HERRAMIENTA_SEGUIMIENTO) {
    const fecha = typeof args.fecha === 'string' ? args.fecha.trim() : '';
    const hora = typeof args.hora === 'string' ? args.hora.trim() : '';
    const pedido = { ...(fecha ? { fecha } : {}), ...(hora ? { hora } : {}) };
    // Se calcula de nuevo al programarlo: acá sólo se le devuelve al modelo lo que está mal.
    const cuando = programar(pedido, new Date());
    if (!cuando.ok) return { ok: false, motivo: cuando.motivo };
    const frase = mensajeDeSeguimiento(String(args.mensaje ?? ''));
    if (!frase.ok) return { ok: false, motivo: frase.motivo };
    return { ok: true, operacion: { ...llamada, args: { ...pedido, mensaje: frase.mensaje } } };
  }

  if (llamada.nombre === HERRAMIENTA_CANCELAR_SEGUIMIENTO) {
    return { ok: true, operacion: { ...llamada, args: {} } };
  }

  if (llamada.nombre === HERRAMIENTA_CONTRATAR) {
    const suscripcionId = String(args.suscripcionId).trim();
    const items = [{ productoId: suscripcionId, cantidad: 1 }];
    const problema = productosNoVistos(items, historial) ?? bloqueoPorPreguntas(state, items, historial, { alCrear: true });
    if (problema) return { ok: false, motivo: problema };
    const nombreCliente = String(args.nombreCliente).trim();
    if (!nombreCliente) return { ok: false, motivo: 'Falta el nombre de quien la contrata: preguntáselo.' };
    const sinApellido = problemaDeNombre(leerConfigDatosCliente(state.contexto.agent).identificador, nombreCliente);
    if (sinApellido) return { ok: false, motivo: sinApellido };
    const email = leerEmail(args.email);
    // Con otro email Mercado Pago le rechaza el pago: tiene que ser el que escribió, no uno supuesto.
    if (!email || !(historial.mensajesDelCliente ?? []).some((texto) => emailsDe(texto).includes(email))) {
      return { ok: false, motivo: 'Falta el email: pedile que te escriba el de su cuenta de Mercado Pago, la que va a usar para pagar.' };
    }
    return { ok: true, operacion: { ...llamada, args: { suscripcionId, nombreCliente: nombreCliente.slice(0, 120), email } } };
  }

  if (llamada.nombre === HERRAMIENTA_OFRECER_RETENCION || llamada.nombre === HERRAMIENTA_ACEPTAR_RETENCION) {
    const suscripcionId = String(args.suscripcionId).trim();
    if (!state.contexto.suscripcionesDelChat?.some(({ id }) => id === suscripcionId)) {
      return { ok: false, motivo: 'Este cliente no tiene esa suscripción: usá el id [suscripcion …] de las suyas.' };
    }
    return { ok: true, operacion: { ...llamada, args: { ...args, suscripcionId } } };
  }

  if (llamada.nombre === HERRAMIENTA_BAJA) {
    const suscripcionId = String(args.suscripcionId).trim();
    const problema = problemaDeBaja(state.contexto.suscripcionesDelChat, { suscripcionId, confirmada: args.confirmada === true });
    if (problema) return { ok: false, motivo: problema };
    return { ok: true, operacion: { ...llamada, args: { suscripcionId } } };
  }

  if (llamada.nombre === 'crear_pedido') {
    const nombreCliente = String(args.nombreCliente ?? '').trim();
    if (!nombreCliente) {
      return { ok: false, motivo: 'Falta el nombre de la persona que compra: preguntáselo antes de crear el pedido.' };
    }
    const config = leerConfigDatosCliente(state.contexto.agent);
    const sinApellido = problemaDeNombre(config.identificador, nombreCliente);
    if (sinApellido) return { ok: false, motivo: sinApellido };
    const items = (args.items ?? []) as ItemPedido[];
    const problema = problemaDeForma(items);
    if (problema) return { ok: false, motivo: problema };
    const noVistas = productosNoVistos(items, historial);
    if (noVistas) return { ok: false, motivo: noVistas };
    const sinPreguntar = bloqueoPorPreguntas(state, items, historial, {
      respuestas: respuestasDe(args.respuestas),
      alCrear: true,
    });
    if (sinPreguntar) return { ok: false, motivo: sinPreguntar };
    if (args.formaPago === 'cuotas' && args.cuotas === undefined) {
      return { ok: false, motivo: 'Con formaPago "cuotas" mandá también `cuotas`: un plan de ver_formas_de_pago.' };
    }
    const datos = validarDatosPedido(config, args);
    if (!datos.ok) return { ok: false, motivo: datos.motivo };
    return {
      ok: true,
      operacion: {
        ...llamada,
        // Lo que sigue al nodo catalogo es lo ya normalizado, no lo que mandó el modelo.
        args: {
          ...args,
          nombreCliente,
          items: agruparItems(items),
          cuotas: args.formaPago === 'cuotas' ? args.cuotas : undefined,
          entrega: datos.entrega,
          datosCliente: datos.datos,
          respuestas: respuestasDe(args.respuestas),
        },
      },
    };
  }

  return { ok: true, operacion: { ...llamada, args } };
}

export function crearNodoValidacionVentas() {
  return async (state: EstadoVentasValue): Promise<EstadoVentasUpdate> => {
    const ultimo = state.messages.at(-1);
    const llamadas = llamadasDe(
      ultimo && ultimo.getType() === 'ai' ? (ultimo as { tool_calls?: never[] }).tool_calls : undefined,
    );

    const historial = historialValidacion(state);
    const mensajes: ToolMessage[] = [];
    const pendientes: OperacionPendiente[] = [];
    for (const llamada of llamadas) {
      const veredicto = validarLlamadaVentas(state, llamada, historial);
      if (veredicto.ok) {
        // Varias búsquedas en una misma respuesta también cuentan para el tope.
        if (veredicto.operacion.nombre === 'buscar_productos') historial.busquedasEnElMensaje += 1;
        pendientes.push(veredicto.operacion);
      }
      else {
        mensajes.push(new ToolMessage({ content: veredicto.motivo, tool_call_id: llamada.id, name: llamada.nombre, status: 'error' }));
      }
    }
    return { messages: mensajes, pendientes };
  };
}
