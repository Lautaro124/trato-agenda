import { describe, expect, it } from 'vitest';
import { firmarBaja, verificarBaja } from './baja-token.js';

const SECRETO = 'secreto-de-prueba-de-32-caracteres!!';

describe('token de baja de novedades', () => {
  const cuenta = (id: string) => ({ tipo: 'cuenta' as const, id });
  const miembro = (id: string) => ({ tipo: 'miembro' as const, id });

  it('ida y vuelta: el token firmado devuelve la cuenta, con el formato de siempre', () => {
    const token = firmarBaja(cuenta('ckx1abc2def'), SECRETO);
    expect(token.startsWith('ckx1abc2def.')).toBe(true);
    expect(verificarBaja(token, SECRETO)).toEqual(cuenta('ckx1abc2def'));
  });

  it('ida y vuelta para un miembro de equipo, con su marca', () => {
    const token = firmarBaja(miembro('ckm1abc'), SECRETO);
    expect(token.startsWith('m_ckm1abc.')).toBe(true);
    expect(verificarBaja(token, SECRETO)).toEqual(miembro('ckm1abc'));
  });

  it('la firma de una cuenta no sirve para un miembro con el mismo id, ni al revés', () => {
    const deCuenta = firmarBaja(cuenta('mismoid'), SECRETO).split('.')[1];
    const deMiembro = firmarBaja(miembro('mismoid'), SECRETO).split('.')[1];

    expect(verificarBaja(`m_mismoid.${deCuenta}`, SECRETO)).toBeNull();
    expect(verificarBaja(`mismoid.${deMiembro}`, SECRETO)).toBeNull();
  });

  it('rechaza una firma de otra cuenta, otro secreto o alterada', () => {
    const token = firmarBaja(cuenta('ckx1abc2def'), SECRETO);
    const firmaAjena = firmarBaja(cuenta('otracuenta'), SECRETO).split('.')[1];

    expect(verificarBaja(`otracuenta.${token.split('.')[1]}`, SECRETO)).toBeNull();
    expect(verificarBaja(`ckx1abc2def.${firmaAjena}`, SECRETO)).toBeNull();
    expect(verificarBaja(token, 'otro-secreto')).toBeNull();
    expect(verificarBaja(`${token.slice(0, -2)}AA`, SECRETO)).toBeNull();
  });

  it('rechaza formatos raros sin lanzar', () => {
    for (const malo of [undefined, null, 42, '', '.', 'sinpunto', '.firma', 'id con espacio.x', 'm_.x', 'm_m_a.x', 'a'.repeat(300)]) {
      expect(verificarBaja(malo, SECRETO)).toBeNull();
    }
  });
});
