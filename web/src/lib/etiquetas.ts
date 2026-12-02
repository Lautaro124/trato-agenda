import { apiFetch } from "./api";
import { ErrorDeApi } from "./productos";

/**
 * Etiquetas manuales de chats, como las de WhatsApp Business: las arma el
 * dueño y las pone en cada chat. Copia de api/src/chats/etiquetas.rules.ts:
 * mantener sincronizado.
 */
export const COLORES_ETIQUETA = [
  "coral",
  "ambar",
  "verde",
  "turquesa",
  "azul",
  "violeta",
  "rosa",
  "rojo",
  "marron",
  "gris",
] as const;
export type ColorEtiqueta = (typeof COLORES_ETIQUETA)[number];

export const MAX_ETIQUETAS = 20;
export const LARGO_MAX_NOMBRE_ETIQUETA = 30;
export const LARGO_MAX_DESCRIPCION_ETIQUETA = 200;

export type EtiquetaChat = {
  id: string;
  nombre: string;
  descripcion: string | null;
  color: ColorEtiqueta;
  /** Cuántos chats la tienen. */
  chats: number;
};

export type DatosEtiqueta = { nombre: string; descripcion: string | null; color: ColorEtiqueta };

/** Nombre del color para lectores de pantalla y la paleta. */
export const NOMBRE_COLOR: Record<ColorEtiqueta, string> = {
  coral: "Coral",
  ambar: "Ámbar",
  verde: "Verde",
  turquesa: "Turquesa",
  azul: "Azul",
  violeta: "Violeta",
  rosa: "Rosa",
  rojo: "Rojo",
  marron: "Marrón",
  gris: "Gris",
};

/** Clases literales para que Tailwind las genere. */
export const FONDO_COLOR: Record<ColorEtiqueta, string> = {
  coral: "bg-[var(--color-primitive-etiqueta-coral)]",
  ambar: "bg-[var(--color-primitive-etiqueta-ambar)]",
  verde: "bg-[var(--color-primitive-etiqueta-verde)]",
  turquesa: "bg-[var(--color-primitive-etiqueta-turquesa)]",
  azul: "bg-[var(--color-primitive-etiqueta-azul)]",
  violeta: "bg-[var(--color-primitive-etiqueta-violeta)]",
  rosa: "bg-[var(--color-primitive-etiqueta-rosa)]",
  rojo: "bg-[var(--color-primitive-etiqueta-rojo)]",
  marron: "bg-[var(--color-primitive-etiqueta-marron)]",
  gris: "bg-[var(--color-primitive-etiqueta-gris)]",
};

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const cuerpo = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
    const mensaje = Array.isArray(cuerpo?.message) ? cuerpo.message[0] : cuerpo?.message;
    throw new ErrorDeApi(res.status < 500 && mensaje ? mensaje : "No pudimos completar la operación.");
  }
  return (await res.json()) as T;
}

function enviar<T>(ruta: string, metodo: "POST" | "PATCH" | "PUT", cuerpo: unknown): Promise<T> {
  return apiFetch(ruta, {
    method: metodo,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  }).then((res) => json<T>(res));
}

export function listarEtiquetas(): Promise<EtiquetaChat[]> {
  return apiFetch("/etiquetas").then((res) => json<EtiquetaChat[]>(res));
}

export function crearEtiqueta(datos: DatosEtiqueta): Promise<EtiquetaChat> {
  return enviar("/etiquetas", "POST", datos);
}

export function editarEtiqueta(id: string, datos: DatosEtiqueta): Promise<EtiquetaChat> {
  return enviar(`/etiquetas/${encodeURIComponent(id)}`, "PATCH", datos);
}

export async function borrarEtiqueta(id: string): Promise<void> {
  const res = await apiFetch(`/etiquetas/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res.ok) await json(res);
}
