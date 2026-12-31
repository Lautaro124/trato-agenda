import type { EstadoCobertura, Lugar, Punto } from "@/lib/cobertura";

/*
 * Los datos del mapa de cobertura: provincias, y por provincia sus partidos
 * (o departamentos) y localidades. Son archivos estáticos de web/public/mapa,
 * generados con scripts/generar-mapa-argentina.mjs (IGN y Georef). El id de un
 * partido son los cinco primeros dígitos del de sus localidades.
 */

export type Caja = readonly [oeste: number, sur: number, este: number, norte: number];
type Anillos = Punto[][];
type Multipoligono = { type: "MultiPolygon"; coordinates: Anillos[] };

export type ProvinciaMapa = { id: string; nombre: string; caja: Caja; geometry: Multipoligono };
export type PartidoMapa = { id: string; nombre: string; geometry: Multipoligono };
export type LocalidadMapa = { id: string; nombre: string; partidoId: string; partido: string; punto: Punto };
export type DetalleProvincia = { partidos: PartidoMapa[]; localidades: LocalidadMapa[] };

/** Lo que se ve de un lugar con varias cosas adentro: un estado si todo responde igual, «parcial» si no. */
export type EstadoMapa = EstadoCobertura | "parcial";

/** El mapa con calles (Protomaps). Sin él se ven sólo los contornos. */
export const URL_MAPA_CALLES = process.env.NEXT_PUBLIC_MAPA_PMTILES_URL ?? "";

type Coleccion<P, G> = { features: Array<{ properties: P; geometry: G }> };

let provincias: Promise<ProvinciaMapa[]> | null = null;
const detalles = new Map<string, Promise<DetalleProvincia>>();

async function leer<T>(ruta: string): Promise<T> {
  const res = await fetch(ruta);
  if (!res.ok) throw new Error(`No se pudo leer ${ruta}`);
  return (await res.json()) as T;
}

export function cargarProvincias(): Promise<ProvinciaMapa[]> {
  provincias ??= leer<Coleccion<{ id: string; nombre: string; caja: Caja }, Multipoligono>>("/mapa/provincias.json")
    .then((c) =>
      c.features
        .map((f) => ({ ...f.properties, geometry: f.geometry }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
    )
    .catch((error: unknown) => {
      provincias = null;
      throw error;
    });
  return provincias;
}

type PropiedadesDetalle =
  | { tipo: "departamento"; id: string; nombre: string }
  | { tipo: "localidad"; id: string; nombre: string; departamentoId: string; departamento: string };

export function cargarDetalle(provinciaId: string): Promise<DetalleProvincia> {
  const ya = detalles.get(provinciaId);
  if (ya) return ya;
  const promesa = leer<Coleccion<PropiedadesDetalle, Multipoligono | { type: "Point"; coordinates: Punto }>>(
    `/mapa/provincia-${encodeURIComponent(provinciaId)}.json`,
  )
    .then((c) => {
      const partidos: PartidoMapa[] = [];
      const localidades: LocalidadMapa[] = [];
      for (const f of c.features) {
        const p = f.properties;
        if (p.tipo === "departamento" && f.geometry.type === "MultiPolygon") {
          partidos.push({ id: p.id, nombre: p.nombre, geometry: f.geometry });
        } else if (p.tipo === "localidad" && f.geometry.type === "Point") {
          localidades.push({ id: p.id, nombre: p.nombre, partidoId: p.departamentoId, partido: p.departamento, punto: f.geometry.coordinates });
        }
      }
      partidos.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
      localidades.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
      return { partidos, localidades };
    })
    .catch((error: unknown) => {
      detalles.delete(provinciaId);
      throw error;
    });
  detalles.set(provinciaId, promesa);
  return promesa;
}

/** La caja de un contorno, para llevar el mapa hasta él. */
export function cajaDe(geometry: { coordinates: Anillos[] }): Caja {
  let [oeste, sur, este, norte] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const anillos of geometry.coordinates)
    for (const [lon, lat] of anillos[0] ?? []) {
      oeste = Math.min(oeste, lon);
      este = Math.max(este, lon);
      sur = Math.min(sur, lat);
      norte = Math.max(norte, lat);
    }
  return [oeste, sur, este, norte];
}

function dentroDeAnillo(p: Punto, anillo: readonly Punto[]): boolean {
  let dentro = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i];
    const [xj, yj] = anillo[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

/** La provincia donde cae un punto (para nombrar una zona), o null. */
export function provinciaEn(p: Punto, provincias: readonly ProvinciaMapa[]): ProvinciaMapa | null {
  return (
    provincias.find(
      ({ caja, geometry }) =>
        p[0] >= caja[0] &&
        p[0] <= caja[2] &&
        p[1] >= caja[1] &&
        p[1] <= caja[3] &&
        geometry.coordinates.some((anillos) => anillos[0] && dentroDeAnillo(p, anillos[0]) && !anillos.slice(1).some((h) => dentroDeAnillo(p, h))),
    ) ?? null
  );
}

/** Lo marcado, listo para pintar: por localidad (la suya o la de su provincia) y por provincia. */
export type Marcas = {
  provincia: ReadonlyMap<string, EstadoCobertura>;
  localidad: ReadonlyMap<string, EstadoCobertura>;
};

export function marcasDe(lugares: readonly Lugar[]): Marcas {
  const provincia = new Map<string, EstadoCobertura>();
  const localidad = new Map<string, EstadoCobertura>();
  for (const l of lugares) {
    if (l.nivel === "provincia") provincia.set(l.provinciaId, l.estado);
    else if (l.nivel === "localidad" && l.localidadId) localidad.set(l.localidadId, l.estado);
  }
  return { provincia, localidad };
}

/**
 * El estado con el que responde el asistente por una localidad: el suyo, el
 * de la localidad censal que la contiene (Caseros, 0684001001, está en Tres de
 * Febrero, 06840010) o el de su provincia. Igual que estadoHeredado en
 * api/src/cobertura/cobertura.rules.ts: mantener los dos iguales.
 */
export function estadoDeLocalidad(m: Marcas, provinciaId: string, localidadId: string): EstadoCobertura | null {
  const censal = localidadId.length === 10 ? m.localidad.get(localidadId.slice(0, 8)) : undefined;
  return m.localidad.get(localidadId) ?? censal ?? m.provincia.get(provinciaId) ?? null;
}

/** Junta los estados: uno si todos coinciden, «parcial» si hay distintos o algunos sin marcar, null si nada. */
export function juntar(estados: ReadonlyArray<EstadoCobertura | null>): EstadoMapa | null {
  let primero: EstadoCobertura | null | undefined;
  for (const e of estados) {
    if (primero === undefined) primero = e;
    // Distintos: al menos uno está marcado.
    else if (e !== primero) return "parcial";
  }
  return primero ?? null;
}
