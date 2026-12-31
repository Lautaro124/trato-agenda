/**
 * Ubica una dirección (calle y altura, o una esquina) con la API de
 * direcciones de Georef (datos.gob.ar). Sólo sale la dirección y, si se sabe,
 * el id de la provincia: nunca el teléfono ni el nombre del cliente. No se
 * guarda ni se registra la dirección (ver /privacidad).
 */
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.js';
import type { Punto } from './zonas.js';

const ESPERA_MS = 4_000;
export const LARGO_MAX_DIRECCION = 120;
/** Dos resultados más lejos que esto son lugares distintos. */
const MISMA_DIRECCION_METROS = 150;

export type DireccionEncontrada = { nomenclatura: string; punto: Punto };

export type Geocodificacion =
  | { estado: 'encontrada'; direccion: DireccionEncontrada }
  | { estado: 'ambigua'; opciones: DireccionEncontrada[] }
  | { estado: 'no_encontrada' }
  | { estado: 'error' };

type RespuestaGeoref = {
  direcciones?: Array<{ nomenclatura?: unknown; ubicacion?: { lat?: unknown; lon?: unknown } }>;
};

export function limpiarDireccion(texto: string): string {
  return texto
    .replace(/[\p{Cc}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, LARGO_MAX_DIRECCION);
}

/** Si los resultados no caen todos en el mismo lugar, el cliente tiene que elegir. */
export function interpretarRespuesta(cuerpo: RespuestaGeoref, distancia: (a: Punto, b: Punto) => number): Geocodificacion {
  const encontradas: DireccionEncontrada[] = [];
  for (const d of cuerpo.direcciones ?? []) {
    const lat = d.ubicacion?.lat;
    const lon = d.ubicacion?.lon;
    if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const nomenclatura = typeof d.nomenclatura === 'string' ? d.nomenclatura.slice(0, 160) : '';
    encontradas.push({ nomenclatura, punto: [lon, lat] });
  }
  if (encontradas.length === 0) return { estado: 'no_encontrada' };
  const primera = encontradas[0];
  const distintas = encontradas.filter((e) => distancia(e.punto, primera.punto) > MISMA_DIRECCION_METROS);
  if (distintas.length === 0) return { estado: 'encontrada', direccion: primera };
  return { estado: 'ambigua', opciones: encontradas.slice(0, 5) };
}

@Injectable()
export class GeorefDirecciones {
  private readonly logger = new Logger(GeorefDirecciones.name);

  constructor(private readonly config: ConfigService<Env, true>) {}

  /** Nunca tira: una falla de red o de Georef es `error`. */
  async ubicar(texto: string, provinciaId: string | null, distancia: (a: Punto, b: Punto) => number): Promise<Geocodificacion> {
    const direccion = limpiarDireccion(texto);
    if (direccion.length < 3) return { estado: 'no_encontrada' };
    const url = new URL(`${this.config.get('GEOREF_API_URL', { infer: true })}/direcciones`);
    url.searchParams.set('direccion', direccion);
    if (provinciaId) url.searchParams.set('provincia', provinciaId);
    url.searchParams.set('max', '5');
    url.searchParams.set('campos', 'nomenclatura,ubicacion.lat,ubicacion.lon');
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(ESPERA_MS), headers: { Accept: 'application/json' } });
      if (!res.ok) {
        // Sin la dirección ni el cuerpo: sólo el código.
        this.logger.warn(`Georef respondió ${res.status} al ubicar una dirección.`);
        return { estado: 'error' };
      }
      return interpretarRespuesta((await res.json()) as RespuestaGeoref, distancia);
    } catch (error) {
      this.logger.warn(`No se pudo consultar Georef: ${(error as Error).name}`);
      return { estado: 'error' };
    }
  }
}
