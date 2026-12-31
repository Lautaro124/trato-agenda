/**
 * Ubica una dirección (calle y altura, o una esquina) con la API de
 * direcciones de Georef (datos.gob.ar). Sólo salen la dirección y, si se
 * saben, la provincia y la localidad: nunca el teléfono ni el nombre del
 * cliente. No se guarda ni se registra la dirección (ver /privacidad).
 */
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.js';
import type { Punto } from './zonas.js';

const ESPERA_MS = 4_000;
export const LARGO_MAX_DIRECCION = 120;
/** Dos resultados más lejos que esto son lugares distintos. */
const MISMA_DIRECCION_METROS = 150;

/** Dónde cayó: el punto y, para saber la localidad fuera de la Ciudad, los ids de Georef. */
export type DireccionEncontrada = {
  nomenclatura: string;
  punto: Punto;
  provinciaId: string | null;
  departamentoId: string | null;
  localidadCensalId: string | null;
};

/** Dónde buscar: la provincia y la localidad si se saben; `preferidas` desempata en todo el país. */
export type BusquedaDireccion = { provinciaId: string | null; localidad?: string | null; preferidas?: readonly string[] };

export type Geocodificacion =
  | { estado: 'encontrada'; direccion: DireccionEncontrada }
  | { estado: 'ambigua'; opciones: DireccionEncontrada[] }
  | { estado: 'no_encontrada' }
  | { estado: 'error' };

type ConId = { id?: unknown };
type RespuestaGeoref = {
  direcciones?: Array<{
    nomenclatura?: unknown;
    ubicacion?: { lat?: unknown; lon?: unknown };
    provincia?: ConId;
    departamento?: ConId;
    localidad_censal?: ConId;
  }>;
};

function idDe(valor: ConId | undefined): string | null {
  return typeof valor?.id === 'string' && /^\d{2,10}$/.test(valor.id) ? valor.id : null;
}

export function limpiarDireccion(texto: string): string {
  return texto
    .replace(/[\p{Cc}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, LARGO_MAX_DIRECCION);
}

/**
 * Si los resultados no caen todos en el mismo lugar, el cliente tiene que
 * elegir. Los de las provincias preferidas (donde trabaja la cuenta) van
 * primero: si hay alguno, los demás no cuentan.
 */
export function interpretarRespuesta(
  cuerpo: RespuestaGeoref,
  distancia: (a: Punto, b: Punto) => number,
  preferidas: readonly string[] = [],
): Geocodificacion {
  let encontradas: DireccionEncontrada[] = [];
  for (const d of cuerpo.direcciones ?? []) {
    const lat = d.ubicacion?.lat;
    const lon = d.ubicacion?.lon;
    if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const nomenclatura = typeof d.nomenclatura === 'string' ? d.nomenclatura.slice(0, 160) : '';
    encontradas.push({
      nomenclatura,
      punto: [lon, lat],
      provinciaId: idDe(d.provincia),
      departamentoId: idDe(d.departamento),
      localidadCensalId: idDe(d.localidad_censal),
    });
  }
  if (encontradas.length === 0) return { estado: 'no_encontrada' };
  const enPreferidas = encontradas.filter((e) => e.provinciaId && preferidas.includes(e.provinciaId));
  if (enPreferidas.length > 0) encontradas = enPreferidas;
  const primera = encontradas[0];
  const distintas = encontradas.filter((e) => distancia(e.punto, primera.punto) > MISMA_DIRECCION_METROS);
  if (distintas.length === 0) return { estado: 'encontrada', direccion: primera };
  return { estado: 'ambigua', opciones: encontradas.slice(0, 5) };
}

@Injectable()
export class GeorefDirecciones {
  private readonly logger = new Logger(GeorefDirecciones.name);

  constructor(private readonly config: ConfigService<Env, true>) {}

  /**
   * Nunca tira: una falla de red o de Georef es `error`. Con localidad la
   * busca ahí y, si no la encuentra, en toda la provincia (el cliente pudo
   * decir un barrio que Georef no conoce).
   */
  async ubicar(texto: string, busqueda: BusquedaDireccion, distancia: (a: Punto, b: Punto) => number): Promise<Geocodificacion> {
    const direccion = limpiarDireccion(texto);
    if (direccion.length < 3) return { estado: 'no_encontrada' };
    const localidad = busqueda.localidad ? limpiarDireccion(busqueda.localidad).slice(0, 80) : '';
    if (localidad) {
      const enLocalidad = await this.consultar(direccion, busqueda, localidad, distancia);
      if (enLocalidad.estado !== 'no_encontrada') return enLocalidad;
    }
    return this.consultar(direccion, busqueda, '', distancia);
  }

  private async consultar(
    direccion: string,
    busqueda: BusquedaDireccion,
    localidad: string,
    distancia: (a: Punto, b: Punto) => number,
  ): Promise<Geocodificacion> {
    const url = new URL(`${this.config.get('GEOREF_API_URL', { infer: true })}/direcciones`);
    url.searchParams.set('direccion', direccion);
    if (busqueda.provinciaId) url.searchParams.set('provincia', busqueda.provinciaId);
    if (localidad) url.searchParams.set('localidad', localidad);
    // En todo el país hay muchas calles con el mismo nombre: se piden más para encontrar la de la cuenta.
    url.searchParams.set('max', busqueda.provinciaId ? '5' : '10');
    url.searchParams.set('campos', 'nomenclatura,ubicacion.lat,ubicacion.lon,provincia.id,departamento.id,localidad_censal.id');
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(ESPERA_MS), headers: { Accept: 'application/json' } });
      if (!res.ok) {
        // Sin la dirección ni el cuerpo: sólo el código.
        this.logger.warn(`Georef respondió ${res.status} al ubicar una dirección.`);
        return { estado: 'error' };
      }
      return interpretarRespuesta((await res.json()) as RespuestaGeoref, distancia, busqueda.preferidas);
    } catch (error) {
      this.logger.warn(`No se pudo consultar Georef: ${(error as Error).name}`);
      return { estado: 'error' };
    }
  }
}
