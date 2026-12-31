/**
 * Geometría de la cobertura: en qué barrio de la Ciudad cae un punto, si está
 * adentro de una zona dibujada o de un radio, y si una zona toca un barrio,
 * un partido o una provincia. Todo en [lon, lat] (como GeoJSON). A la escala
 * de una zona alcanza con una proyección equirectangular centrada en la
 * latitud de la zona: el error es de metros.
 *
 * Copiado en web/src/lib/zonas-mapa.ts (validación de zonas y topes):
 * mantener los dos iguales.
 */
import { CAJAS_DEPARTAMENTOS, CAJAS_PROVINCIAS } from './areas-ar.data.js';
import { BARRIOS_CABA_GEO } from './barrios-caba.data.js';

export type Punto = readonly [lon: number, lat: number];

/** Una zona que el dueño dibujó o un radio desde un punto. */
export type FormaZona =
  | { tipo: 'poligono'; puntos: readonly Punto[] }
  | { tipo: 'radio'; centro: Punto; radioMetros: number };

export const MAX_ZONAS = 30;
export const MIN_VERTICES = 3;
export const MAX_VERTICES = 80;
export const RADIO_MIN_METROS = 200;
export const RADIO_MAX_METROS = 50_000;

/** [oeste, sur, este, norte] en grados. */
export type Caja = readonly [oeste: number, sur: number, este: number, norte: number];

/** Un poco más que la Ciudad: para saber si un punto puede caer en un barrio. */
export const LIMITES_CABA = { oeste: -58.56, este: -58.32, sur: -34.72, norte: -34.51 } as const;
/** El continente y Tierra del Fuego: una zona tiene que estar en el país. */
export const LIMITES_ARGENTINA = { oeste: -73.6, este: -53.6, sur: -55.1, norte: -21.7 } as const;

const METROS_POR_GRADO_LAT = 111_320;

/** A metros sobre un plano centrado en la latitud de referencia. */
function plano([lon, lat]: Punto, latReferencia: number): [number, number] {
  return [lon * METROS_POR_GRADO_LAT * Math.cos((latReferencia * Math.PI) / 180), lat * METROS_POR_GRADO_LAT];
}

export function distanciaMetros(a: Punto, b: Punto): number {
  const ref = (a[1] + b[1]) / 2;
  const [ax, ay] = plano(a, ref);
  const [bx, by] = plano(b, ref);
  return Math.hypot(ax - bx, ay - by);
}

export function dentroDeLaCiudad([lon, lat]: Punto): boolean {
  return lon >= LIMITES_CABA.oeste && lon <= LIMITES_CABA.este && lat >= LIMITES_CABA.sur && lat <= LIMITES_CABA.norte;
}

export function dentroDeArgentina([lon, lat]: Punto): boolean {
  return lon >= LIMITES_ARGENTINA.oeste && lon <= LIMITES_ARGENTINA.este && lat >= LIMITES_ARGENTINA.sur && lat <= LIMITES_ARGENTINA.norte;
}

/** Ray casting: un punto en el borde puede caer de cualquier lado, como en cualquier mapa. */
function dentroDeAnillo(p: Punto, anillo: readonly Punto[]): boolean {
  let dentro = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i];
    const [xj, yj] = anillo[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

/** Contorno y huecos: adentro del primero y afuera de los demás. */
function dentroDeAnillos(p: Punto, anillos: readonly (readonly Punto[])[]): boolean {
  if (!anillos[0] || !dentroDeAnillo(p, anillos[0])) return false;
  return !anillos.slice(1).some((hueco) => dentroDeAnillo(p, hueco));
}

export type BarrioGeo = { id: string; nombre: string; comuna: number; anillos: Punto[][] };

function aPuntos(plana: readonly number[]): Punto[] {
  const puntos: Punto[] = [];
  for (let i = 0; i + 1 < plana.length; i += 2) puntos.push([plana[i], plana[i + 1]]);
  return puntos;
}

export const BARRIOS_GEO: readonly BarrioGeo[] = BARRIOS_CABA_GEO.map(([id, nombre, comuna, anillos]) => ({
  id,
  nombre,
  comuna,
  anillos: anillos.map(aPuntos),
}));
const barrioPorId = new Map(BARRIOS_GEO.map((b) => [b.id, b]));

export function barrioGeoPorId(id: string | null | undefined): BarrioGeo | null {
  return id ? (barrioPorId.get(id) ?? null) : null;
}

/** El barrio donde cae el punto, o null si queda afuera de todos (el río, la General Paz). */
export function barrioDePunto(p: Punto): BarrioGeo | null {
  if (!dentroDeLaCiudad(p)) return null;
  return BARRIOS_GEO.find((b) => dentroDeAnillos(p, b.anillos)) ?? null;
}

export function dentroDeZona(p: Punto, forma: FormaZona): boolean {
  if (forma.tipo === 'radio') return distanciaMetros(p, forma.centro) <= forma.radioMetros;
  return dentroDeAnillo(p, forma.puntos);
}

/** En metros cuadrados: con dos zonas encima gana la más chica, que es la más específica. */
export function areaMetros(forma: FormaZona): number {
  if (forma.tipo === 'radio') return Math.PI * forma.radioMetros ** 2;
  let doble = 0;
  const ref = forma.puntos[0]?.[1] ?? 0;
  const pts = forma.puntos.map((p) => plano(p, ref));
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) doble += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  return Math.abs(doble) / 2;
}

function seCruzan(a: Punto, b: Punto, c: Punto, d: Punto): boolean {
  const lado = (p: Punto, q: Punto, r: Punto) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return lado(a, b, c) * lado(a, b, d) < 0 && lado(c, d, a) * lado(c, d, b) < 0;
}

/** La distancia del punto al segmento, en metros. */
function distanciaASegmento(p: Punto, a: Punto, b: Punto): number {
  const [px, py] = plano(p, p[1]);
  const [ax, ay] = plano(a, p[1]);
  const [bx, by] = plano(b, p[1]);
  const dx = bx - ax;
  const dy = by - ay;
  const largo = dx * dx + dy * dy;
  const t = largo === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / largo));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function lados(anillo: readonly Punto[]): Array<[Punto, Punto]> {
  return anillo.map((p, i) => [p, anillo[(i + 1) % anillo.length]]);
}

/**
 * Si la zona tiene alguna parte adentro del barrio. Con eso el barrio solo no
 * alcanza para responder: hay que preguntar la dirección.
 */
export function zonaTocaBarrio(forma: FormaZona, barrio: BarrioGeo): boolean {
  const contorno = barrio.anillos[0] ?? [];
  if (forma.tipo === 'radio') {
    if (dentroDeAnillos(forma.centro, barrio.anillos)) return true;
    return lados(contorno).some(([a, b]) => distanciaASegmento(forma.centro, a, b) < forma.radioMetros);
  }
  if (forma.puntos.some((p) => dentroDeAnillos(p, barrio.anillos))) return true;
  if (contorno.some((p) => dentroDeAnillo(p, forma.puntos))) return true;
  const ladosZona = lados(forma.puntos);
  return lados(contorno).some(([a, b]) => ladosZona.some(([c, d]) => seCruzan(a, b, c, d)));
}

/** La caja que contiene la zona (con el radio entero adentro). */
export function cajaDeForma(forma: FormaZona): Caja {
  if (forma.tipo === 'radio') {
    const [lon, lat] = forma.centro;
    const dLat = forma.radioMetros / METROS_POR_GRADO_LAT;
    const dLon = forma.radioMetros / (METROS_POR_GRADO_LAT * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
    return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
  }
  const lons = forma.puntos.map((p) => p[0]);
  const lats = forma.puntos.map((p) => p[1]);
  return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
}

/**
 * Si la zona puede tener una parte adentro de la caja. Es a propósito de más:
 * fuera de la Ciudad sólo hay cajas de partidos y provincias, y ante la duda
 * el asistente pide la dirección en vez de contestar algo que no es.
 */
export function zonaTocaCaja(forma: FormaZona, caja: Caja): boolean {
  const z = cajaDeForma(forma);
  return z[0] <= caja[2] && z[2] >= caja[0] && z[1] <= caja[3] && z[3] >= caja[1];
}

const cajaProvincia = new Map(CAJAS_PROVINCIAS.map(([id, ...caja]) => [id, caja as Caja]));
const cajaDepartamento = new Map(CAJAS_DEPARTAMENTOS.map(([id, ...caja]) => [id, caja as Caja]));

export function cajaDeProvincia(id: string | null | undefined): Caja | null {
  return id ? (cajaProvincia.get(id) ?? null) : null;
}

/** El partido o departamento de una localidad: los cinco primeros dígitos de su id de Georef. */
export function cajaDeDepartamentoDeLocalidad(localidadId: string | null | undefined): Caja | null {
  return localidadId && localidadId.length >= 5 ? (cajaDepartamento.get(localidadId.slice(0, 5)) ?? null) : null;
}

function esCoordenada(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}

/** Valida una forma que mandó el panel. Devuelve el problema en palabras o la forma limpia. */
export function validarForma(forma: FormaZona): FormaZona | string {
  if (forma.tipo === 'radio') {
    const [lon, lat] = forma.centro ?? [];
    if (!esCoordenada(lon) || !esCoordenada(lat) || !dentroDeArgentina([lon, lat])) return 'La base de un radio tiene que estar en Argentina.';
    if (!Number.isInteger(forma.radioMetros) || forma.radioMetros < RADIO_MIN_METROS || forma.radioMetros > RADIO_MAX_METROS) {
      return `Un radio va de ${RADIO_MIN_METROS / 1000} a ${RADIO_MAX_METROS / 1000} km.`;
    }
    return { tipo: 'radio', centro: [redondear(lon), redondear(lat)], radioMetros: forma.radioMetros };
  }
  if (forma.tipo !== 'poligono') return 'Hay una zona de un tipo desconocido.';
  const puntos = forma.puntos ?? [];
  if (puntos.length < MIN_VERTICES) return `Una zona necesita al menos ${MIN_VERTICES} puntos.`;
  if (puntos.length > MAX_VERTICES) return `Una zona puede tener hasta ${MAX_VERTICES} puntos.`;
  const limpios: Punto[] = [];
  for (const p of puntos) {
    const [lon, lat] = p ?? [];
    if (!esCoordenada(lon) || !esCoordenada(lat) || !dentroDeArgentina([lon, lat])) return 'Las zonas tienen que estar dentro de Argentina.';
    limpios.push([redondear(lon), redondear(lat)]);
  }
  if (areaMetros({ tipo: 'poligono', puntos: limpios }) < 100) return 'Hay una zona demasiado chica: marcá al menos una manzana.';
  return { tipo: 'poligono', puntos: limpios };
}

/** Seis decimales: unos 10 cm. */
function redondear(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}
