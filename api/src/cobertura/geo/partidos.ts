/**
 * Los partidos y departamentos del catálogo de Georef, armados con sus
 * localidades: el panel marca un partido entero marcando todas sus
 * localidades, y el asistente reconoce el partido cuando el cliente lo nombra
 * y no hay una localidad que se llame igual («¿llegan a Tres de Febrero?»).
 */
import { LOCALIDADES } from '../../envios/geo/georef-ar.data.js';
import { normalizar } from '../../envios/geo/normalizacion.js';

export type Partido = { id: string; nombre: string; provinciaId: string; localidadIds: string[] };

const partidos = new Map<string, Partido>();
for (const [id, , provinciaId, departamento] of LOCALIDADES) {
  if (!departamento || id.length < 5) continue;
  const partidoId = id.slice(0, 5);
  const partido = partidos.get(partidoId) ?? { id: partidoId, nombre: departamento, provinciaId, localidadIds: [] };
  partido.localidadIds.push(id);
  partidos.set(partidoId, partido);
}

const porNombre = new Map<string, Partido[]>();
for (const p of partidos.values()) {
  const clave = normalizar(p.nombre);
  porNombre.set(clave, [...(porNombre.get(clave) ?? []), p]);
}

/** Los partidos con ese nombre exacto (sin «partido de» adelante), dentro de las provincias pedidas si hay. */
export function partidosConNombre(texto: string, provinciaIds?: readonly string[]): Partido[] {
  const clave = normalizar(texto).replace(/^(partido|departamento|depto\.?) (de )?/, '');
  const todos = porNombre.get(clave) ?? [];
  return provinciaIds && provinciaIds.length > 0 ? todos.filter((p) => provinciaIds.includes(p.provinciaId)) : todos;
}

export function partidoPorId(id: string | null | undefined): Partido | null {
  return (id && partidos.get(id)) || null;
}

/**
 * Las localidades de 10 dígitos están adentro de una localidad censal (8
 * dígitos) cuando su id empieza con el de ella: Caseros (0684001001) está en
 * Tres de Febrero (06840010), Abasto (0644103001) en La Plata (06441030).
 */
const ids = new Set(LOCALIDADES.map(([id]) => id));
const hijas = new Map<string, string[]>();
for (const [id] of LOCALIDADES) {
  if (id.length !== 10 || !ids.has(id.slice(0, 8))) continue;
  const censal = id.slice(0, 8);
  hijas.set(censal, [...(hijas.get(censal) ?? []), id]);
}

/** La localidad censal que contiene a esta, si está en el catálogo. */
export function censalDe(localidadId: string): string | null {
  return localidadId.length === 10 && ids.has(localidadId.slice(0, 8)) ? localidadId.slice(0, 8) : null;
}

/** Las localidades que están adentro de una censal (vacío si no tiene). */
export function localidadesDentroDe(censalId: string): readonly string[] {
  return hijas.get(censalId) ?? [];
}
