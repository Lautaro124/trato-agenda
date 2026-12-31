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
