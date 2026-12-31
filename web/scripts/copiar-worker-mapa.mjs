/**
 * Copia el worker de MapLibre a public/mapa con la versión en el nombre: el
 * mapa lo carga de ahí (setWorkerUrl), porque el bundler no lo encuentra solo.
 * Corre antes de `next dev` y de `next build`; el archivo no se versiona.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const paquete = path.join(web, 'node_modules', 'maplibre-gl');
const { version } = JSON.parse(fs.readFileSync(path.join(paquete, 'package.json'), 'utf8'));
const destino = path.join(web, 'public', 'mapa');
fs.mkdirSync(destino, { recursive: true });
for (const viejo of fs.readdirSync(destino)) {
  if (/^maplibre-gl-worker-.*\.mjs$/.test(viejo) && viejo !== `maplibre-gl-worker-${version}.mjs`) fs.rmSync(path.join(destino, viejo));
}
fs.copyFileSync(path.join(paquete, 'dist', 'maplibre-gl-worker.mjs'), path.join(destino, `maplibre-gl-worker-${version}.mjs`));
