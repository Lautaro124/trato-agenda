import { apiFetch } from "./api";
import { ErrorDeApi } from "./productos";

/**
 * Los tickets del asistente de soporte. Espejo de api/src/soporte/soporte.rules.ts:
 * mantener sincronizados la forma, los datos y los topes. La API valida todo de
 * nuevo al guardar.
 */
export const MAX_TIPOS_TICKET = 20;
export const MAX_CASOS = 12;
export const MAX_DATOS_PROPIOS = 8;
export const LARGOS_SOPORTE = { nombre: 60, dice: 160, responde: 500, dato: 60 } as const;

export const AMBITOS_TICKET = [
  { id: "productos", titulo: "Productos" },
  { id: "suscripciones", titulo: "Suscripciones" },
  { id: "servicios", titulo: "Servicios" },
] as const;
export type AmbitoTicket = (typeof AMBITOS_TICKET)[number]["id"];

export const DATOS_TICKET = [
  { id: "pedido", titulo: "Número de pedido" },
  { id: "foto", titulo: "Foto del problema" },
  { id: "quePaso", titulo: "Qué pasó" },
  { id: "fechaCompra", titulo: "Fecha de compra" },
  { id: "nombre", titulo: "Nombre y apellido" },
  { id: "diaHorario", titulo: "Día y horario" },
] as const;
export type DatoTicket = (typeof DATOS_TICKET)[number]["id"];

export type CasoComun = { dice: string; responde: string };

export type TipoTicket = {
  id: string;
  nombre: string;
  ambitos: AmbitoTicket[];
  casos: CasoComun[];
  datos: DatoTicket[];
  otros: string[];
  alCompletar: "pasar" | "avisar";
};

export type EstadoTicket = "abierto" | "resuelto";

export type Ticket = {
  id: string;
  /** El chat del ticket: se abre en Inicio con `/inicio?chat=<id>`. */
  conversationId: string;
  tipo: string;
  /** El producto del problema, o null si no se reconoció ninguno. */
  producto: string | null;
  resumen: string;
  datos: Array<{ etiqueta: string; valor: string }>;
  estado: EstadoTicket;
  cliente: string;
  /** Si el chat lo contesta el asistente (true) o una persona (false). */
  atiendeAsistente: boolean;
  /** Quién escribió el último mensaje del chat, o null si no hay. */
  ultimoDe: "cliente" | "negocio" | null;
  creadoAt: string;
  resueltoAt: string | null;
};

async function exigirOk(res: Response): Promise<Response> {
  if (res.ok) return res;
  const cuerpo = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
  const mensaje = Array.isArray(cuerpo?.message) ? cuerpo.message[0] : cuerpo?.message;
  throw new ErrorDeApi(res.status < 500 && mensaje ? mensaje : "No pudimos completar la operación. Probá de nuevo.");
}

const enviar = (ruta: string, cuerpo: unknown) =>
  apiFetch(ruta, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) }).then(exigirOk);

export async function obtenerTipos(): Promise<TipoTicket[]> {
  const res = await exigirOk(await apiFetch("/soporte/tipos"));
  return ((await res.json()) as { tipos: TipoTicket[] }).tipos;
}

export async function guardarTipos(tipos: TipoTicket[]): Promise<TipoTicket[]> {
  const res = await enviar("/soporte/tipos", { tipos });
  return ((await res.json()) as { tipos: TipoTicket[] }).tipos;
}

export async function obtenerTickets(estado: EstadoTicket): Promise<{ tickets: Ticket[]; abiertos: number }> {
  const res = await exigirOk(await apiFetch(`/soporte/tickets?estado=${estado}`));
  return (await res.json()) as { tickets: Ticket[]; abiertos: number };
}

export async function cambiarEstadoTicket(id: string, estado: EstadoTicket): Promise<void> {
  await enviar(`/soporte/tickets/${encodeURIComponent(id)}/estado`, { estado });
}

/** Cómo se muestra el estado: en pantalla, «resuelto» es «Cerrado». */
export const TITULO_ESTADO: Record<EstadoTicket, string> = { abierto: "Abierto", resuelto: "Cerrado" };

export type StatusTicket = { titulo: string; tono: "warning" | "info" | "success" | "neutral" };

/** En qué anda el ticket: cerrado, o quién tiene que contestar en el chat. */
export function statusDe(ticket: Pick<Ticket, "estado" | "atiendeAsistente" | "ultimoDe">): StatusTicket {
  if (ticket.estado === "resuelto") return { titulo: "Resuelto", tono: "success" };
  if (ticket.ultimoDe === "cliente") {
    return ticket.atiendeAsistente ? { titulo: "El cliente espera respuesta", tono: "info" } : { titulo: "Esperando tu respuesta", tono: "warning" };
  }
  return { titulo: "Esperando al cliente", tono: "neutral" };
}

export function tipoNuevo(): TipoTicket {
  return {
    id: `t${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`,
    nombre: "",
    ambitos: ["productos"],
    casos: [],
    datos: ["quePaso"],
    otros: [],
    alCompletar: "pasar",
  };
}

const igualar = (texto: string) =>
  texto
    .trim()
    .replace(/\s+/g, " ")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** Si ese dato ya se le pide, sea de los de siempre o uno propio, sin mirar mayúsculas ni tildes. */
export function yaSePide(tipo: TipoTicket, dato: string): boolean {
  return [...DATOS_TICKET.map(({ titulo }) => titulo), ...tipo.otros].some((otro) => igualar(otro) === igualar(dato));
}

/** Valida en el navegador lo obvio; el resto lo dice la API. */
export function problemaDeTipo(tipo: TipoTicket): string | null {
  const nombre = tipo.nombre.trim();
  if (!nombre) return "Ponele un nombre al tipo de ticket.";
  if (tipo.ambitos.length === 0) return `Elegí para qué problemas es «${nombre}».`;
  if (tipo.casos.some(({ dice, responde }) => Boolean(dice.trim()) !== Boolean(responde.trim()))) {
    return `Completá los casos comunes de «${nombre}»: qué dice el cliente y qué le responde.`;
  }
  if (tipo.datos.length + tipo.otros.length === 0) return `Marcá al menos un dato para pedirle al cliente en «${nombre}».`;
  return null;
}
