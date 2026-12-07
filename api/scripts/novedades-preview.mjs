/**
 * Vista previa del email de novedades, sin mandar nada:
 *
 *   node scripts/novedades-preview.mjs <edicion.json> [salida.html] [carpeta-public]
 *
 * Las imágenes del sitio (`https://tratoagenda.com/...`) se leen de la carpeta
 * `public` de la web (por defecto `../web/public`) y se incrustan en el HTML,
 * así se ven las capturas antes de desplegarlas y el archivo se abre en
 * cualquier lado. Es .mjs para que tsc no lo mire; Node 24 importa la
 * plantilla .ts directo.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { renderNovedades, URL_SITIO } from '../src/novedades/plantilla.ts';

const [rutaEdicion, rutaSalida = 'novedades-preview.html', carpetaPublic = '../web/public'] = process.argv.slice(2);
if (!rutaEdicion) {
  console.error('Uso: node scripts/novedades-preview.mjs <edicion.json> [salida.html] [carpeta-public]');
  process.exit(1);
}

const TIPOS = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const publicLocal = resolve(carpetaPublic);

const incrustar = (url) => {
  if (!url.startsWith(`${URL_SITIO}/`)) return url;
  const archivo = resolve(publicLocal, decodeURIComponent(url.slice(URL_SITIO.length + 1)));
  // Sólo archivos de la carpeta public: un `%2e%2e` no puede leer otro archivo de la máquina.
  if (!archivo.startsWith(publicLocal + sep)) throw new Error(`La imagen ${url} queda fuera de ${publicLocal}.`);
  if (!existsSync(archivo)) {
    console.warn(`Falta la imagen ${url} (buscada en ${archivo}).`);
    return url;
  }
  const tipo = TIPOS[extname(archivo).toLowerCase()] ?? 'application/octet-stream';
  return `data:${tipo};base64,${readFileSync(archivo).toString('base64')}`;
};

const edicion = JSON.parse(readFileSync(resolve(rutaEdicion), 'utf8'));
const email = renderNovedades(
  edicion,
  { nombre: 'Lautaro', urlBaja: `${URL_SITIO}/novedades/baja?t=vista-previa` },
  { resolverImagen: incrustar },
);
const tamanoReal = Buffer.byteLength(renderNovedades(edicion, { urlBaja: `${URL_SITIO}/novedades/baja?t=x` }).html);

writeFileSync(resolve(rutaSalida), email.html);
writeFileSync(resolve(rutaSalida.replace(/\.html$/, '') + '.txt'), email.texto);
console.log(`Asunto: ${email.asunto}`);
console.log(`HTML: ${resolve(rutaSalida)}`);
console.log(`Tamaño del email real (imágenes enlazadas): ${tamanoReal} bytes; Gmail lo recorta desde ~102 KB.`);
