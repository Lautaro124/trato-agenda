import type { EdicionNovedades, Novedad } from '../novedades/plantilla.js';

/**
 * Reglas del contenido de una edición de novedades armada en el panel. Se
 * validan acá y no sólo en la web. Copia en web/src/lib/novedades.ts:
 * mantener sincronizadas.
 *
 * Un borrador puede estar incompleto (campos vacíos, sin novedades); para
 * mandarlo, o mandarse la prueba, tiene que estar completo.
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

export class ContenidoInvalidoError extends Error {}

export const RUTA_IMAGENES = '/novedades/imagenes/';

function objeto(valor: unknown, campo: string): Record<string, unknown> {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) {
    throw new ContenidoInvalidoError(`${campo}: formato inválido.`);
  }
  return valor as Record<string, unknown>;
}

function texto(valor: unknown, campo: string, maximo: number): string {
  if (valor === undefined || valor === null) return '';
  if (typeof valor !== 'string') throw new ContenidoInvalidoError(`${campo}: tiene que ser texto.`);
  const limpio = valor.replaceAll('\r\n', '\n').trim();
  if (limpio.length > maximo) throw new ContenidoInvalidoError(`${campo}: máximo ${maximo} caracteres.`);
  return limpio;
}

function urlHttps(valor: unknown, campo: string): string {
  const crudo = texto(valor, campo, LIMITES.url);
  if (!crudo) return '';
  let url: URL;
  try {
    url = new URL(crudo);
  } catch {
    throw new ContenidoInvalidoError(`${campo}: no es un link válido.`);
  }
  if (url.protocol !== 'https:') throw new ContenidoInvalidoError(`${campo}: tiene que empezar con https://.`);
  return url.href;
}

/**
 * Sólo capturas subidas al panel: `${apiPublica}/novedades/imagenes/<id>`. El
 * esquema lo da API_PUBLIC_URL (https en producción, http en local y e2e).
 */
function urlImagen(valor: unknown, campo: string, apiPublica: string): string {
  const crudo = texto(valor, campo, LIMITES.url);
  if (!crudo) return '';
  let url: string;
  try {
    url = new URL(crudo).href;
  } catch {
    throw new ContenidoInvalidoError(`${campo}: no es un link válido.`);
  }
  const prefijo = `${apiPublica}${RUTA_IMAGENES}`;
  if (!url.startsWith(prefijo) || !/^[a-z0-9]+$/i.test(url.slice(prefijo.length))) {
    throw new ContenidoInvalidoError(`${campo}: usá una captura subida desde el panel.`);
  }
  return url;
}

function novedad(valor: unknown, i: number, apiPublica: string): Novedad {
  const n = objeto(valor, `Novedad ${i + 1}`);
  const campo = (nombre: string) => `Novedad ${i + 1}, ${nombre}`;
  const resultado: Novedad = {
    titulo: texto(n.titulo, campo('título'), LIMITES.novedadTitulo),
    descripcion: texto(n.descripcion, campo('descripción'), LIMITES.novedadDescripcion),
  };
  if (n.imagen !== undefined && n.imagen !== null) {
    const imagen = objeto(n.imagen, campo('captura'));
    const url = urlImagen(imagen.url, campo('captura'), apiPublica);
    if (url) resultado.imagen = { url, alt: texto(imagen.alt, campo('texto de la captura'), LIMITES.alt) };
  }
  if (n.enlace !== undefined && n.enlace !== null) {
    const enlace = objeto(n.enlace, campo('link'));
    const url = urlHttps(enlace.url, campo('link'));
    const textoEnlace = texto(enlace.texto, campo('texto del link'), LIMITES.enlaceTexto);
    if (url || textoEnlace) resultado.enlace = { texto: textoEnlace, url };
  }
  return resultado;
}

/** Normaliza lo que manda la web. Lanza ContenidoInvalidoError si algo no entra. */
export function normalizarContenido(valor: unknown, apiPublica: string): EdicionNovedades {
  const c = objeto(valor, 'Contenido');
  const lista = c.novedades ?? [];
  if (!Array.isArray(lista)) throw new ContenidoInvalidoError('Novedades: formato inválido.');
  if (lista.length > LIMITES.novedades) {
    throw new ContenidoInvalidoError(`Hasta ${LIMITES.novedades} novedades por email.`);
  }
  const contenido: EdicionNovedades = {
    asunto: texto(c.asunto, 'Asunto', LIMITES.asunto),
    preheader: texto(c.preheader, 'Resumen', LIMITES.preheader),
    titulo: texto(c.titulo, 'Título', LIMITES.titulo),
    intro: texto(c.intro, 'Introducción', LIMITES.intro),
    novedades: lista.map((n, i) => novedad(n, i, apiPublica)),
  };
  if (c.boton !== undefined && c.boton !== null) {
    const boton = objeto(c.boton, 'Botón');
    const url = urlHttps(boton.url, 'Botón, link');
    const textoBoton = texto(boton.texto, 'Botón, texto', LIMITES.botonTexto);
    if (url || textoBoton) contenido.boton = { texto: textoBoton, url };
  }
  return contenido;
}

/** Qué le falta a un borrador para poder mandarse. Vacío = listo. */
export function faltantes(c: EdicionNovedades): string[] {
  const faltan: string[] = [];
  if (!c.asunto) faltan.push('el asunto');
  if (!c.preheader) faltan.push('el resumen');
  if (!c.titulo) faltan.push('el título');
  if (!c.intro) faltan.push('la introducción');
  if (c.novedades.length === 0) faltan.push('al menos una novedad');
  c.novedades.forEach((n, i) => {
    if (!n.titulo) faltan.push(`el título de la novedad ${i + 1}`);
    if (!n.descripcion) faltan.push(`la descripción de la novedad ${i + 1}`);
    if (n.imagen && !n.imagen.alt) faltan.push(`el texto de la captura de la novedad ${i + 1}`);
    if (n.enlace && (!n.enlace.texto || !n.enlace.url)) faltan.push(`el texto y el link de la novedad ${i + 1}`);
  });
  if (c.boton && (!c.boton.texto || !c.boton.url)) faltan.push('el texto y el link del botón');
  return faltan;
}

export function contenidoVacio(): EdicionNovedades {
  return { asunto: '', preheader: '', titulo: '', intro: '', novedades: [] };
}
