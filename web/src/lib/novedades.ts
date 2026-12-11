import { apiFetch } from "./api";
import { cuerpoDeFoto, mensajeDeError } from "./imagenes";
import { ErrorDeApi } from "./productos";

/**
 * Panel de administrador de los emails de novedades. La API valida todo
 * (api/src/admin/novedades.rules.ts); acá se copian los límites para avisar
 * antes de guardar. Mantener sincronizados.
 */
export const LIMITES = {
  asunto: 120,
  preheader: 150,
  titulo: 120,
  intro: 1500,
  novedadTitulo: 120,
  novedadDescripcion: 2000,
  alt: 200,
  enlaceTexto: 60,
  botonTexto: 40,
  url: 500,
  novedades: 8,
} as const;

export type Novedad = {
  titulo: string;
  descripcion: string;
  imagen?: { url: string; alt: string };
  enlace?: { texto: string; url: string };
};

export type Contenido = {
  asunto: string;
  preheader: string;
  titulo: string;
  intro: string;
  novedades: Novedad[];
  boton?: { texto: string; url: string };
};

export type EstadoEdicion = "borrador" | "enviando" | "enviada" | "cancelada";

export type ResumenEdicion = {
  id: string;
  estado: EstadoEdicion;
  asunto: string;
  total: number;
  enviados: number;
  fallidos: number;
  envioIniciadoAt: string | null;
  envioTerminadoAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type DetalleEdicion = ResumenEdicion & { contenido: Contenido; faltantes: string[] };

export type VistaPrevia = { asunto: string; html: string; texto: string };

const BASE = "/admin/novedades";

/** Con el status: un 404 en la lista o en una edición quiere decir que no sos admin o que no existe. */
export class ErrorDeNovedades extends ErrorDeApi {
  constructor(
    mensaje: string,
    readonly status?: number,
  ) {
    super(mensaje);
  }
}

async function json<T>(res: Response, error: string): Promise<T> {
  if (!res.ok) {
    const cuerpo = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
    const mensaje = Array.isArray(cuerpo?.message) ? cuerpo.message[0] : cuerpo?.message;
    throw new ErrorDeNovedades(res.status < 500 && mensaje ? mensaje : error, res.status);
  }
  return (await res.json()) as T;
}

const conJson = (method: string, cuerpo?: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
});

export async function listarEdiciones(): Promise<ResumenEdicion[]> {
  const { ediciones } = await json<{ ediciones: ResumenEdicion[] }>(
    await apiFetch(BASE),
    "No pudimos cargar las ediciones.",
  );
  return ediciones;
}

export async function obtenerEdicion(id: string): Promise<DetalleEdicion> {
  return json(await apiFetch(`${BASE}/${encodeURIComponent(id)}`), "No pudimos cargar la edición.");
}

/** Vacía, o con el contenido de otra para duplicarla. */
export async function crearEdicion(contenido?: Contenido): Promise<DetalleEdicion> {
  return json(await apiFetch(BASE, conJson("POST", { contenido })), "No pudimos crear la edición.");
}

export async function guardarEdicion(id: string, contenido: Contenido): Promise<DetalleEdicion> {
  return json(
    await apiFetch(`${BASE}/${encodeURIComponent(id)}`, conJson("PUT", { contenido })),
    "No pudimos guardar el borrador.",
  );
}

export async function borrarEdicion(id: string): Promise<void> {
  const res = await apiFetch(`${BASE}/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res.ok) await json(res, "No pudimos borrar el borrador.");
}

export async function vistaPrevia(contenido: Contenido, signal?: AbortSignal): Promise<VistaPrevia> {
  return json(
    await apiFetch(`${BASE}/vista-previa`, { ...conJson("POST", { contenido }), signal }),
    "No pudimos armar la vista previa.",
  );
}

export async function contarDestinatarios(): Promise<number> {
  const { total } = await json<{ total: number }>(
    await apiFetch(`${BASE}/destinatarios`),
    "No pudimos contar los destinatarios.",
  );
  return total;
}

export async function mandarPrueba(id: string): Promise<void> {
  const res = await apiFetch(`${BASE}/${encodeURIComponent(id)}/prueba`, { method: "POST" });
  if (!res.ok) await json(res, "No pudimos mandar la prueba.");
}

export async function enviarATodos(id: string): Promise<DetalleEdicion> {
  return json(
    await apiFetch(`${BASE}/${encodeURIComponent(id)}/enviar`, { method: "POST" }),
    "No pudimos empezar el envío.",
  );
}

export async function cancelarEnvio(id: string): Promise<DetalleEdicion> {
  return json(
    await apiFetch(`${BASE}/${encodeURIComponent(id)}/cancelar`, { method: "POST" }),
    "No pudimos cancelar el envío.",
  );
}

/** Achica en el navegador y sube; devuelve la URL pública para el email. */
export async function subirCaptura(archivo: File): Promise<string> {
  const res = await apiFetch(`${BASE}/imagenes`, { method: "POST", body: await cuerpoDeFoto(archivo) });
  if (!res.ok) throw new ErrorDeApi(await mensajeDeError(res));
  return ((await res.json()) as { url: string }).url;
}

export function contenidoVacio(): Contenido {
  return { asunto: "", preheader: "", titulo: "", intro: "", novedades: [] };
}

export function novedadVacia(): Novedad {
  return { titulo: "", descripcion: "" };
}

export const ESTADOS: Record<EstadoEdicion, { texto: string; tono: "neutral" | "info" | "success" | "warning" }> = {
  borrador: { texto: "Borrador", tono: "neutral" },
  enviando: { texto: "Enviando", tono: "info" },
  enviada: { texto: "Enviada", tono: "success" },
  cancelada: { texto: "Cancelada", tono: "warning" },
};
