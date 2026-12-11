// Falla si el package-lock.json de la carpeta actual tiene algún paquete cuya
// licencia obliga a liberar el código del producto (GPL/AGPL).
//
// Reemplaza el control de licencias de Dependency Review, que en un repo
// privado necesita GitHub Code Security. Dependency Review mira sólo lo que
// agrega el PR; esto mira el lockfile entero, que es lo mismo más lo que ya
// estaba (y que ya pasó por ese control mientras el repo fue público).
//
// Una expresión SPDX con `OR` pasa si alguna de sus alternativas no usa una
// licencia prohibida (el paquete se puede tomar bajo esa otra). LGPL no está
// prohibida: sharp la trae por libvips y se enlaza dinámicamente.
//
// Uso (desde api/, web/ o e2e/): node ../.github/scripts/licencias-prohibidas.mjs
import { readFileSync } from 'node:fs';

const PROHIBIDAS = new Set([
  'AGPL-1.0', 'AGPL-1.0-only', 'AGPL-1.0-or-later',
  'AGPL-3.0', 'AGPL-3.0-only', 'AGPL-3.0-or-later',
  'GPL-1.0', 'GPL-1.0-only', 'GPL-1.0-or-later', 'GPL-1.0+',
  'GPL-2.0', 'GPL-2.0-only', 'GPL-2.0-or-later', 'GPL-2.0+',
  'GPL-3.0', 'GPL-3.0-only', 'GPL-3.0-or-later', 'GPL-3.0+',
]);

/** true si la expresión SPDX no se puede cumplir sin una licencia prohibida. */
function exigeProhibida(expresion) {
  // Se parte por palabras sueltas (sin regex con cuantificadores anidados) y
  // se agrupan las licencias de cada alternativa separada por OR.
  const alternativas = [[]];
  for (const palabra of String(expresion).replaceAll('(', ' ').replaceAll(')', ' ').split(' ')) {
    if (palabra === '') continue;
    const operador = palabra.toUpperCase();
    if (operador === 'OR') alternativas.push([]);
    else if (operador !== 'AND' && operador !== 'WITH') alternativas.at(-1).push(palabra);
  }
  return alternativas.every((ids) => ids.some((id) => PROHIBIDAS.has(id)));
}

let lock;
try {
  lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
} catch {
  console.error('No se pudo leer package-lock.json.');
  process.exit(1);
}
if (typeof lock.packages !== 'object' || lock.packages === null) {
  console.error('package-lock.json sin "packages" (se espera lockfileVersion 2 o 3).');
  process.exit(1);
}

const hallazgos = [];
for (const [ruta, paquete] of Object.entries(lock.packages)) {
  if (!ruta || !paquete?.license) continue; // la raíz es el propio proyecto
  if (exigeProhibida(paquete.license)) {
    hallazgos.push(`${ruta.replace(/^.*node_modules\//, '')}: ${paquete.license}`);
  }
}

if (hallazgos.length > 0) {
  console.error('Dependencias con licencia prohibida (GPL/AGPL):');
  for (const h of hallazgos) console.error(`  - ${h}`);
  process.exit(1);
}
console.log('Sin dependencias GPL/AGPL en el lockfile.');
