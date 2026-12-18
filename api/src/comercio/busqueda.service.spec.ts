import { describe, expect, it } from 'vitest';
import { coincidenPorTexto } from './busqueda.service.js';

describe('coincidenPorTexto', () => {
  it('con la palabra tal cual en algún producto, lo que sólo trajeron los trigramas no coincide', () => {
    // "colador": dos coladores por full-text y el rallador sólo por trigramas.
    expect(coincidenPorTexto([], ['colador-1', 'colador-2'], ['colador-1', 'colador-2', 'rallador'])).toEqual(
      new Set(['colador-1', 'colador-2']),
    );
  });

  it('el código exacto también cuenta como tal cual', () => {
    expect(coincidenPorTexto(['mate'], [], ['mate', 'maceta'])).toEqual(new Set(['mate']));
  });

  it('sin nada tal cual, los trigramas son lo que quiso escribir', () => {
    expect(coincidenPorTexto([], [], ['remera'])).toEqual(new Set(['remera']));
  });

  it('del full-text quedan los que coinciden con más palabras de la consulta', () => {
    // "sartén negra": la sartén tiene las dos; la taza y el batidor, sólo "negra".
    const palabras = new Map([
      ['sarten', 2],
      ['taza', 1],
      ['batidor', 1],
    ]);
    expect(coincidenPorTexto([], ['sarten', 'taza', 'batidor'], [], palabras)).toEqual(new Set(['sarten']));
  });

  it('si todos coinciden con la misma cantidad de palabras, quedan todos', () => {
    // "olla sartén": cada uno tiene una de las dos.
    const palabras = new Map([
      ['olla', 1],
      ['sarten', 1],
    ]);
    expect(coincidenPorTexto([], ['olla', 'sarten'], [], palabras)).toEqual(new Set(['olla', 'sarten']));
  });

  it('el código exacto queda aunque no tenga palabras de la consulta', () => {
    const palabras = new Map([['sarten', 2]]);
    expect(coincidenPorTexto(['bz09'], ['sarten', 'taza'], [], palabras)).toEqual(new Set(['bz09', 'sarten']));
  });
});
