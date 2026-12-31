/**
 * Cobertura de una cuenta de servicios: dónde atiende, dónde va a atender y
 * dónde no llega. Los lugares son los del catálogo Georef de envíos
 * (provincia, localidad o barrio de la Ciudad, CP) y la resolución usa el
 * mismo resolvedor determinístico (envios.rules.ts): gana lo más específico
 * (CP > localidad > provincia), un destino parcial alcanza sólo si todo lo
 * que hay adentro recibe la misma respuesta y los homónimos piden provincia.
 *
 * Un partido se marca entero marcando sus localidades, y el cliente puede
 * nombrarlo («¿llegan a Tres de Febrero?»): si todas sus localidades tienen la
 * misma respuesta, ésa es; si no, se pide la localidad.
 *
 * En todo el país, además, el dueño puede dibujar zonas o poner radios desde
 * un punto (geo/zonas.ts). Una zona gana sobre el lugar donde está, y si un
 * lugar tiene una zona con otra respuesta, el lugar solo no alcanza: se pide
 * la calle y la altura, que la API ubica con Georef.
 *
 * Copiado en web/src/lib/cobertura.ts (tipos y topes): mantener los dos iguales.
 */
import {
  claveDeCobertura,
  etiquetaDeCobertura,
  normalizarCobertura,
  resolverEnvio,
  type ConsultaEnvio,
  type DestinoNormalizado,
  type EstadoZona,
  type ResolucionEnvio,
  type ZonaRegla,
} from '../envios/envios.rules.js';
import {
  etiquetaLocalidad,
  interpretarLocalidad,
  interpretarProvincia,
  localidadPorIdOrNull,
  provinciaPorIdOrNull,
  todasLasProvincias,
  type Localidad,
} from '../envios/geo/catalogo.js';
import { normalizar, parsearCodigoPostal } from '../envios/geo/normalizacion.js';
import { nombreAlternativo, variantesDeNombre, type NombreAlternativo } from './geo/nombres-alternativos.js';
import { censalDe, localidadesDentroDe, partidoPorId, partidosConNombre } from './geo/partidos.js';
import {
  MAX_ZONAS,
  areaMetros,
  barrioDePunto,
  barrioGeoPorId,
  cajaDeDepartamentoDeLocalidad,
  cajaDeProvincia,
  dentroDeZona,
  dentroDeLaCiudad,
  validarForma,
  zonaTocaBarrio,
  zonaTocaCaja,
  type FormaZona,
  type Punto,
} from './geo/zonas.js';

export const ESTADOS_COBERTURA = ['atiende', 'proximamente', 'no_llega'] as const;
export type EstadoCobertura = (typeof ESTADOS_COBERTURA)[number];
export const NIVELES_COBERTURA = ['provincia', 'localidad', 'cp'] as const;
export type NivelCobertura = (typeof NIVELES_COBERTURA)[number];
/** Qué responde el asistente de un lugar que el dueño no marcó. */
export const ACCIONES_SIN_MARCAR = ['derivar', 'no_llega'] as const;
export type AccionSinMarcar = (typeof ACCIONES_SIN_MARCAR)[number];

export const MAX_LUGARES = 2_000;
export const LARGO_MAX_PROXIMAMENTE = 40;
export const LARGO_MAX_NOMBRE_ZONA = 40;
export const LARGO_MAX_BASE = 120;
export const CABA = '02';

export type LugarRegla = {
  nivel: NivelCobertura;
  provinciaId: string;
  localidadId: string | null;
  cp: string | null;
  estado: EstadoCobertura;
};

export type ConfigCobertura = {
  sinMarcar: AccionSinMarcar;
  proximamenteDesde: string | null;
};

export const CONFIG_POR_DEFECTO: ConfigCobertura = { sinMarcar: 'derivar', proximamenteDesde: null };

export type LugarNormalizado = LugarRegla & { clave: string };

/** Una zona dibujada o un radio, con su respuesta. `base` es la dirección que escribió el dueño para un radio. */
export type ZonaCoberturaRegla = {
  nombre: string;
  estado: EstadoCobertura;
  forma: FormaZona;
  base: string | null;
};

/** Valida las zonas que manda el panel: forma adentro del país, nombre y estado. */
export function validarZonas(
  zonas: readonly ZonaCoberturaRegla[],
): { ok: true; zonas: ZonaCoberturaRegla[] } | { ok: false; problema: string } {
  if (zonas.length > MAX_ZONAS) return { ok: false, problema: `Podés tener hasta ${MAX_ZONAS} zonas y radios.` };
  const limpias: ZonaCoberturaRegla[] = [];
  for (const zona of zonas) {
    if (!ESTADOS_COBERTURA.includes(zona.estado)) return { ok: false, problema: 'Hay una zona con un estado desconocido.' };
    const nombre = zona.nombre?.replace(/\s+/g, ' ').trim() ?? '';
    if (!nombre) return { ok: false, problema: 'Cada zona necesita un nombre.' };
    if (nombre.length > LARGO_MAX_NOMBRE_ZONA) {
      return { ok: false, problema: `El nombre de una zona puede tener hasta ${LARGO_MAX_NOMBRE_ZONA} caracteres.` };
    }
    const forma = validarForma(zona.forma);
    if (typeof forma === 'string') return { ok: false, problema: `«${nombre}»: ${forma}` };
    const base = forma.tipo === 'radio' ? zona.base?.replace(/\s+/g, ' ').trim().slice(0, LARGO_MAX_BASE) || null : null;
    limpias.push({ nombre, estado: zona.estado, forma, base });
  }
  return { ok: true, zonas: limpias };
}

/**
 * Valida y normaliza lo que manda el panel. Un lugar repetido es un error:
 * el panel manda cada uno una sola vez, con su estado.
 */
export function validarCobertura(
  config: ConfigCobertura,
  lugares: readonly LugarRegla[],
): { ok: true; config: ConfigCobertura; lugares: LugarNormalizado[] } | { ok: false; problema: string } {
  if (!ACCIONES_SIN_MARCAR.includes(config.sinMarcar)) return { ok: false, problema: 'Elegí qué hacer con los lugares sin marcar.' };
  const desde = config.proximamenteDesde?.replace(/\s+/g, ' ').trim() || null;
  if (desde && desde.length > LARGO_MAX_PROXIMAMENTE) {
    return { ok: false, problema: `«Desde cuándo» puede tener hasta ${LARGO_MAX_PROXIMAMENTE} caracteres.` };
  }
  if (lugares.length > MAX_LUGARES) return { ok: false, problema: `Podés marcar hasta ${MAX_LUGARES} lugares.` };
  const vistos = new Set<string>();
  const normalizados: LugarNormalizado[] = [];
  for (const lugar of lugares) {
    if (!ESTADOS_COBERTURA.includes(lugar.estado)) return { ok: false, problema: 'Hay un lugar con un estado desconocido.' };
    if (!NIVELES_COBERTURA.includes(lugar.nivel)) return { ok: false, problema: 'Hay un lugar con un tipo desconocido.' };
    const normalizada = normalizarCobertura({
      nivel: lugar.nivel,
      provinciaId: lugar.provinciaId,
      localidadId: lugar.localidadId,
      cp: lugar.cp,
    });
    if (typeof normalizada === 'string') return { ok: false, problema: normalizada };
    const clave = claveDeCobertura(normalizada);
    if (vistos.has(clave)) return { ok: false, problema: `${etiquetaDeCobertura(normalizada)} está marcado dos veces.` };
    vistos.add(clave);
    normalizados.push({
      nivel: lugar.nivel,
      provinciaId: normalizada.provinciaId!,
      localidadId: normalizada.localidadId,
      cp: normalizada.cp,
      estado: lugar.estado,
      clave,
    });
  }
  return { ok: true, config: { sinMarcar: config.sinMarcar, proximamenteDesde: desde }, lugares: normalizados };
}

export function etiquetaDeLugar(lugar: Pick<LugarRegla, 'nivel' | 'provinciaId' | 'localidadId' | 'cp'>): string {
  return etiquetaDeCobertura(lugar);
}

// ---------------------------------------------------------------- resolución

export type ConsultaCobertura = Pick<ConsultaEnvio, 'provincia' | 'localidad' | 'codigoPostal'> & {
  /** Calle y altura o una esquina: la API la ubica con Georef. */
  direccion?: string;
};

/** Dónde cae una dirección según Georef: provincia, partido y localidad censal (ids). */
export type UbicacionDeDireccion = {
  provinciaId: string | null;
  departamentoId: string | null;
  localidadCensalId: string | null;
};

export type EstadoResolucionCobertura =
  | EstadoCobertura
  | 'sin_marcar'
  | 'falta_dato'
  | 'ubicacion_incierta'
  | 'contradiccion'
  | 'error';

export type ResolucionCobertura = {
  estado: EstadoResolucionCobertura;
  destino: DestinoNormalizado;
  /** Con falta_dato: qué preguntarle al cliente. */
  faltante: ResolucionEnvio['faltante'] | 'direccion';
  /** Lugares para elegir o que tienen respuestas distintas. */
  candidatos: string[];
  detalle: string | null;
  /** Con proximamente: lo que el dueño cargó como "desde cuándo". */
  desde: string | null;
  /** Qué hace el asistente. */
  siguienteAccion: 'informar' | 'pedir_dato' | 'confirmar_ubicacion' | 'derivar';
};

/** Una respuesta que no necesita otro dato del cliente. */
export function esDefinitiva(r: ResolucionCobertura): boolean {
  return r.estado === 'atiende' || r.estado === 'proximamente' || r.estado === 'no_llega' || r.estado === 'sin_marcar';
}

/** Cada estado es una "zona" del resolvedor de envíos: así comparten prioridad y destinos parciales. */
const ESTADO_ZONA: Record<EstadoCobertura, EstadoZona> = {
  atiende: 'tarifa',
  proximamente: 'cotizacion',
  no_llega: 'sin_cobertura',
};
const DE_ZONA: Record<string, EstadoCobertura> = { tarifa: 'atiende', cotizacion: 'proximamente', sin_cobertura: 'no_llega' };

function zonasDe(lugares: readonly LugarRegla[]): ZonaRegla[] {
  return ESTADOS_COBERTURA.map((estado) => ({
    id: estado,
    nombre: estado,
    activa: true,
    estado: ESTADO_ZONA[estado],
    domicilio: true,
    sucursal: false,
    // Una tarifa fija igual para todos: la firma del resolvedor queda sólo con el estado.
    tarifaDomicilioCentavos: estado === 'atiende' ? 0 : null,
    tarifaSucursalCentavos: null,
    gratisDesdeCentavos: null,
    preparacionDias: null,
    transporteDesdeDias: null,
    transporteHastaDias: null,
    diasDespacho: [],
    instrucciones: null,
    coberturas: lugares
      .filter((l) => l.estado === estado)
      .map((l) => ({ nivel: l.nivel, provinciaId: l.provinciaId, localidadId: l.localidadId, cp: l.cp })),
  }));
}

/**
 * Las provincias donde trabaja la cuenta: las de sus lugares y la de cada
 * zona. Desempatan los homónimos y dicen dónde buscar una dirección.
 */
export function provinciasDeLaCuenta(lugares: readonly LugarRegla[], zonas: readonly ZonaCoberturaRegla[]): Set<string> {
  const ids = new Set(lugares.map((l) => l.provinciaId));
  for (const zona of zonas) {
    const provincia = provinciaDeZona(zona.forma);
    if (provincia) ids.add(provincia);
  }
  return ids;
}

/**
 * La provincia de una zona por su centro: la Ciudad por su contorno; si no,
 * la caja más chica que lo contiene (la de Buenos Aires envuelve a la Ciudad,
 * y las de provincias vecinas se pisan en los bordes).
 */
function provinciaDeZona(forma: FormaZona): string | null {
  const centro = centroDeForma(forma);
  if (dentroDeLaCiudad(centro)) return CABA;
  let elegida: string | null = null;
  let menor = Infinity;
  for (const p of todasLasProvincias()) {
    const caja = cajaDeProvincia(p.id);
    if (!caja || p.id === CABA) continue;
    const [oeste, sur, este, norte] = caja;
    if (centro[0] < oeste || centro[0] > este || centro[1] < sur || centro[1] > norte) continue;
    const area = (este - oeste) * (norte - sur);
    if (area < menor) {
      menor = area;
      elegida = p.id;
    }
  }
  return elegida;
}

function centroDeForma(forma: FormaZona): Punto {
  if (forma.tipo === 'radio') return forma.centro;
  const n = forma.puntos.length || 1;
  return [forma.puntos.reduce((s, p) => s + p[0], 0) / n, forma.puntos.reduce((s, p) => s + p[1], 0) / n];
}

/**
 * Si el negocio presta servicios en el lugar que dijo el cliente. Nunca
 * elige un lugar dudoso: si el dato no alcanza dice cuál falta, y lo no
 * marcado sigue lo que eligió el dueño (derivar o "no llego").
 *
 * El lugar puede venir con su nombre oficial, con uno alternativo («Palermo
 * Soho», «General Sarmiento», ver geo/nombres-alternativos.ts) o como partido.
 * Si el nombre existe en varias provincias, se prefieren las de la cuenta.
 *
 * Con `punto` (la dirección del cliente ya ubicada) manda la zona más chica
 * que lo contiene; si no cae en ninguna, el barrio de la Ciudad donde está o,
 * en el resto del país, la localidad donde la ubicó Georef (`ubicacion`). Sin
 * punto, un lugar que toca una zona con otra respuesta pide la dirección.
 */
export function resolverCobertura(
  config: ConfigCobertura | null,
  lugares: readonly LugarRegla[],
  consulta: ConsultaCobertura,
  zonas: readonly ZonaCoberturaRegla[] = [],
  punto: Punto | null = null,
  ubicacion: UbicacionDeDireccion | null = null,
): ResolucionCobertura {
  const cfg = config ?? CONFIG_POR_DEFECTO;
  const porLugar = resolverLugarOPartido(cfg, lugares, consulta, provinciasDeLaCuenta(lugares, zonas));
  if (punto) return resolverPunto(cfg, lugares, consulta, zonas, punto, ubicacion, porLugar.resolucion);
  const r = porLugar.resolucion;
  if (zonas.length === 0 || !esDefinitiva(r)) return r;
  const toca = porLugar.toca ?? ((forma: FormaZona) => zonaTocaLugar(forma, r.destino));
  if (!zonas.some((z) => z.estado !== r.estado && toca(z.forma))) return r;
  return { ...r, estado: 'falta_dato', faltante: 'direccion', candidatos: [], desde: null, siguienteAccion: 'pedir_dato' };
}

/** Si la zona puede tener una parte en el lugar: el contorno del barrio en la Ciudad, la caja del partido o la provincia afuera. */
function zonaTocaLugar(forma: FormaZona, destino: DestinoNormalizado): boolean {
  if (destino.provinciaId === CABA) {
    const barrio = barrioGeoPorId(destino.localidadId);
    if (barrio) return zonaTocaBarrio(forma, barrio);
  }
  const caja = cajaDeDepartamentoDeLocalidad(destino.localidadId) ?? cajaDeProvincia(destino.provinciaId);
  // Sin lugar conocido, cualquier zona con otra respuesta puede ser la del cliente.
  return caja ? zonaTocaCaja(forma, caja) : true;
}

/** Si una zona toca alguno de estos lugares (los de un grupo: barrios, un partido). */
function tocaAlguno(provinciaId: string, localidadIds: readonly string[]): (forma: FormaZona) => boolean {
  return (forma) =>
    localidadIds.some((id) => {
      const barrio = provinciaId === CABA ? barrioGeoPorId(id) : null;
      if (barrio) return zonaTocaBarrio(forma, barrio);
      const caja = cajaDeDepartamentoDeLocalidad(id) ?? cajaDeProvincia(provinciaId);
      return caja ? zonaTocaCaja(forma, caja) : true;
    });
}

function resolverPunto(
  cfg: ConfigCobertura,
  lugares: readonly LugarRegla[],
  consulta: ConsultaCobertura,
  zonas: readonly ZonaCoberturaRegla[],
  punto: Punto,
  ubicacion: UbicacionDeDireccion | null,
  porLugar: ResolucionCobertura,
): ResolucionCobertura {
  const barrio = barrioDePunto(punto);
  const zona = zonas
    .filter((z) => dentroDeZona(punto, z.forma))
    .sort((a, b) => areaMetros(a.forma) - areaMetros(b.forma))[0];
  const ciudad = provinciaPorIdOrNull(CABA)?.nombre ?? 'Ciudad Autónoma de Buenos Aires';
  // Fuera de la Ciudad, la localidad donde la ubicó Georef (no la que dijo el cliente, si no coinciden).
  const dondeCae = !barrio && ubicacion?.provinciaId && ubicacion.provinciaId !== CABA ? resolverUbicacion(cfg, lugares, consulta, ubicacion, porLugar) : null;
  if (zona) {
    return {
      estado: zona.estado,
      destino: barrio
        ? { provinciaId: CABA, provincia: ciudad, localidadId: barrio.id, localidad: barrio.nombre, cp: null }
        : (dondeCae?.destino ?? porLugar.destino),
      faltante: null,
      candidatos: [],
      detalle: null,
      desde: zona.estado === 'proximamente' ? cfg.proximamenteDesde : null,
      siguienteAccion: 'informar',
    };
  }
  // En la Ciudad responde el barrio donde cae la dirección (no el que dijo el cliente).
  if (barrio) {
    return resolverLugares(cfg, lugares, {
      provincia: ciudad,
      localidad: barrio.nombre,
      ...(consulta.codigoPostal ? { codigoPostal: consulta.codigoPostal } : {}),
    });
  }
  return dondeCae ?? porLugar;
}

/**
 * La respuesta en la localidad censal donde cae la dirección (con las
 * localidades que tiene adentro) o, si no está en el catálogo, en su partido.
 * Si el cliente nombró una localidad de ahí, vale la suya: Georef sólo da la
 * censal, y en el conurbano una censal es un partido entero.
 */
function resolverUbicacion(
  cfg: ConfigCobertura,
  lugares: readonly LugarRegla[],
  consulta: ConsultaCobertura,
  ubicacion: UbicacionDeDireccion,
  porLugar: ResolucionCobertura,
): ResolucionCobertura {
  const provinciaId = ubicacion.provinciaId!;
  // Con códigos postales marcados en la provincia, la localidad sola no alcanza: sigue lo que dijo el cliente.
  if (lugares.some((l) => l.nivel === 'cp' && l.provinciaId === provinciaId)) return porLugar;
  const grupo = grupoDeUbicacion(ubicacion);
  const nombrada = porLugar.destino.localidadId;
  if (grupo) {
    if (nombrada && grupo.localidadIds.includes(nombrada) && esDefinitiva(porLugar)) return porLugar;
    return resolverGrupo(cfg, lugares, { ...grupo, faltante: 'localidad' });
  }
  if (esDefinitiva(porLugar) && porLugar.destino.provinciaId === provinciaId) return porLugar;
  const provincia = provinciaPorIdOrNull(provinciaId)?.nombre;
  return provincia ? resolverLugares(cfg, lugares, { provincia }) : porLugar;
}

function grupoDeUbicacion(u: UbicacionDeDireccion): Omit<Grupo, 'faltante'> | null {
  const censal = localidadPorIdOrNull(u.localidadCensalId);
  if (censal && censal.provinciaId === u.provinciaId) {
    const adentro = localidadesDentroDe(censal.id);
    return {
      nombre: censal.nombre,
      provinciaId: censal.provinciaId,
      localidadId: censal.id,
      localidadIds: [censal.id, ...adentro],
      opciones: nombresDe(adentro.length > 0 ? adentro : [censal.id]),
    };
  }
  const partido = partidoPorId(u.departamentoId);
  if (partido && partido.provinciaId === u.provinciaId) {
    return { nombre: partido.nombre, provinciaId: partido.provinciaId, localidadId: null, localidadIds: partido.localidadIds, opciones: nombresDe(partido.localidadIds) };
  }
  return null;
}

function nombresDe(ids: readonly string[]): string[] {
  return ids.map((id) => localidadPorIdOrNull(id)?.nombre).filter((n): n is string => Boolean(n));
}

/** Lo marcado explícitamente para una localidad. */
function marcaDe(lugares: readonly LugarRegla[], localidadId: string): EstadoCobertura | null {
  return lugares.find((l) => l.nivel === 'localidad' && l.localidadId === localidadId)?.estado ?? null;
}

/**
 * El estado de una localidad: el suyo, el de la localidad censal que la
 * contiene (Caseros hereda lo de Tres de Febrero) o el de su provincia. Los CP
 * no entran (ver los llamadores).
 */
function estadoHeredado(lugares: readonly LugarRegla[], provinciaId: string, localidadId: string): EstadoCobertura | null {
  const censal = censalDe(localidadId);
  return (
    marcaDe(lugares, localidadId) ??
    (censal ? marcaDe(lugares, censal) : null) ??
    lugares.find((l) => l.nivel === 'provincia' && l.provinciaId === provinciaId)?.estado ??
    null
  );
}

type PorLugar = {
  resolucion: ResolucionCobertura;
  /** Qué zonas tocan el lugar, si no alcanza con su destino (un grupo de barrios o un partido). */
  toca: ((forma: FormaZona) => boolean) | null;
};

/**
 * Lo que dijo el cliente, en este orden: el nombre oficial de una localidad
 * (también con abreviaturas, «Gral.», o «barrio» adelante), un nombre
 * alternativo, o un partido. Un nombre oficial que sólo está en provincias
 * donde la cuenta no marcó nada se confirma antes de responder: «Barrio Norte»
 * existe en Río Negro, pero casi siempre es el de la Ciudad.
 */
function resolverLugarOPartido(
  cfg: ConfigCobertura,
  lugares: readonly LugarRegla[],
  consulta: ConsultaCobertura,
  cuenta: ReadonlySet<string>,
): PorLugar {
  const directa = (c: ConsultaCobertura = consulta): PorLugar => ({ resolucion: resolverLugares(cfg, lugares, c), toca: null });
  const texto = consulta.localidad?.trim();
  if (!texto) return directa();
  const provincias = consulta.provincia ? interpretarProvincia(consulta.provincia).exactas.map((p) => p.id) : undefined;
  if (provincias && provincias.length === 0) return directa();

  let oficial: { variante: string; exactas: Localidad[]; enOtraProvincia: boolean } | null = null;
  for (const variante of variantesDeNombre(texto)) {
    const l = interpretarLocalidad(variante, provincias);
    if (l.exactas.length > 0 || l.enOtraProvincia.length > 0) {
      oficial = { variante, exactas: l.exactas, enOtraProvincia: l.enOtraProvincia.length > 0 };
      break;
    }
  }
  let alternativo = nombreAlternativo(texto);
  if (alternativo && provincias && !provincias.includes(alternativo.provinciaId)) alternativo = null;

  if (oficial && oficial.exactas.length > 0) {
    if (!alternativo) return resolverOficial(cfg, lugares, { ...consulta, localidad: oficial.variante }, oficial.exactas, provincias, cuenta);
    // Compiten: si el nombre oficial está donde trabaja la cuenta, se pregunta cuál es.
    const compiten = oficial.exactas.filter((l) => cuenta.has(l.provinciaId) && l.provinciaId !== alternativo!.provinciaId);
    if (compiten.length > 0) {
      const delAlternativo = `${alternativo.nombre} (${provinciaPorIdOrNull(alternativo.provinciaId)?.nombre ?? ''})`;
      return { resolucion: pedirProvincia(texto, [...compiten.map((l) => etiquetaLocalidad(l, true)), delAlternativo]), toca: null };
    }
    return resolverAlternativo(cfg, lugares, consulta, alternativo, cuenta);
  }
  if (alternativo) return resolverAlternativo(cfg, lugares, consulta, alternativo, cuenta);
  // Está en otra provincia que la que dijo el cliente: el resolvedor común lo dice.
  if (oficial) return directa({ ...consulta, localidad: oficial.variante });

  for (const variante of variantesDeNombre(texto)) {
    let encontrados = partidosConNombre(variante, provincias);
    if (encontrados.length > 1 && !provincias) {
      const enCuenta = encontrados.filter((p) => cuenta.has(p.provinciaId));
      if (enCuenta.length === 1) encontrados = enCuenta;
    }
    if (encontrados.length === 0) continue;
    if (encontrados.length > 1) break;
    const partido = encontrados[0];
    if (lugares.some((l) => l.nivel === 'cp' && l.provinciaId === partido.provinciaId)) return directa();
    return {
      resolucion: resolverGrupo(cfg, lugares, {
        nombre: partido.nombre,
        provinciaId: partido.provinciaId,
        localidadId: null,
        localidadIds: partido.localidadIds,
        opciones: nombresDe(partido.localidadIds),
        faltante: 'localidad',
      }),
      toca: tocaAlguno(partido.provinciaId, partido.localidadIds),
    };
  }
  return directa();
}

/** Un nombre oficial: homónimos (las provincias de la cuenta primero) y las localidades que contiene una censal. */
function resolverOficial(
  cfg: ConfigCobertura,
  lugares: readonly LugarRegla[],
  consulta: ConsultaCobertura,
  exactas: readonly Localidad[],
  provincias: readonly string[] | undefined,
  cuenta: ReadonlySet<string>,
): PorLugar {
  let candidatas = exactas;
  if (!provincias && cuenta.size > 0) {
    const enCuenta = exactas.filter((l) => cuenta.has(l.provinciaId));
    if (enCuenta.length > 0) candidatas = enCuenta;
    // Sólo existe donde la cuenta no marcó nada: antes de derivar o negar, se confirma que es ahí.
    else if (exactas.every((l) => sinNadaMarcado(lugares, l))) return { resolucion: confirmarOtraProvincia(exactas), toca: null };
  }
  const provinciasCandidatas = [...new Set(candidatas.map((l) => l.provinciaId))];
  const precisa =
    candidatas.length < exactas.length && provinciasCandidatas.length === 1
      ? { ...consulta, provincia: provinciaPorIdOrNull(provinciasCandidatas[0])?.nombre ?? consulta.provincia }
      : consulta;
  if (candidatas.length !== 1) return { resolucion: resolverLugares(cfg, lugares, precisa), toca: null };
  const unica = candidatas[0];
  if (lugares.some((l) => l.nivel === 'cp' && l.provinciaId === unica.provinciaId)) {
    return { resolucion: resolverLugares(cfg, lugares, precisa), toca: null };
  }
  const adentro = localidadesDentroDe(unica.id);
  if (adentro.length === 0 && !censalDe(unica.id)) return { resolucion: resolverLugares(cfg, lugares, precisa), toca: null };
  // Una censal con localidades adentro (Tres de Febrero, La Plata) o una localidad que hereda de su censal.
  const ids = [unica.id, ...adentro];
  return {
    resolucion: resolverGrupo(cfg, lugares, {
      nombre: unica.nombre,
      provinciaId: unica.provinciaId,
      localidadId: unica.id,
      localidadIds: ids,
      opciones: nombresDe(adentro),
      faltante: 'localidad',
    }),
    toca: tocaAlguno(unica.provinciaId, ids),
  };
}

/** Ni la localidad, ni su censal, ni su provincia, ni un CP de su provincia están marcados. */
function sinNadaMarcado(lugares: readonly LugarRegla[], localidad: Localidad): boolean {
  return (
    estadoHeredado(lugares, localidad.provinciaId, localidad.id) === null &&
    !lugares.some((l) => l.nivel === 'cp' && l.provinciaId === localidad.provinciaId)
  );
}

function resolverAlternativo(
  cfg: ConfigCobertura,
  lugares: readonly LugarRegla[],
  consulta: ConsultaCobertura,
  alternativo: NombreAlternativo,
  cuenta: ReadonlySet<string>,
): PorLugar {
  const provincia = provinciaPorIdOrNull(alternativo.provinciaId)?.nombre ?? consulta.provincia;
  if (alternativo.provincia) {
    const { localidad: _localidad, ...resto } = consulta;
    return { resolucion: resolverLugares(cfg, lugares, { ...resto, provincia }), toca: null };
  }
  if (alternativo.localidadIds.length === 1) {
    const oficial = localidadPorIdOrNull(alternativo.localidadIds[0]);
    if (oficial) return resolverLugarOPartido(cfg, lugares, { ...consulta, localidad: oficial.nombre, provincia: provincia ?? undefined }, cuenta);
  }
  const toca = tocaAlguno(alternativo.provinciaId, alternativo.localidadIds);
  if (lugares.some((l) => l.nivel === 'cp' && l.provinciaId === alternativo.provinciaId)) {
    // Con códigos postales marcados, un grupo de lugares no alcanza: la dirección en la Ciudad, el CP afuera.
    return {
      resolucion: {
        estado: 'falta_dato',
        destino: { provinciaId: alternativo.provinciaId, provincia: provincia ?? null, localidadId: null, localidad: alternativo.nombre, cp: null },
        faltante: alternativo.provinciaId === CABA ? 'direccion' : 'codigo_postal',
        candidatos: [],
        detalle: null,
        desde: null,
        siguienteAccion: 'pedir_dato',
      },
      toca,
    };
  }
  return {
    resolucion: resolverGrupo(cfg, lugares, {
      nombre: alternativo.nombre,
      provinciaId: alternativo.provinciaId,
      localidadId: null,
      localidadIds: alternativo.localidadIds,
      opciones: alternativo.opciones,
      // En la Ciudad, la dirección dice el barrio exacto; afuera se elige la localidad.
      faltante: alternativo.provinciaId === CABA ? 'direccion' : 'localidad',
    }),
    toca,
  };
}

function sinDestino(localidad: string | null): DestinoNormalizado {
  return { provinciaId: null, provincia: null, localidadId: null, localidad, cp: null };
}

function pedirProvincia(dicho: string, candidatos: string[]): ResolucionCobertura {
  return {
    estado: 'falta_dato',
    destino: sinDestino(dicho),
    faltante: 'provincia',
    candidatos,
    detalle: null,
    desde: null,
    siguienteAccion: 'pedir_dato',
  };
}

function confirmarOtraProvincia(exactas: readonly Localidad[]): ResolucionCobertura {
  const etiquetas = exactas.slice(0, 5).map((l) => etiquetaLocalidad(l, true));
  return {
    estado: 'ubicacion_incierta',
    destino: sinDestino(exactas[0]?.nombre ?? null),
    faltante: null,
    candidatos: etiquetas,
    detalle:
      exactas.length === 1
        ? `el único lugar con ese nombre es ${etiquetas[0]}, lejos de donde trabaja el negocio: preguntale si es ahí o, si no, el barrio o la localidad oficial, o la dirección`
        : 'los lugares con ese nombre están lejos de donde trabaja el negocio: preguntale cuál es o, si no, el barrio o la localidad oficial, o la dirección',
    desde: null,
    siguienteAccion: 'confirmar_ubicacion',
  };
}

type Grupo = {
  /** Cómo se lo nombra al responder. */
  nombre: string;
  provinciaId: string;
  /** El id del destino si el grupo es una localidad (una censal con las suyas adentro). */
  localidadId: string | null;
  localidadIds: readonly string[];
  /** Lo que se le ofrece elegir si las respuestas difieren. */
  opciones: readonly string[];
  /** Qué se pide si las respuestas difieren: la localidad o, en la Ciudad, la dirección. */
  faltante: 'localidad' | 'direccion';
};

/** Un partido, un grupo de barrios o una censal: si todos sus lugares tienen la misma respuesta, ésa es; si no, se pide lo que falta. */
function resolverGrupo(cfg: ConfigCobertura, lugares: readonly LugarRegla[], grupo: Grupo): ResolucionCobertura {
  const destino: DestinoNormalizado = {
    provinciaId: grupo.provinciaId,
    provincia: provinciaPorIdOrNull(grupo.provinciaId)?.nombre ?? null,
    localidadId: grupo.localidadId,
    localidad: grupo.nombre,
    cp: null,
  };
  const base = { destino, faltante: null, candidatos: [], detalle: null, desde: null };
  const estados = grupo.localidadIds.map((id) => estadoHeredado(lugares, grupo.provinciaId, id));
  if (estados.some((e) => e !== estados[0])) {
    const candidatos = grupo.faltante === 'localidad' ? grupo.opciones.slice(0, 8) : [];
    return { ...base, estado: 'falta_dato', faltante: grupo.faltante, candidatos, siguienteAccion: 'pedir_dato' };
  }
  const estado = estados[0] ?? null;
  if (estado === null) {
    return cfg.sinMarcar === 'no_llega'
      ? { ...base, estado: 'no_llega', siguienteAccion: 'informar' }
      : { ...base, estado: 'sin_marcar', siguienteAccion: 'derivar' };
  }
  return { ...base, estado, desde: estado === 'proximamente' ? cfg.proximamenteDesde : null, siguienteAccion: 'informar' };
}

/**
 * Lo que el cliente escribió junto con la dirección («Av. San Martín 2500,
 * Caseros»): la localidad, la provincia o el CP que reconoce el catálogo se
 * separan; lo demás queda en la dirección.
 */
export function separarLugarDeDireccion(consulta: ConsultaCobertura): ConsultaCobertura {
  const direccion = consulta.direccion?.trim();
  if (!direccion || !direccion.includes(',')) return consulta;
  const [calle, ...partes] = direccion.split(',').map((p) => p.trim());
  const separada: ConsultaCobertura = { ...consulta };
  const quedan = [calle];
  for (const parte of partes) {
    if (!parte) continue;
    const normalizada = normalizar(parte);
    if (normalizada === 'argentina' || normalizada === 'buenos aires') continue;
    if (!separada.codigoPostal && parsearCodigoPostal(parte)) {
      separada.codigoPostal = parte;
      continue;
    }
    const provincia = interpretarProvincia(parte).exactas;
    if (!separada.provincia && provincia.length === 1) {
      separada.provincia = parte;
      // «Belgrano 300, Córdoba»: en una dirección, casi siempre es la ciudad con el nombre de la provincia.
      if (!separada.localidad && interpretarLocalidad(parte, [provincia[0].id]).exactas.length === 1) separada.localidad = parte;
      continue;
    }
    if (!separada.localidad && esLugarConocido(parte)) {
      separada.localidad = parte;
      continue;
    }
    quedan.push(parte);
  }
  return { ...separada, direccion: quedan.join(', ') };
}

function esLugarConocido(texto: string): boolean {
  if (nombreAlternativo(texto)) return true;
  return variantesDeNombre(texto).some((v) => interpretarLocalidad(v).exactas.length > 0 || partidosConNombre(v).length > 0);
}

/**
 * Dónde buscar la dirección del cliente con Georef: la provincia del lugar
 * que dijo (o la única de la cuenta) y su localidad fuera de la Ciudad, que
 * Georef usa para elegir entre calles con el mismo nombre.
 */
export function busquedaDeDireccion(
  consulta: ConsultaCobertura,
  sinPunto: ResolucionCobertura,
  lugares: readonly LugarRegla[],
  zonas: readonly ZonaCoberturaRegla[],
): { provinciaId: string | null; localidad: string | null; preferidas: string[] } {
  const cuenta = provinciasDeLaCuenta(lugares, zonas);
  const pedidas = consulta.provincia ? interpretarProvincia(consulta.provincia).exactas : [];
  const provinciaId =
    sinPunto.destino.provinciaId ?? (pedidas.length === 1 ? pedidas[0].id : null) ?? (cuenta.size === 1 ? [...cuenta][0] : null);
  const localidad =
    provinciaId && provinciaId !== CABA
      ? (localidadPorIdOrNull(sinPunto.destino.localidadId)?.nombre ?? consulta.localidad?.trim() ?? null)
      : null;
  return { provinciaId, localidad: localidad || null, preferidas: [...cuenta] };
}

function resolverLugares(cfg: ConfigCobertura, lugares: readonly LugarRegla[], consulta: ConsultaCobertura): ResolucionCobertura {
  const envio = resolverEnvio({ activo: true, pais: 'AR', moneda: 'ARS', sinTarifa: 'derivar' }, zonasDe(lugares), consulta, {
    retiroEnLocal: false,
  });
  const base = {
    destino: envio.destino,
    faltante: envio.faltante,
    candidatos: envio.candidatos,
    detalle: envio.detalle,
    desde: null,
  };
  switch (envio.estado) {
    case 'falta_dato':
      return { ...base, estado: 'falta_dato', siguienteAccion: 'pedir_dato' };
    case 'ubicacion_incierta':
    case 'contradiccion':
      return { ...base, estado: envio.estado, siguienteAccion: 'confirmar_ubicacion' };
    case 'resuelto': {
      const estado = DE_ZONA[envio.modalidades[0]?.estado ?? ''];
      if (estado) {
        return {
          ...base,
          estado,
          desde: estado === 'proximamente' ? cfg.proximamenteDesde : null,
          siguienteAccion: 'informar',
        };
      }
      break;
    }
    case 'sin_configurar':
      return cfg.sinMarcar === 'no_llega'
        ? { ...base, estado: 'no_llega', siguienteAccion: 'informar' }
        : { ...base, estado: 'sin_marcar', siguienteAccion: 'derivar' };
  }
  // conflicto, inactivo o error: no pasan con una sola regla por lugar, pero no se inventa.
  return { ...base, estado: 'error', siguienteAccion: 'derivar' };
}

export function resolucionCoberturaConError(): ResolucionCobertura {
  return {
    estado: 'error',
    destino: { provinciaId: null, provincia: null, localidadId: null, localidad: null, cp: null },
    faltante: null,
    candidatos: [],
    detalle: null,
    desde: null,
    siguienteAccion: 'derivar',
  };
}

/** El resultado de consultar_cobertura en palabras para el modelo. El lugar sale del catálogo, no del cliente. */
export function formatearResolucionCobertura(r: ResolucionCobertura): string {
  const lugar = [r.destino.localidad, r.destino.provincia].filter(Boolean).join(', ') || 'ese lugar';
  const opciones = r.candidatos.length > 0 ? ` Opciones: ${r.candidatos.join('; ')}.` : '';
  switch (r.estado) {
    case 'atiende':
      return `Sí: el negocio presta servicios en ${lugar}. Seguí con lo que necesita el cliente.`;
    case 'proximamente':
      return (
        `Todavía no: el negocio planea llegar a ${lugar}${r.desde ? ` (desde ${r.desde})` : ''}, pero hoy no presta servicios ahí. ` +
        'Decíselo sin prometer una fecha que no esté acá y ofrecé que el equipo le avise.'
      );
    case 'no_llega':
      return `No: el negocio no presta servicios en ${lugar}. Decíselo con amabilidad y no ofrezcas agendar ni vender un servicio ahí.`;
    case 'sin_marcar':
      return `El negocio no cargó si atiende en ${lugar}: no lo afirmes ni lo niegues. Pasáselo al equipo con derivar_consulta.`;
    case 'falta_dato': {
      if (r.faltante === 'direccion') {
        return (
          `En ${lugar} la respuesta depende de la cuadra: preguntale al cliente la calle y la altura (o la esquina) ` +
          'donde necesita el servicio y volvé a llamar consultar_cobertura con la dirección.'
        );
      }
      const dato = r.faltante === 'codigo_postal' ? 'el código postal' : r.faltante === 'provincia' ? 'la provincia' : 'la localidad o el barrio';
      return `Falta un dato para saberlo: preguntale al cliente ${dato} y volvé a llamar consultar_cobertura.${opciones}`;
    }
    case 'ubicacion_incierta':
    case 'contradiccion':
      return `No se reconoce el lugar con seguridad${r.detalle ? ` (${r.detalle})` : ''}. Pedile al cliente que lo confirme.${opciones}`;
    case 'error':
      return 'No se pudo consultar la cobertura: no lo afirmes ni lo niegues. Pasáselo al equipo con derivar_consulta.';
  }
}
