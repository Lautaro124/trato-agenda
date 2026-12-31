import type { BarrioMapa, FormaZona, Punto } from "@/lib/cobertura";

/*
 * Geometría de las zonas para el mapa: distancias, el círculo de un radio y
 * los textos. Mide como la API (api/src/cobertura/geo/zonas.ts): plano
 * equirectangular centrado en la latitud de la zona.
 */

const METROS_POR_GRADO = 111_320;

/** El continente y Tierra del Fuego: igual que LIMITES_ARGENTINA en la API. */
export const LIMITES_ARGENTINA = { oeste: -73.6, este: -53.6, sur: -55.1, norte: -21.7 } as const;

export function dentroDeArgentina([lon, lat]: Punto): boolean {
  return lon >= LIMITES_ARGENTINA.oeste && lon <= LIMITES_ARGENTINA.este && lat >= LIMITES_ARGENTINA.sur && lat <= LIMITES_ARGENTINA.norte;
}

function cos(lat: number): number {
  return Math.cos((lat * Math.PI) / 180);
}

export function distanciaMetros(a: Punto, b: Punto): number {
  return Math.hypot((a[0] - b[0]) * cos((a[1] + b[1]) / 2), a[1] - b[1]) * METROS_POR_GRADO;
}

/** El contorno de un radio para dibujarlo: un polígono de `lados` lados. */
export function circuloDe(centro: Punto, radioMetros: number, lados = 72): Punto[] {
  const dLat = radioMetros / METROS_POR_GRADO;
  const dLon = dLat / Math.max(0.1, cos(centro[1]));
  const puntos: Punto[] = [];
  for (let i = 0; i <= lados; i++) {
    const a = (i / lados) * 2 * Math.PI;
    puntos.push([centro[0] + dLon * Math.cos(a), centro[1] + dLat * Math.sin(a)]);
  }
  return puntos;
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

export function barrioEn(p: Punto, barrios: readonly BarrioMapa[]): BarrioMapa | null {
  return (
    barrios.find((b) => b.anillos[0] && dentroDeAnillo(p, b.anillos[0]) && !b.anillos.slice(1).some((h) => dentroDeAnillo(p, h))) ?? null
  );
}

/** "3 km", "1,5 km", "800 m". */
export function textoDistancia(metros: number): string {
  if (metros < 1000) return `${Math.round(metros)} m`;
  const km = Math.round(metros / 100) / 10;
  return `${String(km).replace(".", ",")} km`;
}

/** Lo que dice la lista de «Tus zonas» debajo del nombre. `lugar` es dónde cae, si se sabe. */
export function descripcionDeForma(forma: FormaZona, base: string | null, lugar: string | null): string {
  if (forma.tipo === "radio") {
    const desde = base ?? lugar;
    return `Radio de ${textoDistancia(forma.radioMetros)}${desde ? ` desde ${desde}` : ""}`;
  }
  return `Zona dibujada, ${forma.puntos.length} puntos${lugar ? `, en ${lugar}` : ""}`;
}

export function centroDe(forma: FormaZona): Punto {
  if (forma.tipo === "radio") return forma.centro;
  const n = forma.puntos.length || 1;
  return [forma.puntos.reduce((s, p) => s + p[0], 0) / n, forma.puntos.reduce((s, p) => s + p[1], 0) / n];
}
