import { describe, expect, it } from 'vitest';
import {
  CUALQUIER_MIEMBRO,
  LECTURA_COMUN,
  ROLES,
  miembroPuede,
  normalizarPermisos,
  permisosDeRol,
} from './permisos.js';

describe('miembroPuede', () => {
  it('sin marca, el endpoint es sólo del dueño', () => {
    expect(miembroPuede(undefined, { chats: 'editar' }, 'GET')).toBe(false);
  });

  it('con "ver" lee pero no cambia', () => {
    expect(miembroPuede('ventas', { ventas: 'ver' }, 'GET')).toBe(true);
    expect(miembroPuede('ventas', { ventas: 'ver' }, 'HEAD')).toBe(true);
    for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(miembroPuede('ventas', { ventas: 'ver' }, metodo)).toBe(false);
    }
  });

  it('con "editar" hace todo en su sección y nada en otra', () => {
    expect(miembroPuede('catalogo', { catalogo: 'editar' }, 'DELETE')).toBe(true);
    expect(miembroPuede('ventas', { catalogo: 'editar' }, 'GET')).toBe(false);
  });

  it('la lectura común es sólo GET; cualquier miembro, todo', () => {
    expect(miembroPuede(LECTURA_COMUN, {}, 'GET')).toBe(true);
    expect(miembroPuede(LECTURA_COMUN, {}, 'POST')).toBe(false);
    expect(miembroPuede(CUALQUIER_MIEMBRO, {}, 'POST')).toBe(true);
  });
});

describe('permisos de un rol', () => {
  it('sin nada guardado usa los de fábrica', () => {
    expect(permisosDeRol('ventas', undefined)).toEqual(ROLES.ventas.permisos);
    expect(permisosDeRol('ventas', null)).toEqual(ROLES.ventas.permisos);
  });

  it('lo guardado pisa a los de fábrica, aunque quite todo', () => {
    expect(permisosDeRol('administracion', {})).toEqual({});
    expect(permisosDeRol('atencion', { chats: 'ver' })).toEqual({ chats: 'ver' });
  });

  it('un rol que ya no existe no da acceso', () => {
    expect(permisosDeRol('gerencia', undefined)).toEqual({});
  });

  it('descarta secciones y niveles desconocidos', () => {
    expect(normalizarPermisos({ chats: 'editar', plan: 'editar', ventas: 'admin', agenda: 'ver' })).toEqual({
      chats: 'editar',
      agenda: 'ver',
    });
    expect(normalizarPermisos(['chats'])).toEqual({});
    expect(normalizarPermisos('editar')).toEqual({});
  });
});
