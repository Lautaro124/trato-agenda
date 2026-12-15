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
});
