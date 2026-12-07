import { describe, expect, it } from 'vitest';
import { firmarBaja, verificarBaja } from './baja-token.js';

const SECRETO = 'secreto-de-prueba-de-32-caracteres!!';

describe('token de baja de novedades', () => {
  it('ida y vuelta: el token firmado devuelve el id', () => {
    const token = firmarBaja('ckx1abc2def', SECRETO);
    expect(token.startsWith('ckx1abc2def.')).toBe(true);
    expect(verificarBaja(token, SECRETO)).toBe('ckx1abc2def');
  });

  it('rechaza una firma de otra cuenta, otro secreto o alterada', () => {
    const token = firmarBaja('ckx1abc2def', SECRETO);
    const firmaAjena = firmarBaja('otracuenta', SECRETO).split('.')[1];

    expect(verificarBaja(`otracuenta.${token.split('.')[1]}`, SECRETO)).toBeNull();
    expect(verificarBaja(`ckx1abc2def.${firmaAjena}`, SECRETO)).toBeNull();
    expect(verificarBaja(token, 'otro-secreto')).toBeNull();
    expect(verificarBaja(`${token.slice(0, -2)}AA`, SECRETO)).toBeNull();
  });

  it('rechaza formatos raros sin lanzar', () => {
    for (const malo of [undefined, null, 42, '', '.', 'sinpunto', '.firma', 'id con espacio.x', 'a'.repeat(300)]) {
      expect(verificarBaja(malo, SECRETO)).toBeNull();
    }
  });
});
