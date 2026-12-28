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

export type Cobertura = {
  sinMarcar: AccionSinMarcar;
  proximamenteDesde: string | null;
  lugares: Lugar[];
};

/** Igual que claveDeCobertura en la API: un lugar se marca una sola vez. */
export function claveDeLugar(l: Pick<Lugar, "nivel" | "provinciaId" | "localidadId" | "cp">): string {
  if (l.nivel === "provincia") return `provincia:${l.provinciaId}`;
  if (l.nivel === "localidad") return `localidad:${l.localidadId}`;
  return `cp:${l.cp}`;
}

export const CABA = "02";

/**
 * Los 48 barrios de la Ciudad (ids de Georef) en un esquema de 8 columnas, de
 * oeste a este y de norte a sur. No es a escala: alcanza para encontrarlos.
 */
export const BARRIOS_CABA: ReadonlyArray<{ id: string; nombre: string; fila: number; columna: number }> = [
  { id: "0208401002", nombre: "Saavedra", fila: 1, columna: 4 },
  { id: "0209101003", nombre: "Núñez", fila: 1, columna: 5 },
  { id: "0208401003", nombre: "Villa Pueyrredón", fila: 2, columna: 2 },
  { id: "0208401004", nombre: "Villa Urquiza", fila: 2, columna: 3 },
  { id: "0208401001", nombre: "Coghlan", fila: 2, columna: 4 },
  { id: "0209101001", nombre: "Belgrano", fila: 2, columna: 5 },
  { id: "0207001006", nombre: "Villa Real", fila: 3, columna: 1 },
  { id: "0207701002", nombre: "Villa Devoto", fila: 3, columna: 2 },
  { id: "0210501001", nombre: "Agronomía", fila: 3, columna: 3 },
  { id: "0210501003", nombre: "Parque Chas", fila: 3, columna: 4 },
  { id: "0210501006", nombre: "Villa Ortúzar", fila: 3, columna: 5 },
  { id: "0209101002", nombre: "Colegiales", fila: 3, columna: 6 },
  { id: "0207001004", nombre: "Versalles", fila: 4, columna: 1 },
  { id: "0207701001", nombre: "Villa del Parque", fila: 4, columna: 2 },
  { id: "0210501004", nombre: "Paternal", fila: 4, columna: 3 },
  { id: "0210501002", nombre: "Chacarita", fila: 4, columna: 4 },
  { id: "0210501005", nombre: "Villa Crespo", fila: 4, columna: 5 },
  { id: "0209801001", nombre: "Palermo", fila: 4, columna: 6 },
  { id: "0201401001", nombre: "Recoleta", fila: 4, columna: 7 },
  { id: "0200701004", nombre: "Retiro", fila: 4, columna: 8 },
  { id: "0207001005", nombre: "Villa Luro", fila: 5, columna: 1 },
  { id: "0207001002", nombre: "Monte Castro", fila: 5, columna: 2 },
  { id: "0207701004", nombre: "Villa Santa Rita", fila: 5, columna: 3 },
  { id: "0207701003", nombre: "Villa General Mitre", fila: 5, columna: 4 },
  { id: "0204201001", nombre: "Caballito", fila: 5, columna: 5 },
  { id: "0203501001", nombre: "Almagro", fila: 5, columna: 6 },
  { id: "0202101001", nombre: "Balvanera", fila: 5, columna: 7 },
  { id: "0200701005", nombre: "San Nicolás", fila: 5, columna: 8 },
  { id: "0206301001", nombre: "Liniers", fila: 6, columna: 1 },
  { id: "0207001003", nombre: "Vélez Sarsfield", fila: 6, columna: 2 },
  { id: "0207001001", nombre: "Floresta", fila: 6, columna: 3 },
  { id: "0204901001", nombre: "Flores", fila: 6, columna: 4 },
  { id: "0204901002", nombre: "Parque Chacabuco", fila: 6, columna: 5 },
  { id: "0203501002", nombre: "Boedo", fila: 6, columna: 6 },
  { id: "0202101002", nombre: "San Cristóbal", fila: 6, columna: 7 },
  { id: "0200701002", nombre: "Monserrat", fila: 6, columna: 8 },
  { id: "0206301002", nombre: "Mataderos", fila: 7, columna: 1 },
  { id: "0206301003", nombre: "Parque Avellaneda", fila: 7, columna: 2 },
  { id: "0202801004", nombre: "Parque Patricios", fila: 7, columna: 5 },
  { id: "0200701001", nombre: "Constitución", fila: 7, columna: 6 },
  { id: "0200701006", nombre: "San Telmo", fila: 7, columna: 7 },
  { id: "0200701003", nombre: "Puerto Madero", fila: 7, columna: 8 },
  { id: "0205601002", nombre: "Villa Riachuelo", fila: 8, columna: 1 },
  { id: "0205601001", nombre: "Villa Lugano", fila: 8, columna: 2 },
  { id: "0205601003", nombre: "Villa Soldati", fila: 8, columna: 3 },
  { id: "0202801003", nombre: "Nueva Pompeya", fila: 8, columna: 4 },
  { id: "0202801001", nombre: "Barracas", fila: 8, columna: 5 },
  { id: "0202801002", nombre: "La Boca", fila: 8, columna: 6 },
];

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
