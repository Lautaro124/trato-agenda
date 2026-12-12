/**
 * Las plantillas de WhatsApp de /plantillas. Las reglas y los topes son una
 * copia a mano de api/src/whatsapp/cloud/plantillas.rules.ts: la API es la que
 * decide, esto sólo evita mandar algo que va a rechazar.
 */
import { apiFetch } from "./api";
import { postarJson, respuestaJson, type MensajeChat } from "./chats";
import { variablesUsadas } from "./mensajes";

/**
 * "manual": la mandás desde un chat. "pago": sale sola cuando se aprueba un pago.
 * "seguimiento": sale sola cuando un cliente postergó la compra.
 */
export type Envio = "manual" | "pago" | "seguimiento";
/** "fija": siempre el mismo valor. "enviar": se escribe en cada envío y `valor` es el ejemplo para Meta. */
export type TipoVariable = "fija" | "enviar";
export type VariablePropia = { clave: string; etiqueta: string; tipo: TipoVariable; valor: string };

export type EstadoPlantilla =
  | "borrador"
  | "aprobada"
  | "pendiente"
  | "rechazada"
  | "pausada"
  | "deshabilitada"
  | "no_existe"
  | "otra_categoria"
  | "incompatible"
  | "no_disponible"
  | "sin_verificar";
type MotivoRechazo = "promocion" | "formato" | "contenido" | "otro";

export type Plantilla = {
  id: string;
  deTrato: boolean;
  /** Una de Trato que el dueño eligió no usar o reemplazó por la suya. */
  descartada: boolean;
  nombre: string;
  envio: Envio;
  texto: string;
  estado: EstadoPlantilla;
  rechazo: MotivoRechazo | null;
};

export type ConfiguracionPlantillas = {
  conectada: boolean;
  negocio: string;
  plantillas: Plantilla[];
  variables: VariablePropia[];
  /** La que usa el aviso de pago después de las 24 h; null si está apagado. */
  activaPago: string | null;
  /** La que usa el seguimiento de compras postergadas; null si está apagado. */
  activaSeguimiento: string | null;
};

/** Las plantillas activas de los envíos que salen solos. */
export type Activas = Pick<ConfiguracionPlantillas, "activaPago" | "activaSeguimiento">;

export type DatosPlantilla = Pick<Plantilla, "nombre" | "envio" | "texto">;

export const LARGO_MAX_NOMBRE = 60;
export const LARGO_MAX_TEXTO = 1024;
export const LARGO_MAX_ETIQUETA = 30;
export const LARGO_MAX_VALOR = 120;

export type VariableDeTrato = { clave: string; etiqueta: string; envios: Envio[]; ejemplo: string; ayuda: string };

/** Las que completa Trato, con datos inventados para la vista previa. */
export const VARIABLES_TRATO: VariableDeTrato[] = [
  {
    clave: "nombre",
    etiqueta: "Nombre del cliente",
    envios: ["manual", "pago", "seguimiento"],
    ejemplo: "Sofía",
    ayuda: "Si no lo tenemos, va «cliente».",
  },
  {
    clave: "negocio",
    etiqueta: "Tu negocio",
    envios: ["manual", "pago", "seguimiento"],
    ejemplo: "Almacén Norte",
    ayuda: "Es el nombre de tu negocio en Trato.",
  },
  { clave: "total", etiqueta: "Total del pedido", envios: ["pago"], ejemplo: "$ 18.500", ayuda: "Sale del pedido." },
  {
    clave: "detalle",
    etiqueta: "Qué pidió",
    envios: ["pago"],
    ejemplo: "2 × Yerba 1 kg ($ 18.500)",
    ayuda: "Sale del pedido.",
  },
  {
    clave: "seguimiento",
    etiqueta: "Mensaje para retomar",
    envios: ["seguimiento"],
    ejemplo: "¿Pudiste pensar lo de la yerba que consultaste?",
    ayuda: "Lo escribe el asistente según lo que estaba viendo el cliente, sin precios ni links.",
  },
];

const POR_CLAVE = new Map(VARIABLES_TRATO.map((variable) => [variable.clave, variable]));

export function variableDeTrato(clave: string): VariableDeTrato | undefined {
  return POR_CLAVE.get(clave);
}

type Tono = "neutral" | "success" | "warning" | "danger" | "info";

const ETIQUETAS_ESTADO: Record<EstadoPlantilla, { texto: string; tono: Tono }> = {
  borrador: { texto: "Borrador", tono: "neutral" },
  aprobada: { texto: "Aprobada", tono: "success" },
  pendiente: { texto: "En revisión", tono: "info" },
  rechazada: { texto: "Rechazada", tono: "danger" },
  pausada: { texto: "Pausada", tono: "warning" },
  deshabilitada: { texto: "Deshabilitada", tono: "danger" },
  no_existe: { texto: "No está en Meta", tono: "warning" },
  otra_categoria: { texto: "Cambió de categoría", tono: "danger" },
  incompatible: { texto: "Con otro texto", tono: "danger" },
  no_disponible: { texto: "No disponible", tono: "warning" },
  sin_verificar: { texto: "Sin confirmar", tono: "neutral" },
};

export function etiquetaDeEstado({
  estado,
  deTrato,
  descartada,
}: Pick<Plantilla, "estado" | "deTrato" | "descartada">): { texto: string; tono: Tono } {
  if (descartada) return { texto: "No la usás", tono: "neutral" };
  if (deTrato && estado === "no_existe") return { texto: "Sin preparar", tono: "warning" };
  return ETIQUETAS_ESTADO[estado] ?? ETIQUETAS_ESTADO.no_disponible;
}

const RECHAZOS: Record<MotivoRechazo, string> = {
  promocion: "Meta la rechazó porque parece una promoción. Sacá la oferta y volvé a mandarla a revisión.",
  formato: "Meta la rechazó por el formato. Revisá las variables: si hay muchas, agregá más palabras.",
  contenido: "Meta la rechazó por el contenido. Revisá el texto antes de volver a mandarla.",
  otro: "Meta la rechazó. Revisá el texto y volvé a mandarla a revisión.",
};

export function explicacionDe({ estado, deTrato, descartada, rechazo }: Plantilla, conectada: boolean): string {
  if (descartada) return "Elegiste no usarla: no aparece en los chats ni sale sola. Podés volver a usarla cuando quieras.";
  switch (estado) {
    case "borrador":
      return "Todavía no se puede usar. Cuando esté lista, mandala a revisión.";
    case "aprobada":
      return deTrato
        ? "Meta la aprobó. Si cambiás el texto, se guarda como una plantilla tuya que Meta tiene que revisar, y ésta deja de usarse."
        : "Meta la aprobó. Para cambiar el texto, duplicala y mandá la copia a revisión. Ésta se puede seguir usando.";
    case "pendiente":
      return "Meta la está revisando. Todavía no se puede usar.";
    case "rechazada":
      return deTrato ? "Meta la rechazó. Podés cambiar el texto: se guarda como una plantilla tuya." : RECHAZOS[rechazo ?? "otro"];
    case "pausada":
      return "Meta la pausó. No se puede usar hasta que la reactive.";
    case "deshabilitada":
      return deTrato
        ? "Meta la deshabilitó y ya no se puede usar. Podés cambiar el texto: se guarda como una plantilla tuya."
        : "Meta la deshabilitó y ya no se puede usar. Podés hacer una copia y cambiar el texto.";
    case "no_existe":
      return deTrato
        ? "Trato ya tiene el texto. Preparala para que Meta la revise, o cambiala a tu gusto."
        : "No la encontramos en tu cuenta de Meta. Podés volver a mandarla a revisión.";
    case "otra_categoria":
      return deTrato
        ? "Meta le cambió la categoría y el costo, así que no la usamos. Podés cambiar el texto: se guarda como una plantilla tuya."
        : "Meta le cambió la categoría y el costo, así que no la usamos. Cambiá el texto para que no parezca una promoción y volvé a mandarla a revisión.";
    case "incompatible":
      return "En tu cuenta de Meta hay una plantilla con este nombre y otro texto. No la usamos para no mandar datos equivocados.";
    case "sin_verificar":
      return conectada
        ? "No pudimos consultar el estado en Meta. Actualizá la página en unos minutos."
        : "Para saber cómo está en Meta, conectá tu WhatsApp Business.";
    default:
      return "No está disponible en Meta. Revisala en el Administrador de WhatsApp.";
  }
}

const EDITABLES: ReadonlySet<string> = new Set(["borrador", "rechazada", "no_existe", "otra_categoria"]);

/**
 * Copia de `esEditable` en la API para las propias. Las de Trato se editan si
 * no están descartadas: el cambio se guarda como una propia nueva (personalizar).
 */
export function esEditable({ deTrato, descartada, estado }: Pick<Plantilla, "deTrato" | "descartada" | "estado">): boolean {
  return deTrato ? !descartada : EDITABLES.has(estado);
}

const VARIABLE = /\{\w+\}/g;

/** Por qué no se puede mandar a revisión; null si está lista. Copia de `problemaDe` en la API. */
export function problemaDe({ nombre, envio, texto: original }: DatosPlantilla, variables: VariablePropia[]): string | null {
  const texto = original.trim();
  if (!nombre.trim()) return "Ponele un nombre a la plantilla.";
  if (!texto) return "Escribí el texto del mensaje.";
  let numero = 0;
  const enMeta = texto.replace(VARIABLE, () => `{{${++numero}}}`);
  if (Math.max(texto.length, enMeta.length) > LARGO_MAX_TEXTO) return "El texto puede tener hasta 1.024 caracteres.";
  for (const clave of variablesUsadas(texto)) {
    const problema = problemaDeVariable(clave, envio, variables);
    if (problema) return problema;
  }
  return problemaDeLlaves(texto);
}

function problemaDeVariable(clave: string, envio: DatosPlantilla["envio"], variables: VariablePropia[]): string | null {
  const deTrato = variableDeTrato(clave);
  if (deTrato) {
    return deTrato.envios.includes(envio)
      ? null
      : `«${deTrato.etiqueta}» no está disponible para esta forma de envío. Sacala del texto.`;
  }
  const propia = variables.find((variable) => variable.clave === clave);
  if (!propia) return `La variable {${clave}} no existe. Creala o sacala del texto.`;
  if (propia.tipo === "enviar" && envio !== "manual") {
    return `«${propia.etiqueta}» se escribe al enviar, pero esta plantilla sale sola. Usá una variable con valor fijo o elegí «La mandás vos».`;
  }
  if (!propia.valor.trim()) return `Completá «${propia.etiqueta}».`;
  return null;
}

function problemaDeLlaves(texto: string): string | null {
  if (/[{}]/.test(texto.replace(VARIABLE, ""))) return "Sacá las llaves sueltas: sólo se usan para las variables.";
  if (/^[\s\p{P}]*\{/u.test(texto)) return "El texto no puede empezar con una variable.";
  if (terminaConVariable(texto)) return "El texto no puede terminar con una variable. Agregá unas palabras después.";
  if (/\}\s*\{/.test(texto)) return "Poné alguna palabra entre las dos variables que están juntas.";
  return null;
}

/** Copia de `terminaConVariable` en la API: sin regex, para evitar el backtracking. */
function terminaConVariable(texto: string): boolean {
  for (const caracter of [...texto].reverse()) {
    if (caracter === "}") return true;
    if (!/[\s\p{P}\p{S}]/u.test(caracter)) return false;
  }
  return false;
}

/** Cómo va a quedar la clave de una variable nueva. Copia de `claveDeEtiqueta` en la API. */
export function claveDeEtiqueta(etiqueta: string): string {
  return etiqueta
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, ""); // Los guiones bajos ya vienen de a uno: alcanza con uno por punta.
}

/** El primer nombre, si parece uno. Copia de `nombreParaPlantilla` en la API. */
export function nombreParaPlantilla(nombre: string | null): string {
  const primero = nombre?.trim().split(/\s+/)[0] ?? "";
  return /^\p{L}[\p{L}\p{M}'’-]{0,39}$/u.test(primero) ? primero : "cliente";
}

/**
 * El texto partido en tramos fijos y datos, para resaltar los datos. Con un
 * Map y no un objeto: una variable del dueño puede llamarse como cualquier cosa.
 */
/** `posicion`: dónde empieza la parte en el texto original; sirve de key estable. */
export function partesDe(
  texto: string,
  valores: ReadonlyMap<string, string>,
): { texto: string; dato: boolean; posicion: number }[] {
  const partes: { texto: string; dato: boolean; posicion: number }[] = [];
  let posicion = 0;
  for (const parte of texto.split(/(\{\w+\})/)) {
    if (parte !== "") {
      const valor = /^\{\w+\}$/.test(parte) ? valores.get(parte.slice(1, -1)) : undefined;
      partes.push(valor === undefined ? { texto: parte, dato: false, posicion } : { texto: valor, dato: true, posicion });
    }
    posicion += parte.length;
  }
  return partes;
}

/** Con qué se ve cada variable en la vista previa del editor. */
export function valoresDeEjemplo(negocio: string, variables: VariablePropia[]): Map<string, string> {
  return new Map([
    ...variables.map(({ clave, etiqueta, valor }): [string, string] => [clave, valor.trim() || `[${etiqueta}]`]),
    ...VARIABLES_TRATO.map(({ clave, ejemplo }): [string, string] => [clave, clave === "negocio" ? negocio : ejemplo]),
  ]);
}

// --- API ------------------------------------------------------------------------------

const RUTA = "/whatsapp/plantillas";

function poner<T>(ruta: string, cuerpo: unknown): Promise<T> {
  return apiFetch(ruta, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  }).then((res) => respuestaJson<T>(res));
}

function borrar(ruta: string): Promise<void> {
  return apiFetch(ruta, { method: "DELETE" }).then((res) => (res.ok ? undefined : respuestaJson<undefined>(res)));
}

export function obtenerPlantillas(): Promise<ConfiguracionPlantillas> {
  return apiFetch(RUTA).then((res) => respuestaJson<ConfiguracionPlantillas>(res));
}

export function crearPlantilla({ nombre, envio, texto }: DatosPlantilla): Promise<Plantilla> {
  return postarJson(RUTA, { nombre, envio, texto });
}

export function guardarPlantilla({ id, nombre, envio, texto }: DatosPlantilla & { id: string }): Promise<Plantilla> {
  return poner(`${RUTA}/${encodeURIComponent(id)}`, { nombre, envio, texto });
}

export function eliminarPlantilla(id: string): Promise<void> {
  return borrar(`${RUTA}/${encodeURIComponent(id)}`);
}

export function mandarARevision(id: string): Promise<Plantilla> {
  return postarJson(`${RUTA}/${encodeURIComponent(id)}/revision`, {});
}

/** Sólo las de Trato: guarda el cambio como una propia nueva y la de Trato deja de usarse. */
export function personalizarPlantilla(
  id: string,
  { nombre, envio, texto }: DatosPlantilla,
): Promise<{ plantilla: Plantilla } & Activas> {
  return postarJson(`${RUTA}/${encodeURIComponent(id)}/personalizar`, { nombre, envio, texto });
}

/** Sólo las de Trato: dejar de usarla o volver a usarla. */
export function descartarPlantilla(id: string, descartada: boolean): Promise<{ descartada: boolean } & Activas> {
  return poner(`${RUTA}/${encodeURIComponent(id)}/descartada`, { descartada });
}

export function activarPlantilla(id: string, activa: boolean): Promise<Activas> {
  return poner(`${RUTA}/${encodeURIComponent(id)}/activa`, { activa });
}

export function crearVariable(variable: Omit<VariablePropia, "clave">): Promise<VariablePropia> {
  return postarJson(`${RUTA}/variables`, variable);
}

export function cambiarVariable(clave: string, valor: string): Promise<VariablePropia> {
  return poner(`${RUTA}/variables/${encodeURIComponent(clave)}`, { valor });
}

export function eliminarVariable(clave: string): Promise<void> {
  return borrar(`${RUTA}/variables/${encodeURIComponent(clave)}`);
}

/** `clave` evita mandarla dos veces si se reintenta: la misma para el mismo envío. */
export function enviarPlantilla(
  chatId: string,
  envio: { plantillaId: string; valores: Record<string, string>; clave: string },
): Promise<MensajeChat> {
  return postarJson(`/chats/${encodeURIComponent(chatId)}/plantillas`, envio);
}
