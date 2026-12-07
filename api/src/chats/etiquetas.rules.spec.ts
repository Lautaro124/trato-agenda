import { describe, expect, it } from 'vitest';
import { claveDeNombre, etiquetasTratoValidas, limpiarDescripcionEtiqueta, limpiarNombreEtiqueta } from './etiquetas.rules.js';

describe('etiquetas', () => {
  it('limpia el nombre a una línea', () => {
    expect(limpiarNombreEtiqueta('  Cliente \n  nuevo ')).toBe('Cliente nuevo');
  });

  it('una descripción vacía es sin descripción', () => {
    expect(limpiarDescripcionEtiqueta('   ')).toBeNull();
    expect(limpiarDescripcionEtiqueta(undefined)).toBeNull();
    expect(limpiarDescripcionEtiqueta(' Mayoristas ')).toBe('Mayoristas');
  });

  it('los nombres se comparan sin mayúsculas ni tildes', () => {
    expect(claveDeNombre('Envío ')).toBe(claveDeNombre('envio'));
    expect(claveDeNombre('Pago')).not.toBe(claveDeNombre('Pagado'));
  });

  it('las etiquetas de Trato guardadas se limpian y ordenan', () => {
    expect(etiquetasTratoValidas(['tema', 'vieja', 'te_espera', 'tema'])).toEqual(['te_espera', 'tema']);
  });
});
