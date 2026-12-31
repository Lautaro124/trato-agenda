import { apiFetch } from "@/lib/api";
import type { Ubicacion } from "@/lib/envios";
import { ErrorDeApi } from "@/lib/productos";

/*
 * Cobertura de las cuentas de servicios: dónde atiende, dónde va a atender y
 * dónde no llega. Tipos y topes copiados de api/src/cobertura/cobertura.rules.ts:
 * si cambian allá, cambiarlos acá. La API valida siempre.
 */

export type EstadoCobertura = "atiende" | "proximamente" | "no_llega";
export type NivelCobertura = "provincia" | "localidad" | "cp";
export type AccionSinMarcar = "derivar" | "no_llega";

export const LARGO_MAX_PROXIMAMENTE = 40;

export type Lugar = {
  nivel: NivelCobertura;
  provinciaId: string;
  localidadId: string | null;
  cp: string | null;
  estado: EstadoCobertura;
  etiqueta: string;
};

/** [lon, lat], como GeoJSON. */
export type Punto = readonly [number, number];

export type FormaZona =
  | { tipo: "poligono"; puntos: readonly Punto[] }
  | { tipo: "radio"; centro: Punto; radioMetros: number };

/** Una zona dibujada o un radio desde un punto. Gana sobre el lugar donde está. */
export type Zona = {
  nombre: string;
  estado: EstadoCobertura;
  forma: FormaZona;
  /** La dirección de la base de un radio, si la escribiste. */
  base: string | null;
};

export const MAX_ZONAS = 30;
export const MAX_VERTICES = 80;
export const RADIO_MIN_METROS = 200;
export const RADIO_MAX_METROS = 50_000;
export const LARGO_MAX_NOMBRE_ZONA = 40;

export type Cobertura = {
  sinMarcar: AccionSinMarcar;
  proximamenteDesde: string | null;
  lugares: Lugar[];
  zonas: Zona[];
};

export type BarrioMapa = { id: string; nombre: string; comuna: number; anillos: Punto[][] };
export type DireccionEncontrada = { nomenclatura: string; punto: Punto };

/** Igual que claveDeCobertura en la API: un lugar se marca una sola vez. */
export function claveDeLugar(l: Pick<Lugar, "nivel" | "provinciaId" | "localidadId" | "cp">): string {
  if (l.nivel === "provincia") return `provincia:${l.provinciaId}`;
  if (l.nivel === "localidad") return `localidad:${l.localidadId}`;
  return `cp:${l.cp}`;
}

export const CABA = "02";

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const cuerpo = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
    const mensaje = Array.isArray(cuerpo?.message) ? cuerpo.message[0] : cuerpo?.message;
    throw new ErrorDeApi(res.status < 500 && mensaje ? mensaje : "No pudimos completar la operación.");
  }
  return (await res.json()) as T;
}

export function obtenerCobertura() {
  return apiFetch("/cobertura").then((res) => json<Cobertura>(res));
}

export function guardarCobertura(cobertura: Cobertura) {
  const cuerpo = {
    sinMarcar: cobertura.sinMarcar,
    proximamenteDesde: cobertura.proximamenteDesde?.trim() || null,
    lugares: cobertura.lugares.map(({ nivel, provinciaId, localidadId, cp, estado }) => ({ nivel, provinciaId, localidadId, cp, estado })),
    zonas: cobertura.zonas.map(({ nombre, estado, forma, base }) =>
      forma.tipo === "radio"
        ? { nombre, estado, tipo: "radio", centro: forma.centro, radioMetros: forma.radioMetros, base }
        : { nombre, estado, tipo: "poligono", puntos: forma.puntos, base: null },
    ),
  };
  return apiFetch("/cobertura", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  }).then((res) => json<Cobertura>(res));
}

export function buscarLugares(q: string) {
  return apiFetch(`/cobertura/ubicaciones?q=${encodeURIComponent(q)}`).then((res) => json<Ubicacion[]>(res));
}

/** Los contornos de los barrios de la Ciudad (los da la API: son los que usa el asistente). */
export function obtenerBarrios() {
  return apiFetch("/cobertura/barrios").then((res) => json<BarrioMapa[]>(res));
}

/** Ubica una dirección o una esquina con Georef (a través de la API), en la provincia elegida si hay. */
export function buscarDirecciones(q: string, provinciaId: string | null) {
  const provincia = provinciaId ? `&provincia=${encodeURIComponent(provinciaId)}` : "";
  return apiFetch(`/cobertura/direcciones?q=${encodeURIComponent(q)}${provincia}`).then((res) => json<DireccionEncontrada[]>(res));
}
