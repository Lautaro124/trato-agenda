/**
 * Reglas de lo que el dueño adjunta en un chat desde el panel: una foto o un
 * documento por mensaje, con lo escrito como pie. Funciones puras, sin base ni red.
 *
 * Nunca se guarda el archivo: sale por WhatsApp y en el historial queda sólo
 * de qué tipo era y su nombre. La foto se recomprime antes (sin metadatos, como
 * las de productos); el documento se reconoce por su contenido y viaja tal cual.
 */
import type { LimitesImagen } from '../comercio/imagenes.rules.js';

/** Foto: lo que acepta la subida (el navegador ya la achica) y cómo se recomprime. */
export const LIMITES_FOTO_CHAT: LimitesImagen = {
  maxBytesSubida: 5 * 1024 * 1024,
  ladoMaximo: 1600,
  maxBytesGuardada: 1024 * 1024,
};

/**
 * Documento: muy por debajo de los 100 MB de WhatsApp, porque el archivo pasa
 * entero por la memoria de la API (una sola réplica). Sincronizado con
 * web/src/lib/chats.ts.
 */
export const MAX_BYTES_DOCUMENTO = 10 * 1024 * 1024;

/** El tope de la subida: el mayor de los dos; cada tipo se chequea después con el suyo. */
export const MAX_BYTES_ADJUNTO = Math.max(LIMITES_FOTO_CHAT.maxBytesSubida, MAX_BYTES_DOCUMENTO);

export const LARGO_MAX_NOMBRE_ADJUNTO = 120;

/** Lo que queda en el historial de un adjunto que salió. */
export type AdjuntoEnviado = { tipo: 'imagen' | 'documento'; nombre: string };

/** El archivo no se puede mandar. El mensaje se le muestra al dueño tal cual. */
export class AdjuntoInvalidoError extends Error {}

type TipoDocumento = { extension: string; mime: string };

/** Los tipos de documento que acepta WhatsApp y que reconocemos por contenido. */
const PDF: TipoDocumento = { extension: 'pdf', mime: 'application/pdf' };
const OOXML: Record<string, TipoDocumento> = {
  docx: { extension: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  xlsx: { extension: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  pptx: { extension: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
};
const OLE: Record<string, TipoDocumento> = {
  doc: { extension: 'doc', mime: 'application/msword' },
  xls: { extension: 'xls', mime: 'application/vnd.ms-excel' },
  ppt: { extension: 'ppt', mime: 'application/vnd.ms-powerpoint' },
};
const TEXTO: TipoDocumento = { extension: 'txt', mime: 'text/plain' };

const FIRMA_PDF = Buffer.from('%PDF-', 'latin1');
const FIRMA_ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const FIRMA_OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

const TIPO_INVALIDO = 'Ese tipo de archivo no se puede mandar por WhatsApp. Probá con PDF, Word, Excel, PowerPoint o texto.';

/**
 * Un nombre que se puede mostrar y mandar: sin carpetas, sin caracteres de
 * control ni separadores, recortado. Vacío si no queda nada.
 */
export function limpiarNombre(nombre: string): string {
  const base = nombre.split(/[\\/]/).at(-1) ?? '';
  return base
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}<>:"|?*]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, LARGO_MAX_NOMBRE_ADJUNTO);
}

function extensionDe(nombre: string): string {
  const punto = nombre.lastIndexOf('.');
  return punto > 0 ? nombre.slice(punto + 1).toLowerCase() : '';
}

/** El nombre con la extensión del tipo reconocido: si la que trae no coincide, se cambia. */
function conExtension(nombre: string, extension: string): string {
  const sinExtension = extensionDe(nombre) ? nombre.slice(0, nombre.lastIndexOf('.')) : nombre;
  const base = (sinExtension || 'documento').slice(0, LARGO_MAX_NOMBRE_ADJUNTO - extension.length - 1);
  return `${base}.${extension}`;
}

function esTextoPlano(datos: Buffer): boolean {
  if (datos.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(datos);
    return true;
  } catch {
    return false;
  }
}

/**
 * Reconoce el documento por sus primeros bytes. La extensión sólo desempata
 * dentro de una familia (un .docx y un .xlsx son ambos ZIP); nunca convierte
 * en documento algo que no lo es.
 */
export function leerDocumento(datos: Buffer, nombreOriginal: string): { mime: string; nombre: string } {
  if (datos.length === 0) throw new AdjuntoInvalidoError('El archivo está vacío.');
  if (datos.length > MAX_BYTES_DOCUMENTO) {
    throw new AdjuntoInvalidoError(`El archivo pesa demasiado: el máximo es ${MAX_BYTES_DOCUMENTO / 1024 / 1024} MB.`);
  }
  const nombre = limpiarNombre(nombreOriginal);
  const extension = extensionDe(nombre);
  let tipo: TipoDocumento | undefined;
  if (datos.subarray(0, FIRMA_PDF.length).equals(FIRMA_PDF)) tipo = PDF;
  else if (datos.subarray(0, FIRMA_ZIP.length).equals(FIRMA_ZIP)) tipo = OOXML[extension];
  else if (datos.subarray(0, FIRMA_OLE.length).equals(FIRMA_OLE)) tipo = OLE[extension];
  else if (extension === 'txt' && esTextoPlano(datos)) tipo = TEXTO;
  if (!tipo) throw new AdjuntoInvalidoError(TIPO_INVALIDO);
  return { mime: tipo.mime, nombre: conExtension(nombre, tipo.extension) };
}

/** El adjunto guardado con un mensaje, sin confiar en su forma. */
export function leerAdjuntoGuardado(guardado: unknown): AdjuntoEnviado | null {
  if (typeof guardado !== 'object' || guardado === null) return null;
  const { tipo, nombre } = guardado as Record<string, unknown>;
  if (tipo !== 'imagen' && tipo !== 'documento') return null;
  return { tipo, nombre: typeof nombre === 'string' ? limpiarNombre(nombre) : '' };
}
