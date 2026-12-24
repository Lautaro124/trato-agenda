import { SetMetadata } from '@nestjs/common';

/**
 * Las partes del panel que el dueño puede abrirle a su equipo. Todo lo que no
 * está acá (plan y pagos, WhatsApp, Mercado Pago, Google, la cuenta, el equipo
 * y el panel de admin) es sólo del dueño. La copia de la web vive en
 * web/src/lib/equipo.ts: mantenerlas sincronizadas.
 */
export const SECCIONES = ['chats', 'agenda', 'ventas', 'rendimiento', 'catalogo', 'soporte', 'asistente'] as const;
export type SeccionEquipo = (typeof SECCIONES)[number];

/** "ver" deja leer; "editar" además deja cambiar. Una sección ausente es sin acceso. */
export const NIVELES = ['ver', 'editar'] as const;
export type NivelAcceso = (typeof NIVELES)[number];

export type Permisos = Partial<Record<SeccionEquipo, NivelAcceso>>;

/**
 * Los roles los define Trato; el dueño ajusta qué ve cada uno (se guarda en
 * `PermisosRolEquipo`). Éstos son los permisos con los que arranca cada rol.
 */
export const ROLES = {
  administracion: {
    nombre: 'Administración',
    permisos: {
      chats: 'editar',
      agenda: 'editar',
      ventas: 'editar',
      rendimiento: 'editar',
      catalogo: 'editar',
      soporte: 'editar',
      asistente: 'editar',
    },
  },
  ventas: {
    nombre: 'Ventas',
    permisos: { chats: 'editar', agenda: 'editar', ventas: 'editar', rendimiento: 'ver', catalogo: 'ver', soporte: 'ver' },
  },
  atencion: {
    nombre: 'Atención',
    permisos: { chats: 'editar', agenda: 'editar', ventas: 'ver', catalogo: 'ver', soporte: 'editar' },
  },
} as const satisfies Record<string, { nombre: string; permisos: Permisos }>;

export type RolEquipo = keyof typeof ROLES;
export const CLAVES_ROL = Object.keys(ROLES) as RolEquipo[];

export function esRol(valor: unknown): valor is RolEquipo {
  return typeof valor === 'string' && Object.hasOwn(ROLES, valor);
}

/**
 * Deja sólo secciones y niveles conocidos. Lo guardado en la base pasa por acá
 * al leerlo: una sección que se quite del catálogo deja de dar acceso.
 */
export function normalizarPermisos(valor: unknown): Permisos {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return {};
  const permisos: Permisos = {};
  for (const seccion of SECCIONES) {
    const nivel = (valor as Record<string, unknown>)[seccion];
    if (nivel === 'ver' || nivel === 'editar') permisos[seccion] = nivel;
  }
  return permisos;
}

/** Los permisos vigentes del rol: los que guardó el dueño o, si no tocó nada, los de fábrica. */
export function permisosDeRol(rol: string, guardados: unknown): Permisos {
  if (guardados !== undefined && guardados !== null) return normalizarPermisos(guardados);
  return esRol(rol) ? { ...ROLES[rol].permisos } : {};
}

/**
 * Qué acepta un endpoint de un miembro del equipo (el dueño pasa siempre):
 * - una sección: GET/HEAD con "ver" o "editar"; el resto, sólo con "editar".
 * - `LECTURA_COMUN`: sólo GET/HEAD, para cualquier miembro (lo que usa toda la
 *   app: la suscripción, el estado de WhatsApp y del asistente).
 * - `CUALQUIER_MIEMBRO`: cualquier método (su sesión, sus notificaciones).
 * Sin marca, el endpoint es sólo del dueño: un controlador nuevo nace cerrado.
 */
export const LECTURA_COMUN = 'lectura_comun' as const;
export const CUALQUIER_MIEMBRO = 'cualquier_miembro' as const;
export type AccesoMiembros = SeccionEquipo | typeof LECTURA_COMUN | typeof CUALQUIER_MIEMBRO;

export const ACCESO_MIEMBROS = 'trato:acceso-miembros';

/** Abre el controlador o el handler a los miembros (ver `AccesoMiembros`). El del handler pisa al de la clase. */
export const Seccion = (acceso: AccesoMiembros) => SetMetadata(ACCESO_MIEMBROS, acceso);

function esLectura(metodo: string): boolean {
  const m = metodo.toUpperCase();
  return m === 'GET' || m === 'HEAD';
}

export function miembroPuede(acceso: AccesoMiembros | undefined, permisos: Permisos, metodo: string): boolean {
  if (acceso === undefined) return false;
  if (acceso === CUALQUIER_MIEMBRO) return true;
  if (acceso === LECTURA_COMUN) return esLectura(metodo);
  const nivel = permisos[acceso];
  if (nivel === 'editar') return true;
  return nivel === 'ver' && esLectura(metodo);
}

/** Lo que la sesión de un miembro deja en la request, al lado del `user` (el dueño). */
export type MiembroDeSesion = {
  id: string;
  nombre: string;
  email: string;
  rol: string;
  permisos: Permisos;
};
