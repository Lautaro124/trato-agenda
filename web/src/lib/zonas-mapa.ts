import type { BarrioMapa, FormaZona, Punto } from "@/lib/cobertura";

/*
 * Proyección del mapa de la Ciudad y geometría para dibujarlo. Es la misma
 * proyección equirectangular que usa la API (api/src/cobertura/geo/zonas.ts):
 * a escala de una ciudad un círculo en metros es un círculo en el mapa.
 */

const LAT_REFERENCIA = -34.61;
const COS = Math.cos((LAT_REFERENCIA * Math.PI) / 180);
const METROS_POR_GRADO = 111_320;
/** Ancho del mapa en unidades del SVG. */
export const ANCHO = 1000;

export type Proyeccion = {
  ancho: number;
  alto: number;
  /** [lon, lat] → [x, y] del SVG. */
  aPlano: (p: Punto) => [number, number];
  /** [x, y] del SVG → [lon, lat]. */
  aGeo: (x: number, y: number) => Punto;
  /** Metros que mide una unidad del SVG. */
  metrosPorUnidad: number;
};

export function proyeccionDe(barrios: readonly BarrioMapa[]): Proyeccion {
  let oeste = Infinity;
  let este = -Infinity;
  let sur = Infinity;
  let norte = -Infinity;
  for (const b of barrios)
    for (const [lon, lat] of b.anillos[0] ?? []) {
      oeste = Math.min(oeste, lon);
      este = Math.max(este, lon);
      sur = Math.min(sur, lat);
      norte = Math.max(norte, lat);
    }
  const margen = 0.004;
  oeste -= margen;
  este += margen;
  sur -= margen;
  norte += margen;
  const anchoGeo = (este - oeste) * COS;
  const escala = ANCHO / anchoGeo;
  return {
    ancho: ANCHO,
    alto: (norte - sur) * escala,
    aPlano: ([lon, lat]) => [(lon - oeste) * COS * escala, (norte - lat) * escala],
    aGeo: (x, y) => [oeste + x / escala / COS, norte - y / escala],
    metrosPorUnidad: (anchoGeo * METROS_POR_GRADO) / ANCHO,
  };
}

export function caminoDeAnillos(anillos: readonly (readonly Punto[])[], proy: Proyeccion): string {
  return anillos
    .map((anillo) => anillo.map((p, i) => `${i === 0 ? "M" : "L"}${proy.aPlano(p).map((n) => n.toFixed(1)).join(" ")}`).join("") + "Z")
    .join("");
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

export function dentroDeBarrio(p: Punto, barrio: BarrioMapa): boolean {
  if (!barrio.anillos[0] || !dentroDeAnillo(p, barrio.anillos[0])) return false;
  return !barrio.anillos.slice(1).some((h) => dentroDeAnillo(p, h));
}

export function barrioEn(p: Punto, barrios: readonly BarrioMapa[]): BarrioMapa | null {
  return barrios.find((b) => dentroDeBarrio(p, b)) ?? null;
}

/**
 * Dónde escribir el nombre del barrio: el punto de una grilla que queda más
 * lejos del borde. El centro de un barrio con forma de "L" puede caer afuera.
 */
export function anclaDe(barrio: BarrioMapa): Punto {
  const contorno = barrio.anillos[0] ?? [];
  let [oeste, este, sur, norte] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [lon, lat] of contorno) {
    oeste = Math.min(oeste, lon);
    este = Math.max(este, lon);
    sur = Math.min(sur, lat);
    norte = Math.max(norte, lat);
  }
  let mejor: Punto = [(oeste + este) / 2, (sur + norte) / 2];
  let mejorDistancia = -1;
  const pasos = 14;
  for (let i = 1; i < pasos; i++)
    for (let j = 1; j < pasos; j++) {
      const p: Punto = [oeste + ((este - oeste) * i) / pasos, sur + ((norte - sur) * j) / pasos];
      if (!dentroDeBarrio(p, barrio)) continue;
      let d = Infinity;
      for (let k = 0, l = contorno.length - 1; k < contorno.length; l = k++) d = Math.min(d, distanciaASegmento(p, contorno[l], contorno[k]));
      if (d > mejorDistancia) {
        mejorDistancia = d;
        mejor = p;
      }
    }
  return mejor;
}

function distanciaASegmento(p: Punto, a: Punto, b: Punto): number {
  const [px, py] = [p[0] * COS, p[1]];
  const [ax, ay] = [a[0] * COS, a[1]];
  const [bx, by] = [b[0] * COS, b[1]];
  const dx = bx - ax;
  const dy = by - ay;
  const largo = dx * dx + dy * dy;
  const t = largo === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / largo));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function distanciaMetros(a: Punto, b: Punto): number {
  return Math.hypot((a[0] - b[0]) * COS, a[1] - b[1]) * METROS_POR_GRADO;
}

/** "3 km", "1,5 km", "800 m". */
export function textoDistancia(metros: number): string {
  if (metros < 1000) return `${Math.round(metros)} m`;
  const km = Math.round(metros / 100) / 10;
  return `${String(km).replace(".", ",")} km`;
}

/** Lo que dice la lista de «Tus zonas» debajo del nombre. */
export function descripcionDeForma(forma: FormaZona, base: string | null, barrios: readonly BarrioMapa[]): string {
  if (forma.tipo === "radio") {
    const lugar = base ?? barrioEn(forma.centro, barrios)?.nombre;
    return `Radio de ${textoDistancia(forma.radioMetros)}${lugar ? ` desde ${lugar}` : ""}`;
  }
  const barrio = barrioEn(centroDe(forma.puntos), barrios)?.nombre;
  return `Zona dibujada, ${forma.puntos.length} puntos${barrio ? `, en ${barrio}` : ""}`;
}

export function centroDe(puntos: readonly Punto[]): Punto {
  const n = puntos.length || 1;
  return [puntos.reduce((s, p) => s + p[0], 0) / n, puntos.reduce((s, p) => s + p[1], 0) / n];
}
