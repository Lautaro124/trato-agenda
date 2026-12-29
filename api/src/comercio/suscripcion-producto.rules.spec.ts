import { describe, expect, it } from 'vitest';
import {
  COBROS_MAX,
  condicionesDeSuscripcion,
  conPeriodo,
  DIAS_PRUEBA_MAX,
  leerSuscripcion,
  normalizarSuscripcion,
  problemaDeSuscripcion,
} from './suscripcion-producto.rules.js';

const PRODUCTO = {
  moneda: 'ARS' as const,
  precioCentavos: 4_500_000,
  stock: null,
  stockMinimo: null,
  plazoEntregaDias: null,
  cuotas: null,
  descuento: null,
};

describe('normalizarSuscripcion', () => {
  it('sin suscripción es pago único', () => {
    expect(normalizarSuscripcion(null)).toEqual({ suscripcion: null });
    expect(normalizarSuscripcion(undefined)).toEqual({ suscripcion: null });
  });

  it('acepta una sin límite de cobros y otra con cantidad fija y prueba, y descarta lo que no conoce', () => {
    expect(normalizarSuscripcion({ frecuencia: 'mensual' })).toEqual({
      suscripcion: { frecuencia: 'mensual', cobros: null, diasPrueba: null },
    });
    expect(normalizarSuscripcion({ frecuencia: 'anual', cobros: COBROS_MAX, diasPrueba: DIAS_PRUEBA_MAX, precio: 1 })).toEqual({
      suscripcion: { frecuencia: 'anual', cobros: COBROS_MAX, diasPrueba: DIAS_PRUEBA_MAX },
    });
  });

  it.each([
    ['mensual'],
    [[]],
    [{}],
    [{ frecuencia: 'diaria' }],
    [{ frecuencia: 'mensual', cobros: 0 }],
    [{ frecuencia: 'mensual', cobros: COBROS_MAX + 1 }],
    [{ frecuencia: 'mensual', cobros: 1.5 }],
    [{ frecuencia: 'mensual', cobros: '3' }],
    [{ frecuencia: 'mensual', diasPrueba: 0 }],
    [{ frecuencia: 'mensual', diasPrueba: DIAS_PRUEBA_MAX + 1 }],
  ])('rechaza %j', (entrada) => {
    expect(normalizarSuscripcion(entrada)).toHaveProperty('error');
  });
});

describe('problemaDeSuscripcion', () => {
  it('en pesos y con precio está bien', () => {
    expect(problemaDeSuscripcion(PRODUCTO)).toBeNull();
  });

  it.each([
    [{ moneda: 'USD' as const }],
    [{ precioCentavos: 0 }],
    [{ stock: 3 }],
    [{ stockMinimo: 1 }],
    [{ plazoEntregaDias: 5 }],
    [{ cuotas: { modo: 'recargo' } }],
    [{ descuento: { tipo: 'porcentaje' } }],
  ])('rechaza %j', (cambio) => {
    expect(problemaDeSuscripcion({ ...PRODUCTO, ...cambio })).toEqual(expect.any(String));
  });
});

it('un dato roto se lee como suscripción, nunca como pago único', () => {
  expect(leerSuscripcion({ frecuencia: 'rara' })).toEqual({ frecuencia: 'mensual', cobros: null, diasPrueba: null });
  expect(leerSuscripcion(null)).toBeNull();
});

describe('cómo se le dice al cliente', () => {
  it('el precio lleva cada cuánto se cobra; el de pago único va solo', () => {
    expect(conPeriodo('$ 45.000', { frecuencia: 'mensual', cobros: null, diasPrueba: null })).toBe('$ 45.000 por mes');
    expect(conPeriodo('$ 45.000', { frecuencia: 'trimestral', cobros: null, diasPrueba: null })).toBe('$ 45.000 cada 3 meses');
    expect(conPeriodo('$ 45.000', null)).toBe('$ 45.000');
  });

  it('las condiciones dicen la prueba gratis y hasta cuándo se cobra', () => {
    expect(condicionesDeSuscripcion({ frecuencia: 'mensual', cobros: null, diasPrueba: null })).toBe('hasta que la cancele');
    expect(condicionesDeSuscripcion({ frecuencia: 'mensual', cobros: 12, diasPrueba: 7 })).toBe(
      '7 días gratis antes del primer cobro, 12 cobros en total',
    );
    expect(condicionesDeSuscripcion({ frecuencia: 'anual', cobros: 1, diasPrueba: 1 })).toBe('1 día gratis antes del primer cobro, 1 cobro en total');
  });
});
