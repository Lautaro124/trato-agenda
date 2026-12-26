import { ASISTENTES, type Asistente } from "./asistentes";
import { conCambio, MAX_OPCIONES_POR_RAMA, opcionNueva, preguntaNueva, type AccionPregunta, type OpcionPregunta, type PreguntaPedido } from "./preguntas";

/**
 * La pregunta que elige qué asistente atiende, armada desde «Tus asistentes».
 * El resto de lo que puede hacer una pregunta se edita en Preguntas.
 */

const RESPUESTA_SUGERIDA: Record<Asistente, string> = {
  ventas: "Quiero comprar",
  soporte: "Tengo un problema con mi compra",
  agenda: "Quiero un turno",
};

/** `agregada`: la opción que se sumó para el asistente, si hizo falta. */
export type BorradorFiltro = { pregunta: PreguntaPedido; agregada: string | null };

/** El asistente al que manda una opción; null si no elige ninguno. */
export function asistenteDe(opcion: OpcionPregunta): Asistente | null {
  const accion = opcion.reaccion?.accion;
  return accion?.tipo === "asistente" && accion.asistente ? accion.asistente : null;
}

export function conAccion(opcion: OpcionPregunta, accion: AccionPregunta): OpcionPregunta {
  return { ...opcion, reaccion: conCambio(opcion.reaccion, { accion }) };
}

export function opcionPara(asistente: Asistente, texto = ""): OpcionPregunta {
  return conAccion({ ...opcionNueva(), texto }, { tipo: "asistente", asistente });
}

/** Las que sirven para elegir asistente: con opciones y para todos los productos (como `respuestasFiltro` en la API). */
export function puedeFiltrar(pregunta: PreguntaPedido): boolean {
  return pregunta.tipo === "opciones" && pregunta.alcance === "global";
}

/** Una pregunta lista para guardar, con una respuesta por asistente prendido. */
export function preguntaSugerida(activos: Asistente[]): PreguntaPedido {
  return {
    ...preguntaNueva("inicio"),
    texto: "¿En qué te ayudamos?",
    opciones: ASISTENTES.filter((id) => activos.includes(id)).map((id) => opcionPara(id, RESPUESTA_SUGERIDA[id])),
  };
}

const comparable = (texto: string) => texto.trim().toLocaleLowerCase("es");

/** La pregunta con una respuesta para ese asistente, si todavía no tenía. */
export function conRespuestaPara(pregunta: PreguntaPedido, asistente: Asistente): BorradorFiltro {
  if (pregunta.opciones.some((opcion) => asistenteDe(opcion) === asistente)) return { pregunta, agregada: null };
  const sugerida = RESPUESTA_SUGERIDA[asistente];
  const igual = pregunta.opciones.find((opcion) => comparable(opcion.texto) === comparable(sugerida));
  // Repetida no se puede guardar, y sin lugar tampoco: la elige el dueño entre las que hay.
  if (igual || pregunta.opciones.length >= MAX_OPCIONES_POR_RAMA) return { pregunta, agregada: null };
  const nueva = opcionPara(asistente, sugerida);
  return { pregunta: { ...pregunta, opciones: [...pregunta.opciones, nueva] }, agregada: nueva.id };
}

/** La que ya reparte entre asistentes, para no terminar con dos: primero la que ya elige a ése. */
export function preguntaQueReparte(preguntas: PreguntaPedido[], asistente: Asistente): PreguntaPedido | null {
  const filtros = preguntas.filter((pregunta) => puedeFiltrar(pregunta) && pregunta.opciones.some((opcion) => asistenteDe(opcion) !== null));
  return filtros.find((pregunta) => pregunta.opciones.some((opcion) => asistenteDe(opcion) === asistente)) ?? filtros[0] ?? null;
}
