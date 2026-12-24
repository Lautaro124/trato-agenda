import { API_URL, apiFetch } from "./api";
import type { Asistente } from "./asistentes";
import { cuerpoDeFoto, mensajeDeError } from "./imagenes";
import { ErrorDeApi } from "./productos";

/**
 * Preguntas del pedido (LAU-100). Espejo de `PreguntaPedido` en la API
 * (comercio/preguntas-pedido.rules.ts): mantener sincronizados la forma y los
 * topes. La API valida todo de nuevo al guardar.
 */
export type MomentoPregunta = "inicio" | "producto" | "pedido" | "cierre";

/** Los momentos de la charla, en orden. */
export const MOMENTOS: ReadonlyArray<{ id: MomentoPregunta; titulo: string; ayuda: string }> = [
  { id: "inicio", titulo: "Al empezar", ayuda: "En los primeros mensajes" },
  { id: "producto", titulo: "Al ver un producto", ayuda: "Cuando pregunta por uno" },
  { id: "pedido", titulo: "Al armar el pedido", ayuda: "Cuando ya quiere comprar" },
  { id: "cierre", titulo: "Antes de cerrar", ayuda: "Justo antes de confirmar" },
];

export type AccionPregunta =
  | { tipo: "seguir" }
  | { tipo: "pregunta"; preguntaId: string }
  | { tipo: "productos"; categoria: string }
  | { tipo: "derivar" }
  /** Sigue la charla ese asistente, si está prendido. */
  | { tipo: "asistente"; asistente: Asistente | "" }
  | { tipo: "etiqueta"; etiquetaId: string };

/** `imagenId`: la imagen que le llega con esa respuesta. */
export type RespuestaAlCliente = ({ tipo: "fija"; texto: string } | { tipo: "asistente"; intencion: string }) & { imagenId: string | null };

/** Qué le contesta y qué pasa después; null = nada especial, la charla sigue. */
export type ReaccionPregunta = { respuesta: RespuestaAlCliente | null; accion: AccionPregunta };

export type OpcionPregunta = {
  id: string;
  texto: string;
  imagenId: string | null;
  /** Ids de opciones de la pregunta de la que depende; vacío = en todas. */
  soloSi: string[];
  reaccion: ReaccionPregunta | null;
};

export type TipoPregunta = "opciones" | "texto";
export type AlcancePregunta = "global" | "producto";

export type PreguntaPedido = {
  id: string;
  texto: string;
  tipo: TipoPregunta;
  momento: MomentoPregunta;
  obligatoria: boolean;
  alcance: AlcancePregunta;
  productos: string[];
  imagenId: string | null;
  ayuda: string | null;
  dependeDe: { preguntaId: string; siRespuestas: string[] } | null;
  opciones: OpcionPregunta[];
  otra: { etiqueta: string } | null;
  /** Sólo en las de texto libre; en las de opciones, cada opción tiene la suya. */
  reaccion: ReaccionPregunta | null;
};

export type RespuestaGuardada = { pregunta: string; respuesta: string };

/** Espejo de `NotaPedido`: lo que el cliente contestó con sus palabras, con lo que había elegido antes. */
export type NotaPedido = {
  tipo: "texto" | "otra";
  pregunta: string;
  respuesta: string;
  producto: string | null;
  contexto: RespuestaGuardada[];
};

export const MAX_PREGUNTAS = 40;
export const MAX_OPCIONES_POR_RAMA = 12;
export const LARGOS = { texto: 120, opcion: 40, ayuda: 120, etiqueta: 40, fija: 500, intencion: 240 } as const;
export const ETIQUETA_OTRA_POR_DEFECTO = "Otro";

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const cuerpo = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
    const mensaje = Array.isArray(cuerpo?.message) ? cuerpo.message[0] : cuerpo?.message;
    throw new ErrorDeApi(res.status < 500 && mensaje ? mensaje : "No pudimos completar la operación.");
  }
  return (await res.json()) as T;
}

export async function obtenerPreguntas(): Promise<PreguntaPedido[]> {
  const { preguntas } = await apiFetch("/preguntas").then((res) => json<{ preguntas: PreguntaPedido[] }>(res));
  return preguntas;
}

export async function guardarPreguntas(preguntas: PreguntaPedido[]): Promise<PreguntaPedido[]> {
  const res = await apiFetch("/preguntas", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ preguntas }),
  });
  return (await json<{ preguntas: PreguntaPedido[] }>(res)).preguntas;
}

/** Sube una imagen (se achica antes, como las fotos de productos) y devuelve su id. */
export async function subirImagenPregunta(archivo: File): Promise<string> {
  const res = await apiFetch("/preguntas/imagenes", { method: "POST", body: await cuerpoDeFoto(archivo) });
  if (!res.ok) throw new ErrorDeApi(await mensajeDeError(res));
  return ((await res.json()) as { id: string }).id;
}

/** Una imagen nueva es otro id: no hace falta versión para el caché. */
export function urlImagenPregunta(imagenId: string): string {
  return `${API_URL}/preguntas/imagenes/${encodeURIComponent(imagenId)}`;
}

/** Ids cortos y únicos para preguntas y opciones nuevas (la API sólo pide que sean únicos). */
export function nuevoId(prefijo: "p" | "o"): string {
  return `${prefijo}${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

export function opcionNueva(soloSi: string[] = []): OpcionPregunta {
  return { id: nuevoId("o"), texto: "", imagenId: null, soloSi, reaccion: null };
}

export function preguntaNueva(momento: MomentoPregunta): PreguntaPedido {
  return {
    id: nuevoId("p"),
    texto: "",
    tipo: "opciones",
    momento,
    // Al empezar se charla: que no conteste no tiene que trabar un pedido.
    obligatoria: momento === "pedido" || momento === "cierre",
    alcance: "global",
    productos: [],
    imagenId: null,
    ayuda: null,
    dependeDe: null,
    opciones: [opcionNueva()],
    otra: null,
    reaccion: null,
  };
}

/** Las opciones que ve el cliente cuando en la anterior eligió `rama` (null: no depende de otra). */
export function opcionesDeRama(opciones: OpcionPregunta[], rama: string | null): OpcionPregunta[] {
  return opciones.filter((opcion) => opcion.soloSi.length === 0 || (rama !== null && opcion.soloSi.includes(rama)));
}

/** La reacción con un cambio; vuelve a null si no queda nada definido. */
export function conCambio(reaccion: ReaccionPregunta | null, cambio: Partial<ReaccionPregunta>): ReaccionPregunta | null {
  const nueva: ReaccionPregunta = { respuesta: null, accion: { tipo: "seguir" }, ...reaccion, ...cambio };
  return nueva.respuesta === null && nueva.accion.tipo === "seguir" ? null : nueva;
}

const posicionDe = (momento: MomentoPregunta) => MOMENTOS.findIndex((otro) => otro.id === momento);

/** Las que dependen de una, directa o indirectamente: ésas no pueden ser su anterior. */
function descendientes(id: string, preguntas: PreguntaPedido[]): Set<string> {
  const ids = new Set([id]);
  let crecio = true;
  while (crecio) {
    crecio = false;
    for (const pregunta of preguntas) {
      if (pregunta.dependeDe && ids.has(pregunta.dependeDe.preguntaId) && !ids.has(pregunta.id)) {
        ids.add(pregunta.id);
        crecio = true;
      }
    }
  }
  return ids;
}

/** De cuáles puede depender una pregunta: las de opciones que no dependen de ella. */
export function posiblesAnteriores(pregunta: PreguntaPedido, preguntas: PreguntaPedido[]): PreguntaPedido[] {
  const propias = descendientes(pregunta.id, preguntas);
  return preguntas.filter((otra) => otra.tipo === "opciones" && !propias.has(otra.id));
}

/** Las que se pueden hacer después de una respuesta: una que depende de otra respuesta, no. */
export function posiblesSiguientes(pregunta: PreguntaPedido, opcionId: string | null, preguntas: PreguntaPedido[]): PreguntaPedido[] {
  return preguntas.filter((otra) => {
    if (otra.id === pregunta.id) return false;
    if (!otra.dependeDe) return true;
    const { preguntaId, siRespuestas } = otra.dependeDe;
    return preguntaId === pregunta.id && opcionId !== null && (siRespuestas.length === 0 || siRespuestas.includes(opcionId));
  });
}

/** Lo que una pregunta toma de la que depende: alcance, productos, ramas y no ir antes. */
function heredar(pregunta: PreguntaPedido, padre: PreguntaPedido | undefined): PreguntaPedido {
  if (!padre) {
    return {
      ...pregunta,
      // Al empezar todavía no eligió nada: no puede ser de un producto.
      alcance: pregunta.momento === "inicio" ? "global" : pregunta.alcance,
      dependeDe: null,
      opciones: pregunta.opciones.map((opcion) => ({ ...opcion, soloSi: [] })),
    };
  }
  const ids = new Set(padre.opciones.map((opcion) => opcion.id));
  return {
    ...pregunta,
    momento: posicionDe(pregunta.momento) < posicionDe(padre.momento) ? padre.momento : pregunta.momento,
    alcance: padre.alcance,
    productos: [...padre.productos],
    dependeDe: {
      preguntaId: padre.id,
      siRespuestas: (pregunta.dependeDe?.siRespuestas ?? []).filter((id) => ids.has(id)),
    },
    // Una opción que sólo valía para opciones borradas se va con ellas.
    opciones: pregunta.opciones.flatMap((opcion) => {
      if (opcion.soloSi.length === 0) return [opcion];
      const soloSi = opcion.soloSi.filter((id) => ids.has(id));
      return soloSi.length > 0 ? [{ ...opcion, soloSi }] : [];
    }),
  };
}

/**
 * Deja las referencias coherentes después de un cambio: cada pregunta después
 * de la que depende y en el orden de la charla, y lo que apuntaba a una
 * pregunta u opción que ya no existe se suelta.
 */
export function coherentes(preguntas: PreguntaPedido[]): PreguntaPedido[] {
  const porId = new Map(preguntas.map((pregunta) => [pregunta.id, pregunta]));
  const listas = new Map<string, PreguntaPedido>();
  const resolver = (pregunta: PreguntaPedido, camino: string[]): PreguntaPedido => {
    const lista = listas.get(pregunta.id);
    if (lista) return lista;
    const anterior = pregunta.dependeDe ? porId.get(pregunta.dependeDe.preguntaId) : undefined;
    const vale = anterior?.tipo === "opciones" && anterior.id !== pregunta.id && !camino.includes(anterior.id);
    const resuelta = heredar(pregunta, vale ? resolver(anterior, [...camino, pregunta.id]) : undefined);
    listas.set(pregunta.id, resuelta);
    return resuelta;
  };
  const resueltas = preguntas.map((pregunta) => resolver(pregunta, []));

  const ordenadas: PreguntaPedido[] = [];
  const poner = (pregunta: PreguntaPedido, pendientes: PreguntaPedido[]) => {
    ordenadas.push(pregunta);
    for (const otra of pendientes) if (otra.dependeDe?.preguntaId === pregunta.id) poner(otra, pendientes);
  };
  const enEspera: PreguntaPedido[] = [];
  for (const { id } of MOMENTOS) {
    for (const pregunta of resueltas.filter((otra) => otra.momento === id)) {
      const padre = pregunta.dependeDe?.preguntaId;
      if (padre && !ordenadas.some((otra) => otra.id === padre)) enEspera.push(pregunta);
      else poner(pregunta, enEspera);
    }
  }

  const revisar = (pregunta: PreguntaPedido, opcionId: string | null, reaccion: ReaccionPregunta | null) => {
    const accion = reaccion?.accion;
    if (accion?.tipo !== "pregunta" || accion.preguntaId === "") return reaccion;
    const vale = posiblesSiguientes(pregunta, opcionId, ordenadas).some((otra) => otra.id === accion.preguntaId);
    return vale ? reaccion : conCambio(reaccion, { accion: { tipo: "seguir" } });
  };
  return ordenadas.map((pregunta) => ({
    ...pregunta,
    reaccion: revisar(pregunta, null, pregunta.reaccion),
    opciones: pregunta.opciones.map((opcion) => ({ ...opcion, reaccion: revisar(pregunta, opcion.id, opcion.reaccion) })),
  }));
}

function problemaDeReaccion(reaccion: ReaccionPregunta | null, donde: string): string | null {
  if (!reaccion) return null;
  const { respuesta, accion } = reaccion;
  if (respuesta?.tipo === "fija" && !respuesta.texto.trim()) return `Escribí el texto que se le responde ${donde}.`;
  if (respuesta?.tipo === "asistente" && !respuesta.intencion.trim()) return `Contá con qué intención responde el asistente ${donde}.`;
  if (accion.tipo === "pregunta" && !accion.preguntaId) return `Elegí qué pregunta se hace después ${donde}.`;
  if (accion.tipo === "productos" && !accion.categoria) return `Elegí de qué categoría se muestran productos ${donde}.`;
  if (accion.tipo === "asistente" && !accion.asistente) return `Elegí qué asistente atiende ${donde}.`;
  if (accion.tipo === "etiqueta" && !accion.etiquetaId) return `Elegí qué etiqueta se pone ${donde}.`;
  return null;
}

/** Valida en el navegador lo obvio de la pregunta que se edita; el resto lo dice la API. */
export function problemaDe(pregunta: PreguntaPedido): string | null {
  if (!pregunta.texto.trim()) return "Escribí qué le pregunta el asistente.";
  if (pregunta.alcance === "producto" && pregunta.productos.length === 0) return "Elegí al menos un producto en Más ajustes.";
  if (pregunta.tipo === "texto") return problemaDeReaccion(pregunta.reaccion, "cuando contesta");
  const conTexto = pregunta.opciones.filter((opcion) => opcion.texto.trim());
  if (conTexto.length === 0) return "Agregá al menos una opción.";
  for (const opcion of pregunta.opciones) {
    if (!opcion.texto.trim() && (opcion.reaccion || opcion.imagenId)) return "Ponele nombre a la opción que dejaste sin completar.";
    const problema = problemaDeReaccion(opcion.reaccion, `en «${opcion.texto.trim()}»`);
    if (problema) return problema;
  }
  return null;
}
