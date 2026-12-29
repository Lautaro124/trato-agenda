import { usaPreguntas, usaRendimiento, type Asistente } from "./asistentes";

/**
 * Copia de api/src/equipo/permisos.ts: las secciones que el dueño le abre a
 * su equipo y los roles de Trato. Mantenerlas sincronizadas. La web sólo usa
 * esto para mostrar y redirigir: la API vuelve a chequear cada request.
 */
export const SECCIONES = ["chats", "agenda", "ventas", "rendimiento", "catalogo", "soporte", "asistente"] as const;
export type SeccionEquipo = (typeof SECCIONES)[number];
export type NivelAcceso = "ver" | "editar";
export type Permisos = Partial<Record<SeccionEquipo, NivelAcceso>>;

export const ROLES = {
  administracion: "Administración",
  ventas: "Ventas",
  atencion: "Atención",
} as const;
export type RolEquipo = keyof typeof ROLES;
export const CLAVES_ROL = Object.keys(ROLES) as RolEquipo[];

export function nombreDeRol(rol: string): string {
  return (ROLES as Record<string, string>)[rol] ?? rol;
}

/** Cómo se llama y qué abre cada sección, según los asistentes prendidos de la cuenta. */
export function seccionesVisibles(asistentes: Asistente[]): Array<{ clave: SeccionEquipo; nombre: string; detalle: string }> {
  const todas: Array<{ clave: SeccionEquipo; nombre: string; detalle: string; solo?: Asistente }> = [
    { clave: "chats", nombre: "Chats", detalle: "Inicio: las conversaciones, tomar un chat y etiquetas." },
    { clave: "agenda", nombre: "Agenda", detalle: "Calendario y tipos de reunión.", solo: "agenda" },
    { clave: "ventas", nombre: "Tratos", detalle: "Los pedidos y su estado.", solo: "ventas" },
    { clave: "rendimiento", nombre: "Rendimiento", detalle: "Conversión y etapas de los chats, y los tickets de soporte." },
    {
      clave: "catalogo",
      nombre: "Productos",
      detalle: "Catálogo, promociones y cuotas, preguntas, recomendaciones, envíos y anuncios.",
      solo: "ventas",
    },
    { clave: "soporte", nombre: "Soporte", detalle: "Los tickets de tus clientes y qué se pide en cada uno.", solo: "soporte" },
    { clave: "asistente", nombre: "Tus asistentes", detalle: "Cuáles atienden, cómo responden, mensajes para retomar y el banco de pruebas." },
  ];
  return todas
    .filter((s) => s.clave !== "rendimiento" || asistentes.length === 0 || usaRendimiento({ asistentes }))
    .filter((s) => !s.solo || asistentes.length === 0 || asistentes.includes(s.solo) || (s.clave === "catalogo" && usaPreguntas({ asistentes })))
    .map(({ solo, ...s }) => (solo === "ventas" && s.clave === "catalogo" && !asistentes.includes("ventas") ? { ...s, nombre: "Preguntas", detalle: "Lo que se le pregunta al cliente para elegir quién lo atiende." } : s));
}

/** A qué sección pertenece una ruta del panel. null: es sólo del dueño. */
export function seccionDeRuta(pathname: string): SeccionEquipo | null {
  const primera = pathname.split("/")[1] ?? "";
  switch (primera) {
    case "inicio":
    case "chats":
      return "chats";
    case "calendario":
    case "reuniones":
      return "agenda";
    case "ventas":
      return "ventas";
    case "rendimiento":
      return "rendimiento";
    case "productos":
    case "promociones":
    case "preguntas":
    case "recomendaciones":
    case "envios":
    case "cobertura":
    case "retencion":
    case "anuncios":
      return "catalogo";
    case "soporte":
      return "soporte";
    case "asistentes":
    case "asistente":
    case "plantillas":
      return "asistente";
    default:
      return null;
  }
}

type ConMiembro = { miembro: { permisos: Permisos } | null };

/** El dueño ve todo; un miembro, lo que su rol tenga en "ver" o "editar". */
export function puedeVer(user: ConMiembro, seccion: SeccionEquipo | null): boolean {
  if (!user.miembro) return true;
  return seccion !== null && user.miembro.permisos[seccion] !== undefined;
}

/**
 * Rutas del panel que no son de ninguna sección y ve cualquiera, dueño o
 * equipo. Sólo de la web: la API no tiene nada que chequear ahí.
 */
const RUTAS_DE_TODOS = new Set(["ayuda"]);

/** Si puede abrir esa ruta del panel: las de todos, o las de su sección. */
export function puedeVerRuta(user: ConMiembro, pathname: string): boolean {
  return RUTAS_DE_TODOS.has(pathname.split("/")[1] ?? "") || puedeVer(user, seccionDeRuta(pathname));
}

/** Si la sección es de sólo lectura para este miembro (para avisarle en la pantalla). */
export function soloLectura(user: ConMiembro, seccion: SeccionEquipo | null): boolean {
  return !!user.miembro && seccion !== null && user.miembro.permisos[seccion] === "ver";
}

const INICIO_DE: Record<SeccionEquipo, string> = {
  chats: "/inicio",
  agenda: "/calendario",
  ventas: "/ventas",
  rendimiento: "/rendimiento",
  catalogo: "/productos",
  soporte: "/soporte",
  asistente: "/asistente",
};

/** A dónde mandar a un miembro que entra a algo que no ve: la primera sección que tiene. */
export function primerDestino(user: ConMiembro & { asistentes: Asistente[] }): string {
  if (!user.miembro || user.asistentes.length === 0) return user.miembro ? "/sin-acceso" : "/inicio";
  const seccion = seccionesVisibles(user.asistentes).find((s) => user.miembro?.permisos[s.clave]);
  return seccion ? INICIO_DE[seccion.clave] : "/sin-acceso";
}
