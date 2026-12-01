/**
 * Lo que se tapa de la charla antes de mandarla al modelo de decisiones. Lo
 * usan todos los pedidos que llevan mensajes de un cliente: sugerencias,
 * etapa de compra y análisis de la venta. Es lo que declara /privacidad.
 */

/**
 * Los datos personales que puede escribir un cliente (email, DNI, teléfono,
 * código postal) no le hacen falta al modelo de decisiones: los emails y los
 * números de 4 dígitos o más (con puntos, guiones o espacios en medio) se
 * tapan, salvo los precios.
 *
 * El texto lo escribe el cliente y una transcripción puede ser larga, así que
 * el tiempo tiene que crecer en proporción al largo. Por eso el email se busca
 * palabra por palabra (un solo patrón sobre todo el texto es cuadrático si no
 * hay espacios) y del precio se miran sólo los dos caracteres anteriores.
 */
export function taparDatos(texto: string): string {
  return texto
    .replace(/\S+/g, (palabra) => (/[^@]@[^@]/.test(palabra) ? '[email]' : palabra))
    .replace(/\+?\d(?:[\d.\- ]{2,}\d)/g, (numero, desde: number, texto: string) =>
      // Los precios ("$ 300.000") quedan: dicen qué eligió, no quién es.
      numero.replace(/\D/g, '').length >= 4 && !/\$\s?$/.test(texto.slice(Math.max(0, desde - 2), desde))
        ? '[number]'
        : numero,
    );
}

/** Reemplaza cada palabra del nombre del cliente (sin importar mayúsculas) por "[name]". */
export function tapadorDeNombre(nombre: string | null): (texto: string) => string {
  // Con tope: el nombre lo escribe el cliente y no hace falta un patrón enorme.
  const palabras = (nombre ?? '')
    .slice(0, 80)
    .split(/\s+/)
    .slice(0, 5)
    .filter((palabra) => palabra.length >= 2)
    .map((palabra) => palabra.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (palabras.length === 0) return (texto) => texto;
  const patron = new RegExp(`(?<![\\p{L}\\p{N}])(?:${palabras.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  return (texto) => texto.replace(patron, '[name]');
}
