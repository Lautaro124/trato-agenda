import { localidadPorIdOrNull } from '../../envios/geo/catalogo.js';
import { NOMBRES_SIN_DESTINO, nombreAlternativo, variantesDeNombre } from './nombres-alternativos.js';
import { censalDe, localidadesDentroDe } from './partidos.js';

describe('nombres alternativos', () => {
  it('todos los nombres de la tabla existen en el catálogo', () => {
    expect(NOMBRES_SIN_DESTINO).toEqual([]);
  });

  it('lleva los barrios informales a los oficiales', () => {
    expect(nombreAlternativo('Palermo SoHo')).toMatchObject({ nombre: 'Palermo', provinciaId: '02', localidadIds: ['0209801001'] });
    expect(nombreAlternativo('las cañitas')?.nombre).toBe('Palermo');
    expect(nombreAlternativo('La Boca')?.nombre).toBe('Boca');
    const norte = nombreAlternativo('Barrio Norte');
    expect(norte?.nombre).toBe('Barrio Norte');
    expect(norte?.localidadIds.map((id) => localidadPorIdOrNull(id)?.nombre)).toEqual(['Recoleta', 'Retiro']);
    expect(nombreAlternativo('Capital Federal')).toMatchObject({ provinciaId: '02', provincia: true });
  });

  it('un partido que se dividió abarca sus partidos de hoy; uno solo ofrece sus localidades', () => {
    expect(nombreAlternativo('General Sarmiento')?.opciones).toEqual(['San Miguel', 'José C. Paz', 'Malvinas Argentinas']);
    const tresDeFebrero = nombreAlternativo('3 de Febrero');
    expect(tresDeFebrero?.nombre).toBe('Tres de Febrero');
    expect(tresDeFebrero?.opciones).toContain('Caseros');
  });

  it('no inventa: lo que no está en la tabla no es un nombre alternativo', () => {
    expect(nombreAlternativo('Palermo')).toBeNull();
    expect(nombreAlternativo('Palermo Sojo')).toBeNull();
  });

  it('escribe enteras las abreviaturas y saca «barrio» adelante', () => {
    expect(variantesDeNombre('Villa Gral. Mitre')).toContain('villa general mitre');
    expect(variantesDeNombre('V. Devoto')).toContain('villa devoto');
    expect(variantesDeNombre('Barrio de Palermo')).toContain('palermo');
    expect(nombreAlternativo('Gral Sarmiento')?.opciones).toHaveLength(3);
  });
});

describe('localidades dentro de una censal', () => {
  it('Caseros está en Tres de Febrero y La Plata tiene a Abasto', () => {
    expect(censalDe('0684001001')).toBe('06840010');
    expect(localidadesDentroDe('06840010')).toContain('0684001001');
    expect(localidadesDentroDe('06441030').map((id) => localidadPorIdOrNull(id)?.nombre)).toContain('Abasto');
    expect(censalDe('06840010')).toBeNull();
    // Los barrios de la Ciudad no cuelgan de ninguna censal del catálogo.
    expect(censalDe('0209801001')).toBeNull();
  });
});
