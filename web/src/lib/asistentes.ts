import { apiFetch } from "./api";
import { ErrorDeApi } from "./productos";

/** Espejo de api/src/agents/asistentes.rules.ts: los asistentes que puede tener una cuenta, en el orden en que se muestran. */
export const ASISTENTES = ["ventas", "soporte", "agenda"] as const;
export type Asistente = (typeof ASISTENTES)[number];

export const NOMBRE_ASISTENTE: Record<Asistente, string> = { ventas: "Ventas", soporte: "Soporte", agenda: "Calendario" };

export type EstadoAsistente = {
  id: Asistente;
  activo: boolean;
  /** Lo que le falta cargar para poder atender. */
  falta: "productos" | "reuniones" | "tickets" | null;
  /** Las respuestas de Preguntas que lo eligen. */
  respuestas: string[];
};

export type PanelAsistentes = { asistentes: EstadoAsistente[]; porDefecto: Asistente };

type ConAsistentes = { asistentes: Asistente[] } | null | undefined;

/** Si la cuenta tiene prendido ese asistente: define qué pantallas ve. */
export function tiene(user: ConAsistentes, asistente: Asistente): boolean {
  return user?.asistentes.includes(asistente) ?? false;
}

/** Agenda es de quien da turnos, y de quien todavía no hizo el onboarding: puede conectar su calendario antes. */
export function usaAgenda(user: ConAsistentes): boolean {
  return tiene(user, "agenda") || (user?.asistentes.length ?? 0) === 0;
}

/** Rendimiento es de quien vende (los chats y productos) o tiene Soporte (los tickets). */
export function usaRendimiento(user: ConAsistentes): boolean {
  return tiene(user, "ventas") || tiene(user, "soporte");
}

/** Preguntas es de quien vende, y de quien tiene varios asistentes: ahí se elige cuál atiende. */
export function usaPreguntas(user: ConAsistentes): boolean {
  return tiene(user, "ventas") || (user?.asistentes.length ?? 0) > 1;
}

/** Conectar ChatGPT o Claude: hay algo que configurar por ahí si vende o tiene Soporte. */
export function puedeConectarIA(user: ConAsistentes): boolean {
  return tiene(user, "ventas") || tiene(user, "soporte");
}

async function leerPanel(res: Response): Promise<PanelAsistentes> {
  if (!res.ok) {
    const cuerpo = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
    const mensaje = Array.isArray(cuerpo?.message) ? cuerpo.message[0] : cuerpo?.message;
    throw new ErrorDeApi(res.status < 500 && mensaje ? mensaje : "No pudimos guardar los cambios. Probá de nuevo.");
  }
  return (await res.json()) as PanelAsistentes;
}

export async function obtenerAsistentes(): Promise<PanelAsistentes> {
  return leerPanel(await apiFetch("/agents/me/asistentes"));
}

export async function guardarAsistentes(asistentes: Asistente[], porDefecto: Asistente): Promise<PanelAsistentes> {
  return leerPanel(
    await apiFetch("/agents/me/asistentes", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ asistentes, porDefecto }),
    }),
  );
}
