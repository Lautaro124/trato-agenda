/**
 * Genera los archivos del mapa de cobertura (web/public/mapa/): el contorno
 * de las provincias y, por provincia, sus partidos/departamentos y los
 * centros de sus localidades. Simplifica con Douglas-Peucker y redondea a
 * 4 decimales (~10 m), así el mapa pesa poco.
 *
 * Fuentes (bajarlas antes, no se versionan):
 *   provincias.json    IGN, WFS ign:provincia (EPSG:4326)
 *   departamentos.json IGN, WFS ign:departamento (EPSG:4326)
 *   localidades.json   Georef, /localidades?max=5000&campos=id,centroide
 *
 *   node scripts/generar-mapa-argentina.mjs <carpeta-con-las-fuentes>
 *
 * Sólo entran las localidades del catálogo de envíos (georef-ar.data.ts):
 * son las que el resolvedor reconoce. También escribe la caja (oeste, sur,
 * este, norte) de cada provincia y partido para la API
 * (api/src/cobertura/geo/areas-ar.data.ts): con eso sabe si una zona toca un
 * lugar y hace falta pedir la dirección.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USO = 'Uso: node scripts/generar-mapa-argentina.mjs <carpeta-con-las-fuentes>';
if (!process.argv[2]) throw new Error(USO);
// La carpeta tiene que existir y ser una carpeta (sin seguir links), y sólo se leen estos tres archivos de ahí adentro.
const fuentes = fs.realpathSync(path.resolve(process.argv[2]));
if (!fs.statSync(fuentes).isDirectory()) throw new Error(`${USO}: no es una carpeta`);
const FUENTES = new Set(['provincias.json', 'departamentos.json', 'localidades.json']);
const leer = (nombre) => {
  if (!FUENTES.has(nombre)) throw new Error(`Fuente desconocida: ${nombre}`);
  const archivo = fs.realpathSync(path.join(fuentes, nombre));
  if (path.dirname(archivo) !== fuentes) throw new Error(`${nombre} tiene que estar dentro de ${fuentes}`);
  return JSON.parse(fs.readFileSync(archivo, 'utf8'));
};
const salida = path.join(raiz, 'web', 'public', 'mapa');
fs.mkdirSync(salida, { recursive: true });

const catalogo = fs.readFileSync(path.join(raiz, 'api', 'src', 'envios', 'geo', 'georef-ar.data.ts'), 'utf8');
const LOCALIDADES = JSON.parse(catalogo.match(/LOCALIDADES[^=]*=\s*(\[.*?\]);/s)[1]);
const PROVINCIAS = JSON.parse(catalogo.match(/PROVINCIAS[^=]*=\s*(\[.*?\]);/s)[1]);
const nombreProvincia = new Map(PROVINCIAS.map(([id, nombre]) => [id, nombre]));

function dp(pts, tol) {
  if (pts.length < 5) return pts;
  const k = Math.cos((((pts[0][1] ?? -34) * Math.PI) / 180));
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const pila = [[0, pts.length - 1]];
  while (pila.length) {
    const [a, b] = pila.pop();
    let max = 0;
    let idx = -1;
    const ax = pts[a][0] * k, ay = pts[a][1], bx = pts[b][0] * k, by = pts[b][1];
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0] * k, py = pts[i][1];
      let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > max) { max = d; idx = i; }
    }
    if (max > tol) { keep[idx] = 1; pila.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

function area(anillo) {
  let s = 0;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) s += (anillo[j][0] + anillo[i][0]) * (anillo[j][1] - anillo[i][1]);
  return Math.abs(s / 2);
}

/** MultiPolygon simplificado; afuera la Antártida y las islas de menos de `minArea` grados². */
function simplificar(geom, tol, minArea) {
  const poligonos = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  const salida = [];
  for (const poligono of poligonos) {
    if (poligono[0].every(([, lat]) => lat < -60)) continue;
    const anillos = poligono
      .map((r) => dp(r, tol).map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4]))
      .filter((r, i) => r.length >= 4 && (i > 0 || area(r) >= minArea));
    if (anillos.length && area(poligono[0]) >= minArea) salida.push(anillos);
  }
  return { type: 'MultiPolygon', coordinates: salida };
}

function caja(geom) {
  let [o, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of geom.coordinates) for (const [x, y] of p[0]) { o = Math.min(o, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  return [o, s, e, n].map((v) => Math.round(v * 1e3) / 1e3);
}

const provincias = leer('provincias.json').features.map((f) => {
  const id = f.properties.in1;
  const geometry = simplificar(f.geometry, 0.01, 0.0005);
  return { type: 'Feature', id, properties: { id, nombre: nombreProvincia.get(id) ?? f.properties.nam, caja: caja(geometry) }, geometry };
});
fs.writeFileSync(path.join(salida, 'provincias.json'), JSON.stringify({ type: 'FeatureCollection', features: provincias }));

const centros = new Map(leer('localidades.json').localidades.map((l) => [l.id, [Math.round(l.centroide.lon * 1e4) / 1e4, Math.round(l.centroide.lat * 1e4) / 1e4]]));
const departamentos = leer('departamentos.json').features;
const cajasDepartamentos = [];
let total = fs.statSync(path.join(salida, 'provincias.json')).size;
for (const p of provincias) {
  const id = p.properties.id;
  const deps = departamentos
    .filter((f) => f.properties.in1.slice(0, 2) === id)
    .map((f) => ({ f, geometry: simplificar(f.geometry, 0.0008, 0.000001) }))
    // La Antártida queda afuera: no tiene contorno al norte del paralelo 60.
    .filter(({ geometry }) => geometry.coordinates.length > 0)
    .map(({ f, geometry }) => {
      cajasDepartamentos.push([f.properties.in1, ...caja(geometry)]);
      return { type: 'Feature', id: f.properties.in1, properties: { tipo: 'departamento', id: f.properties.in1, nombre: f.properties.nam }, geometry };
    });
  const locs = LOCALIDADES.filter((l) => l[2] === id && centros.has(l[0])).map(([lid, nombre, , departamento]) => ({
    type: 'Feature',
    id: lid,
    properties: { tipo: 'localidad', id: lid, nombre, departamentoId: lid.slice(0, 5), departamento },
    geometry: { type: 'Point', coordinates: centros.get(lid) },
  }));
  const archivo = path.join(salida, `provincia-${id}.json`);
  fs.writeFileSync(archivo, JSON.stringify({ type: 'FeatureCollection', features: [...deps, ...locs] }));
  total += fs.statSync(archivo).size;
  console.log(id, p.properties.nombre, 'deptos', deps.length, 'localidades', locs.length, (fs.statSync(archivo).size / 1024).toFixed(0) + ' KB');
}
console.log('total', (total / 1024).toFixed(0) + ' KB');

const fecha = new Date().toISOString().slice(0, 10);
const cajasProvincias = provincias.map((p) => [p.properties.id, ...p.properties.caja]).sort((a, b) => a[0].localeCompare(b[0]));
cajasDepartamentos.sort((a, b) => a[0].localeCompare(b[0]));
fs.writeFileSync(
  path.join(raiz, 'api', 'src', 'cobertura', 'geo', 'areas-ar.data.ts'),
  `// Generado por scripts/generar-mapa-argentina.mjs el ${fecha}. No editar a mano.
// Fuente: Instituto Geográfico Nacional (ign.gob.ar), contornos simplificados.

/** [id, oeste, sur, este, norte] de cada provincia. */
export const CAJAS_PROVINCIAS: ReadonlyArray<readonly [string, number, number, number, number]> = ${JSON.stringify(cajasProvincias)};

/** [id, oeste, sur, este, norte] de cada partido o departamento (el id son los 5 primeros dígitos de sus localidades). */
export const CAJAS_DEPARTAMENTOS: ReadonlyArray<readonly [string, number, number, number, number]> = ${JSON.stringify(cajasDepartamentos)};
`,
);
