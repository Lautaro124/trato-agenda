import { describe, expect, it } from 'vitest';
import { COBROS_MAX, DIAS_PRUEBA_MAX, leerSuscripcion, normalizarSuscripcion, problemaDeSuscripcion } from './suscripcion-producto.rules.js';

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
