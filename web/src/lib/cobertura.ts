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

/** Una zona dibujada o un radio desde un punto. Gana sobre el barrio donde está. */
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
export const RADIO_MAX_METROS = 10_000;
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

/**
 * Los 48 barrios de la Ciudad (ids de Georef). Sus contornos los da la API
 * (GET /cobertura/barrios) para dibujar el mapa.
 */
export const BARRIOS_CABA: ReadonlyArray<{ id: string; nombre: string }> = [
  { id: "0208401002", nombre: "Saavedra" },
  { id: "0209101003", nombre: "Núñez" },
  { id: "0208401003", nombre: "Villa Pueyrredón" },
  { id: "0208401004", nombre: "Villa Urquiza" },
  { id: "0208401001", nombre: "Coghlan" },
  { id: "0209101001", nombre: "Belgrano" },
  { id: "0207001006", nombre: "Villa Real" },
  { id: "0207701002", nombre: "Villa Devoto" },
  { id: "0210501001", nombre: "Agronomía" },
  { id: "0210501003", nombre: "Parque Chas" },
  { id: "0210501006", nombre: "Villa Ortúzar" },
  { id: "0209101002", nombre: "Colegiales" },
  { id: "0207001004", nombre: "Versalles" },
  { id: "0207701001", nombre: "Villa del Parque" },
  { id: "0210501004", nombre: "Paternal" },
  { id: "0210501002", nombre: "Chacarita" },
  { id: "0210501005", nombre: "Villa Crespo" },
  { id: "0209801001", nombre: "Palermo" },
  { id: "0201401001", nombre: "Recoleta" },
  { id: "0200701004", nombre: "Retiro" },
  { id: "0207001005", nombre: "Villa Luro" },
  { id: "0207001002", nombre: "Monte Castro" },
  { id: "0207701004", nombre: "Villa Santa Rita" },
  { id: "0207701003", nombre: "Villa General Mitre" },
  { id: "0204201001", nombre: "Caballito" },
  { id: "0203501001", nombre: "Almagro" },
  { id: "0202101001", nombre: "Balvanera" },
  { id: "0200701005", nombre: "San Nicolás" },
  { id: "0206301001", nombre: "Liniers" },
  { id: "0207001003", nombre: "Vélez Sarsfield" },
  { id: "0207001001", nombre: "Floresta" },
  { id: "0204901001", nombre: "Flores" },
  { id: "0204901002", nombre: "Parque Chacabuco" },
  { id: "0203501002", nombre: "Boedo" },
  { id: "0202101002", nombre: "San Cristóbal" },
  { id: "0200701002", nombre: "Monserrat" },
  { id: "0206301002", nombre: "Mataderos" },
  { id: "0206301003", nombre: "Parque Avellaneda" },
  { id: "0202801004", nombre: "Parque Patricios" },
  { id: "0200701001", nombre: "Constitución" },
  { id: "0200701006", nombre: "San Telmo" },
  { id: "0200701003", nombre: "Puerto Madero" },
  { id: "0205601002", nombre: "Villa Riachuelo" },
  { id: "0205601001", nombre: "Villa Lugano" },
  { id: "0205601003", nombre: "Villa Soldati" },
  { id: "0202801003", nombre: "Nueva Pompeya" },
  { id: "0202801001", nombre: "Barracas" },
  { id: "0202801002", nombre: "La Boca" },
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

export function obtenerBarrios() {
  return apiFetch("/cobertura/barrios").then((res) => json<BarrioMapa[]>(res));
}

/** Ubica una dirección o una esquina de la Ciudad con Georef (a través de la API). */
export function buscarDirecciones(q: string) {
  return apiFetch(`/cobertura/direcciones?q=${encodeURIComponent(q)}`).then((res) => json<DireccionEncontrada[]>(res));
}
