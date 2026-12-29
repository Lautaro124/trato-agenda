import { tiene, type Asistente } from "./asistentes";
import { puedeVer, type SeccionEquipo } from "./equipo";
import guiasJson from "./ayuda-guias.json";
import type { Usuario } from "./session";

/**
 * Contenido del centro de ayuda. Las guías describen lo que muestran las
 * pantallas: si cambia un flujo, un texto o una regla que se cita acá,
 * actualizar la guía en el mismo cambio.
 */

export type ClaveTema =
  | "primeros-pasos"
  | "whatsapp"
  | "chats"
  | "asistente"
  | "agenda"
  | "productos"
  | "resultados"
  | "cuenta";

export type Tema = { clave: ClaveTema; nombre: string; detalle: string };

export type Bloque =
  | { tipo: "parrafo"; texto: string }
  | { tipo: "subtitulo"; texto: string }
  | { tipo: "pasos"; items: string[] }
  | { tipo: "lista"; items: string[] }
  | { tipo: "dato"; texto: string };

/**
 * Quién ve una guía: "todos", sólo el dueño (plan, WhatsApp, cuenta y equipo
 * no se le abren al equipo) o quien tenga esa sección en su rol.
 */
type Acceso = "todos" | "duenio" | SeccionEquipo;

export type Guia = {
  slug: string;
  tema: ClaveTema;
  titulo: string;
  resumen: string;
  minutos: number;
  acceso: Acceso;
  /** Sólo para cuentas con ese asistente prendido. */
  para?: Asistente;
  bloques: Bloque[];
};

const TEMAS: Array<Tema & { para?: Asistente }> = [
  { clave: "primeros-pasos", nombre: "Primeros pasos", detalle: "Dónde está cada cosa y cómo saber si tu asistente atiende." },
  { clave: "whatsapp", nombre: "WhatsApp", detalle: "Conectar tu número y elegir en qué horario atiende el asistente." },
  { clave: "chats", nombre: "Chats", detalle: "Quién contesta cada chat, cómo tomarlo y tus etiquetas." },
  { clave: "asistente", nombre: "Tus asistentes", detalle: "Cuáles atienden, qué dicen, los tickets y los mensajes para retomar." },
  { clave: "agenda", nombre: "Agenda", detalle: "Tu calendario y los tipos de reunión que ofrece el asistente.", para: "agenda" },
  {
    clave: "productos",
    nombre: "Productos",
    detalle: "Catálogo, cuotas, preguntas, recomendaciones, envíos y anuncios.",
    para: "ventas",
  },
  { clave: "resultados", nombre: "Resultados", detalle: "Tus tratos y cómo les va a tus productos en los chats.", para: "ventas" },
  { clave: "cuenta", nombre: "Plan, cuenta y equipo", detalle: "Tu plan, los pagos y las personas que trabajan con vos." },
];

/**
 * Las guías viven en un JSON: son contenido, no código. El tipo lo fija este
 * módulo; al sumar una guía, respetar los campos de `Guia`.
 */
const GUIAS = guiasJson as Guia[];

/** Antes del onboarding no hay asistentes: se muestra todo. */
function corresponde(user: Usuario, para: Asistente | undefined): boolean {
  return !para || user.asistentes.length === 0 || tiene(user, para);
}

function aplica(user: Usuario, g: Guia): boolean {
  if (!corresponde(user, g.para)) return false;
  if (g.acceso === "todos") return true;
  if (g.acceso === "duenio") return !user.miembro;
  return puedeVer(user, g.acceso);
}

/** Las guías que le sirven a esta persona: su tipo de asistente, su WhatsApp y lo que su rol puede abrir. */
export function guiasPara(user: Usuario): Guia[] {
  return GUIAS.filter((g) => aplica(user, g));
}

/** Los temas que tienen al menos una guía para esta persona, con cuántas. */
export function temasPara(user: Usuario, guias: Guia[]): Array<Tema & { cantidad: number }> {
  return TEMAS.filter((t) => corresponde(user, t.para))
    .map(({ clave, nombre, detalle }) => ({ clave, nombre, detalle, cantidad: guias.filter((g) => g.tema === clave).length }))
    .filter((t) => t.cantidad > 0);
}

export function nombreDeTema(clave: ClaveTema): string {
  return TEMAS.find((t) => t.clave === clave)?.nombre ?? "";
}

/** Para buscar sin que importen mayúsculas ni tildes: «envio» encuentra «Envíos». */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

export function textoDe(g: Guia): string {
  const partes = g.bloques.flatMap((b) => ("texto" in b ? [b.texto] : b.items));
  return normalizar([g.titulo, g.resumen, ...partes].join(" "));
}
