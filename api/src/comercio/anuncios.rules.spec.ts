import { describe, expect, it } from 'vitest';
import {
  claveDeLink,
  elegirProducto,
  ganadorPromedio,
  identificarAnuncio,
} from './anuncios.rules.js';

describe('elegirProducto', () => {
  const rinconero = { productoId: 'p-1', nombre: 'Rinconero Brick 3C', codigo: 'RB3' };
  const rinconeroCorto = { productoId: 'p-2', nombre: 'Rinconero brick', codigo: 'RB' };
  const sillon = { productoId: 'p-3', nombre: 'Sillón Nube 3 cuerpos', codigo: 'SN3' };
  const texto = 'Rinconero brick 3c ¡Sillón con envío incluido a todo el país!';

  it('elige el único producto que el anuncio nombra, sin importar tildes ni mayúsculas', () => {
    expect(elegirProducto([sillon, rinconero], texto)).toBe(rinconero);
  });

  it('entre nombres que se contienen, elige el más completo', () => {
    expect(elegirProducto([rinconeroCorto, rinconero, sillon], texto)).toBe(rinconero);
  });

  it('también por código', () => {
    expect(elegirProducto([sillon, rinconero], 'Oferta RB3 por transferencia')).toBe(rinconero);
  });

  it('no elige si el anuncio no nombra ningún producto, o si nombra dos distintos', () => {
    expect(elegirProducto([sillon, rinconero], '¡Sillones con envío gratis!')).toBeNull();
    expect(elegirProducto([sillon, rinconero], 'Rinconero brick 3c y Sillón Nube 3 cuerpos')).toBeNull();
    expect(elegirProducto([], texto)).toBeNull();
    expect(elegirProducto([rinconero], '')).toBeNull();
  });

  it('no usa lo que sólo trajo la búsqueda por significado', () => {
    expect(elegirProducto([{ ...rinconero, soloParecido: true }], texto)).toBeNull();
  });

  it('no toma una palabra suelta del nombre como coincidencia', () => {
    expect(elegirProducto([{ productoId: 'p-4', nombre: 'Brick', codigo: 'B' }], 'Bricks y más')).toBeNull();
  });
});

describe('claveDeLink', () => {
  it('el link que pega el dueño y el que manda WhatsApp dan la misma clave', () => {
    expect(claveDeLink('https://www.facebook.com/ifreedom/posts/123/?mibextid=abc&fbclid=x')).toBe('facebook.com/ifreedom/posts/123');
    expect(claveDeLink('http://m.facebook.com/ifreedom/posts/123')).toBe('facebook.com/ifreedom/posts/123');
    expect(claveDeLink('fb.me/2ZulEu42P')).toBe('fb.me/2ZulEu42P');
  });

  it('conserva los parámetros que identifican la publicación, en orden', () => {
    expect(claveDeLink('https://www.facebook.com/story.php?id=9&utm_source=x&story_fbid=7')).toBe(
      'facebook.com/story.php?id=9&story_fbid=7',
    );
  });

  it('descarta lo que no es un link http(s)', () => {
    expect(claveDeLink('javascript:alert(1)')).toBeNull();
    expect(claveDeLink('hola')).toBeNull();
    expect(claveDeLink(null)).toBeNull();
  });
});

describe('identificarAnuncio', () => {
  it('sólo dígitos es el ID del anuncio de Meta', () => {
    expect(identificarAnuncio(' 120210000000000001 ')).toEqual({ sourceId: '120210000000000001', sourceUrl: null, urlClave: null });
  });

  it('un link queda con su clave', () => {
    expect(identificarAnuncio('fb.me/2ZulEu42P')).toEqual({
      sourceId: null,
      sourceUrl: 'https://fb.me/2ZulEu42P',
      urlClave: 'fb.me/2ZulEu42P',
    });
  });

  it('cualquier otra cosa no se acepta', () => {
    expect(identificarAnuncio('el del sillón')).toBeNull();
    expect(identificarAnuncio('123')).toBeNull();
    expect(identificarAnuncio('ftp://fb.me/x')).toBeNull();
  });
});

describe('ganadorPromedio', () => {
  const ids = ['p0', 'p1'];
  it('gana el de mayor probabilidad promedio entre las revisiones', () => {
    // La primera revisión empata con "ninguna"; la segunda lo aclara.
    const g = ganadorPromedio(ids, [{ p0: 0.43, p1: 0.1, none: 0.43 }, { p0: 0.96, p1: 0.01, none: 0.03 }]);
    expect(g?.id).toBe('p0');
    expect(g?.compatibilidad).toBeCloseTo(0.695);
    expect(g?.ninguna).toBeCloseTo(0.23);
  });
  it('con una sola revisión alcanza con superar a "ninguna"', () => {
    expect(ganadorPromedio(ids, [{ p0: 0.48, none: 0.42 }])?.id).toBe('p0');
  });
  it('si "ninguna" gana o empata, o no hay revisiones, no hay producto', () => {
    expect(ganadorPromedio(ids, [{ p0: 0.4, none: 0.6 }])).toBeNull();
    expect(ganadorPromedio(ids, [{ p0: 0.5, none: 0.5 }])).toBeNull();
    expect(ganadorPromedio(ids, [])).toBeNull();
  });
  it('ignora claves que no son opciones (constructor, __proto__)', () => {
    expect(ganadorPromedio(ids, [{ none: 0.1, constructor: 0.9 } as Record<string, number>])).toBeNull();
    expect(ganadorPromedio(ids, [{ p0: 0.3, none: 0.1, constructor: 0.9 } as Record<string, number>])?.id).toBe('p0');
  });
});
