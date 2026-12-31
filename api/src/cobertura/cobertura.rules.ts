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
import { interpretarLocalidad, interpretarProvincia, localidadPorIdOrNull, provinciaPorIdOrNull } from '../envios/geo/catalogo.js';
import { partidosConNombre, type Partido } from './geo/partidos.js';
import {
  MAX_ZONAS,
  areaMetros,
  barrioDePunto,
  barrioGeoPorId,
  cajaDeDepartamentoDeLocalidad,
  cajaDeProvincia,
  dentroDeZona,
  validarForma,
  zonaTocaBarrio,
  zonaTocaCaja,
  type Caja,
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
  /** Calle y altura o una esquina: sólo se ubica si la cuenta tiene zonas. */
  direccion?: string;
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
 * Si el negocio presta servicios en el lugar que dijo el cliente. Nunca
 * elige un lugar dudoso: si el dato no alcanza dice cuál falta, y lo no
 * marcado sigue lo que eligió el dueño (derivar o "no llego").
 *
 * Con `punto` (la dirección del cliente ya ubicada) manda la zona más chica
 * que lo contiene y, si no cae en ninguna, el barrio de la Ciudad donde está
 * o el lugar que dijo el cliente. Sin punto, un lugar que toca una zona con
 * otra respuesta pide la dirección.
 */
export function resolverCobertura(
  config: ConfigCobertura | null,
  lugares: readonly LugarRegla[],
  consulta: ConsultaCobertura,
  zonas: readonly ZonaCoberturaRegla[] = [],
  punto: Punto | null = null,
): ResolucionCobertura {
  const cfg = config ?? CONFIG_POR_DEFECTO;
  const porLugar = resolverLugarOPartido(cfg, lugares, consulta);
  if (punto) return resolverPunto(cfg, lugares, consulta, zonas, punto, porLugar.resolucion);
  const r = porLugar.resolucion;
  if (zonas.length === 0) return r;
  if (!['atiende', 'proximamente', 'no_llega', 'sin_marcar'].includes(r.estado)) return r;
  const distinta = zonas.some((z) => z.estado !== r.estado && zonaTocaLugar(z.forma, r.destino, porLugar.cajaPartido));
  if (!distinta) return r;
  return { ...r, estado: 'falta_dato', faltante: 'direccion', desde: null, siguienteAccion: 'pedir_dato' };
}

/** Si la zona puede tener una parte en el lugar: el contorno del barrio en la Ciudad, la caja del partido o la provincia afuera. */
function zonaTocaLugar(forma: FormaZona, destino: DestinoNormalizado, cajaPartido: Caja | null): boolean {
  if (destino.provinciaId === CABA) {
    const barrio = barrioGeoPorId(destino.localidadId);
    if (barrio) return zonaTocaBarrio(forma, barrio);
  }
  const caja = cajaPartido ?? cajaDeDepartamentoDeLocalidad(destino.localidadId) ?? cajaDeProvincia(destino.provinciaId);
  // Sin lugar conocido, cualquier zona con otra respuesta puede ser la del cliente.
  return caja ? zonaTocaCaja(forma, caja) : true;
}

function resolverPunto(
  cfg: ConfigCobertura,
  lugares: readonly LugarRegla[],
  consulta: ConsultaCobertura,
  zonas: readonly ZonaCoberturaRegla[],
  punto: Punto,
  porLugar: ResolucionCobertura,
): ResolucionCobertura {
  const barrio = barrioDePunto(punto);
  const zona = zonas
    .filter((z) => dentroDeZona(punto, z.forma))
    .sort((a, b) => areaMetros(a.forma) - areaMetros(b.forma))[0];
  const ciudad = provinciaPorIdOrNull(CABA)?.nombre ?? 'Ciudad Autónoma de Buenos Aires';
  if (zona) {
    return {
      estado: zona.estado,
      destino: barrio
        ? { provinciaId: CABA, provincia: ciudad, localidadId: barrio.id, localidad: barrio.nombre, cp: null }
        : porLugar.destino,
      faltante: null,
      candidatos: [],
      detalle: null,
      desde: zona.estado === 'proximamente' ? cfg.proximamenteDesde : null,
      siguienteAccion: 'informar',
    };
  }
  // Fuera de las zonas, en la Ciudad responde el barrio donde cae la dirección (no el que dijo el cliente).
  if (barrio) {
    return resolverLugares(cfg, lugares, {
      provincia: ciudad,
      localidad: barrio.nombre,
      ...(consulta.codigoPostal ? { codigoPostal: consulta.codigoPostal } : {}),
    });
  }
  // En el resto del país no hay contornos de localidades: responde el lugar que dijo el cliente.
  return porLugar;
}

/** El estado marcado de una localidad: el suyo o el de su provincia. Los CP no entran (ver resolverPartido). */
function estadoDeLocalidad(lugares: readonly LugarRegla[], provinciaId: string, localidadId: string): EstadoCobertura | null {
  return (
    lugares.find((l) => l.nivel === 'localidad' && l.localidadId === localidadId)?.estado ??
    lugares.find((l) => l.nivel === 'provincia' && l.provinciaId === provinciaId)?.estado ??
    null
  );
}

/**
 * El cliente nombró algo que no es una localidad: si es un partido (uno solo
 * con ese nombre) y todas sus localidades tienen la misma respuesta, ésa es.
 * Con respuestas distintas se pide la localidad. Si la provincia tiene CPs
 * marcados no se arriesga: sigue el resolvedor común.
 */
function resolverLugarOPartido(
  cfg: ConfigCobertura,
  lugares: readonly LugarRegla[],
  consulta: ConsultaCobertura,
): { resolucion: ResolucionCobertura; cajaPartido: Caja | null } {
  const directa = { resolucion: resolverLugares(cfg, lugares, consulta), cajaPartido: null };
  const texto = consulta.localidad?.trim();
  if (!texto) return directa;
  const provincias = consulta.provincia ? interpretarProvincia(consulta.provincia).exactas.map((p) => p.id) : undefined;
  if (provincias && provincias.length === 0) return directa;
  const localidad = interpretarLocalidad(texto, provincias);
  if (localidad.exactas.length > 0 || localidad.enOtraProvincia.length > 0) return directa;
  const encontrados = partidosConNombre(texto, provincias);
  if (encontrados.length !== 1) return directa;
  const partido = encontrados[0];
  if (lugares.some((l) => l.nivel === 'cp' && l.provinciaId === partido.provinciaId)) return directa;
  return { resolucion: resolverPartido(cfg, lugares, partido), cajaPartido: cajaDeDepartamentoDeLocalidad(partido.localidadIds[0]) };
}

function resolverPartido(cfg: ConfigCobertura, lugares: readonly LugarRegla[], partido: Partido): ResolucionCobertura {
  const destino: DestinoNormalizado = {
    provinciaId: partido.provinciaId,
    provincia: provinciaPorIdOrNull(partido.provinciaId)?.nombre ?? null,
    localidadId: null,
    localidad: partido.nombre,
    cp: null,
  };
  const base = { destino, faltante: null, candidatos: [], detalle: null, desde: null };
  const estados = partido.localidadIds.map((id) => estadoDeLocalidad(lugares, partido.provinciaId, id));
  if (estados.some((e) => e !== estados[0])) {
    const candidatos = partido.localidadIds
      .slice(0, 8)
      .map((id) => localidadPorIdOrNull(id)?.nombre)
      .filter((n): n is string => Boolean(n));
    return { ...base, estado: 'falta_dato', faltante: 'localidad', candidatos, siguienteAccion: 'pedir_dato' };
  }
  const estado = estados[0];
  if (estado === null) {
    return cfg.sinMarcar === 'no_llega'
      ? { ...base, estado: 'no_llega', siguienteAccion: 'informar' }
      : { ...base, estado: 'sin_marcar', siguienteAccion: 'derivar' };
  }
  return { ...base, estado, desde: estado === 'proximamente' ? cfg.proximamenteDesde : null, siguienteAccion: 'informar' };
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
