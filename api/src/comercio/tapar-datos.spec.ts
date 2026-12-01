import { tapadorDeNombre, taparDatos } from './tapar-datos.js';

describe('taparDatos', () => {
  it('tapa emails y números largos, y deja los precios y los números cortos', () => {
    expect(taparDatos('escribime a ana@example.com, gracias')).toBe('escribime a [email] gracias');
    expect(taparDatos('DNI 12.345.678, cel +54 11 5555-0000')).toBe('DNI [number], cel [number]');
    expect(taparDatos('hasta $ 300.000 o $45000, talle 42')).toBe('hasta $ 300.000 o $45000, talle 42');
  });

  it('una arroba suelta o un usuario de redes no es un email', () => {
    expect(taparDatos('nos vemos @ las 5, soy @tienda')).toBe('nos vemos @ las 5, soy @tienda');
  });

  it('con varias arrobas pegadas no deja a la vista una parte', () => {
    expect(taparDatos('ana@example.com@otro.com')).toBe('[email]');
  });

  it.each([
    ['sin espacios', 'a'.repeat(90_000)],
    ['arrobas seguidas', '@'.repeat(90_000)],
    ['muchos números', '12345a'.repeat(15_000)],
    ['un número que no cierra', `1${'-'.repeat(90_000)}`],
  ])('un texto de 90.000 caracteres no traba la API: %s', (_caso, texto) => {
    const inicio = performance.now();
    taparDatos(texto);
    // Muy por encima de lo que tarda (unos ms) y muy por debajo de lo cuadrático (segundos).
    expect(performance.now() - inicio).toBeLessThan(1_000);
  });
});

describe('tapadorDeNombre', () => {
  it('tapa cada palabra del nombre, sin importar mayúsculas, y no partes de otras', () => {
    expect(tapadorDeNombre('Ana Prueba')('soy ANA prueba, quiero una banana')).toBe('soy [name] [name], quiero una banana');
  });

  it('sin nombre deja el texto igual, y un nombre con símbolos no rompe el patrón', () => {
    expect(tapadorDeNombre(null)('hola')).toBe('hola');
    expect(tapadorDeNombre('(.*)+')('hola')).toBe('hola');
  });
});
