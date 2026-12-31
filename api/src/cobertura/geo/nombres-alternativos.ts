/**
 * Los nombres con los que la gente dice un lugar y que no están en el
 * catálogo de Georef: los barrios informales de la Ciudad («Palermo Soho»,
 * «Barrio Norte», «Once»), los nombres de siempre («La Boca», «Capital
 * Federal»), los partidos que se dividieron («General Sarmiento») y los
 * nombres cortos de ciudades («Bariloche»). Es una tabla fija: nunca se elige
 * un lugar por parecido. Si un nombre abarca varios lugares, el resolvedor
 * pregunta lo que falta cuando las respuestas difieren.
 *
 * Cada destino se busca en el catálogo al cargar el módulo; los tests
 * (nombres-alternativos.spec.ts) comprueban que todos existen.
 */
import { interpretarLocalidad, localidadPorIdOrNull, provinciaPorIdOrNull } from '../../envios/geo/catalogo.js';
import { normalizar } from '../../envios/geo/normalizacion.js';
import { partidosConNombre } from './partidos.js';

const CABA = '02';
const BUENOS_AIRES = '06';

type Destino =
  | { provinciaId: string; localidad: string }
  | { provinciaId: string; partido: string }
  | { provinciaId: string; provincia: true };

const barrios = (...nombres: string[]): Destino[] => nombres.map((localidad) => ({ provinciaId: CABA, localidad }));

/** Nombre alternativo (como lo dice la gente) → lugares del catálogo. */
const TABLA: ReadonlyArray<readonly [readonly string[], readonly Destino[]]> = [
  // Ciudad: barrios informales y nombres de siempre.
  [
    [
      'palermo soho',
      'palermo viejo',
      'palermo hollywood',
      'palermo chico',
      'palermo nuevo',
      'palermo botanico',
      'palermo pacifico',
      'las canitas',
      'barrio parque',
      'villa freud',
    ],
    barrios('Palermo'),
  ],
  [['alto palermo'], barrios('Palermo', 'Recoleta')],
  [['barrio norte'], barrios('Recoleta', 'Retiro')],
  [['once', 'plaza once', 'plaza miserere'], barrios('Balvanera')],
  [['abasto'], barrios('Balvanera', 'Almagro')],
  [['congreso'], barrios('Balvanera', 'Monserrat', 'San Nicolás')],
  [['microcentro', 'centro porteno'], barrios('San Nicolás', 'Monserrat')],
  [['tribunales'], barrios('San Nicolás')],
  [['catalinas', 'catalinas norte'], barrios('Retiro')],
  [['belgrano r', 'belgrano c', 'bajo belgrano', 'barrio chino'], barrios('Belgrano')],
  [['la boca'], barrios('Boca')],
  [['montserrat'], barrios('Monserrat')],
  [['pompeya'], barrios('Nueva Pompeya')],
  [['la paternal'], barrios('Paternal')],
  [['parque centenario'], barrios('Caballito', 'Almagro', 'Villa Crespo')],
  [['primera junta'], barrios('Caballito')],
  [['bajo flores'], barrios('Flores')],
  [['lugano'], barrios('Villa Lugano')],
  [['soldati'], barrios('Villa Soldati')],
  [['devoto'], barrios('Villa Devoto')],
  [['urquiza'], barrios('Villa Urquiza')],
  [['crespo'], barrios('Villa Crespo')],
  [['madero'], barrios('Puerto Madero')],
  [['velez'], barrios('Vélez Sarsfield')],
  [['santa rita'], barrios('Villa Santa Rita')],
  [
    [
      'capital federal',
      'cap fed',
      'capfed',
      'caba',
      'ciudad autonoma',
      'ciudad autonoma de buenos aires',
      'buenos aires capital',
      'bs as capital',
    ],
    [{ provinciaId: CABA, provincia: true }],
  ],
  // Provincia de Buenos Aires: partidos que se dividieron y nombres cortos.
  [
    ['general sarmiento'],
    [
      { provinciaId: BUENOS_AIRES, partido: 'San Miguel' },
      { provinciaId: BUENOS_AIRES, partido: 'José C. Paz' },
      { provinciaId: BUENOS_AIRES, partido: 'Malvinas Argentinas' },
    ],
  ],
  [['3 de febrero'], [{ provinciaId: BUENOS_AIRES, partido: 'Tres de Febrero' }]],
  [['matanza'], [{ provinciaId: BUENOS_AIRES, partido: 'La Matanza' }]],
  [
    ['palomar'],
    [
      { provinciaId: BUENOS_AIRES, localidad: 'El Palomar' },
      { provinciaId: BUENOS_AIRES, localidad: 'Ciudad Jardín Lomas del Palomar' },
    ],
  ],
  [['ciudad jardin', 'lomas del palomar'], [{ provinciaId: BUENOS_AIRES, localidad: 'Ciudad Jardín Lomas del Palomar' }]],
  [['pacheco'], [{ provinciaId: BUENOS_AIRES, localidad: 'General Pacheco' }]],
  [['mardel', 'mdq'], [{ provinciaId: BUENOS_AIRES, localidad: 'Mar del Plata' }]],
  [['gesell'], [{ provinciaId: BUENOS_AIRES, localidad: 'Villa Gesell' }]],
  [['brandsen'], [{ provinciaId: BUENOS_AIRES, localidad: 'Coronel Brandsen' }]],
  // Otras provincias: nombres cortos de ciudades.
  [['bariloche'], [{ provinciaId: '62', localidad: 'San Carlos de Bariloche' }]],
  [['comodoro'], [{ provinciaId: '26', localidad: 'Comodoro Rivadavia' }]],
  [['madryn'], [{ provinciaId: '26', localidad: 'Puerto Madryn' }]],
  [['carlos paz'], [{ provinciaId: '14', localidad: 'Villa Carlos Paz' }]],
];

/** Lo que significa un nombre alternativo, ya con los ids del catálogo. */
export type NombreAlternativo = {
  /** Cómo se lo nombra al responder: el nombre oficial si es uno solo, si no el que dijo el cliente. */
  nombre: string;
  provinciaId: string;
  /** La provincia entera (CABA por «Capital Federal»). */
  provincia: boolean;
  /** Las localidades que abarca (vacío si es la provincia entera). */
  localidadIds: string[];
  /** Lo que se le ofrece elegir al cliente si las respuestas difieren. */
  opciones: string[];
};

/** Abreviaturas de los nombres de lugares, como token suelto. */
const ABREVIATURAS: Readonly<Record<string, string>> = {
  gral: 'general',
  grl: 'general',
  cnel: 'coronel',
  pte: 'presidente',
  pres: 'presidente',
  tte: 'teniente',
  sta: 'santa',
  sto: 'santo',
  pque: 'parque',
  pq: 'parque',
  nva: 'nueva',
  pto: 'puerto',
  cdad: 'ciudad',
  gdor: 'gobernador',
  dr: 'doctor',
  ing: 'ingeniero',
  vta: 'villa',
  vla: 'villa',
};

/**
 * Las formas de escribir un nombre que vale la pena buscar, de la más fiel a
 * la menos: tal cual, con las abreviaturas escritas enteras («Gral.» →
 * «General», «V.» adelante → «Villa») y sin «barrio» adelante.
 */
export function variantesDeNombre(texto: string): string[] {
  const normalizado = normalizar(texto);
  const tokens = normalizado.split(' ');
  const expandido = tokens.map((t, i) => (i === 0 && t === 'v' && tokens.length > 1 ? 'villa' : (ABREVIATURAS[t] ?? t))).join(' ');
  const variantes = [normalizado, expandido];
  for (const v of [normalizado, expandido]) {
    const sinBarrio = v.replace(/^barrio (de )?/, '');
    if (sinBarrio !== v && sinBarrio.length > 0) variantes.push(sinBarrio);
  }
  return [...new Set(variantes)];
}

const porNombre = new Map<string, NombreAlternativo>();

function resolverDestinos(dicho: string, destinos: readonly Destino[]): NombreAlternativo | null {
  const provinciaId = destinos[0].provinciaId;
  if (destinos.some((d) => d.provinciaId !== provinciaId)) return null;
  if (destinos.some((d) => 'provincia' in d)) {
    const nombre = provinciaPorIdOrNull(provinciaId)?.nombre;
    return nombre ? { nombre, provinciaId, provincia: true, localidadIds: [], opciones: [] } : null;
  }
  const localidadIds: string[] = [];
  const opciones: string[] = [];
  for (const d of destinos) {
    if ('localidad' in d) {
      const encontradas = interpretarLocalidad(d.localidad, [provinciaId]).exactas;
      if (encontradas.length !== 1) return null;
      localidadIds.push(encontradas[0].id);
      opciones.push(encontradas[0].nombre);
    } else if ('partido' in d) {
      const partidos = partidosConNombre(d.partido, [provinciaId]);
      if (partidos.length !== 1) return null;
      localidadIds.push(...partidos[0].localidadIds);
      opciones.push(partidos[0].nombre);
    }
  }
  const unico = destinos.length === 1 ? opciones[0] : null;
  // Un partido solo («3 de Febrero»): se elige entre sus localidades, no entre partidos.
  if (destinos.length === 1 && 'partido' in destinos[0]) {
    opciones.splice(0, opciones.length, ...localidadIds.map((id) => localidadPorIdOrNull(id)?.nombre ?? '').filter(Boolean));
  }
  return { nombre: unico ?? dicho, provinciaId, provincia: false, localidadIds: [...new Set(localidadIds)], opciones };
}

/** Los nombres de la tabla que no se encontraron en el catálogo (para los tests). */
export const NOMBRES_SIN_DESTINO: string[] = [];

for (const [nombres, destinos] of TABLA) {
  for (const nombre of nombres) {
    const clave = normalizar(nombre);
    const resuelto = resolverDestinos(nombre.replace(/\b\p{L}/gu, (c) => c.toUpperCase()), destinos);
    if (!resuelto) {
      NOMBRES_SIN_DESTINO.push(nombre);
      continue;
    }
    porNombre.set(clave, resuelto);
  }
}

/** Qué lugar es un nombre alternativo, probando sus variantes (abreviaturas, «barrio» adelante). */
export function nombreAlternativo(texto: string): NombreAlternativo | null {
  for (const variante of variantesDeNombre(texto)) {
    const encontrado = porNombre.get(variante);
    if (encontrado) return encontrado;
  }
  return null;
}
