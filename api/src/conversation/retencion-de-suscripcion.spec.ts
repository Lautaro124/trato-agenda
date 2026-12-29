import { describe, expect, it } from 'vitest';
import { herramientasDeSoporte } from './soporte/soporte-tools.js';
import { HERRAMIENTA_ACEPTAR_RETENCION, HERRAMIENTA_OFRECER_RETENCION, puedeRetener, textoDeAceptar, textoDeOferta } from './retencion-de-suscripcion.js';

describe('retención en el chat', () => {
  it('la oferta lleva el precio que calculó el código y avisa si es la última', () => {
    const texto = textoDeOferta({
      tipo: 'oferta',
      escalon: 3,
      ultimo: true,
      porcentaje: 40,
      cobros: 6,
      precioListaCentavos: 2_400_000,
      precioRebajadoCentavos: 1_440_000,
      moneda: 'ARS',
      motivo: 'competencia',
    });
    expect(texto).toContain('40% de descuento en los próximos 6 cobros');
    expect(texto).toMatch(/Pagaría \$\s?14\.400 en vez de \$\s?24\.000/);
    expect(texto).toContain('Es la última oferta');
    expect(texto).toContain('¿Con quién te estás por pasar?');
  });

  it('sin oferta no le explica al cliente por qué y deja seguir con la baja', () => {
    expect(textoDeOferta({ tipo: 'sin_oferta', razon: 'pocos_cobros' })).toContain('seguí con la baja');
    expect(textoDeAceptar({ tipo: 'fallo' })).toContain('no le digas que quedó aplicada');
  });

  it('sólo se ofrece con la retención prendida y alguna suscripción activa', () => {
    expect(puedeRetener([{ estado: 'pausada' }], true)).toBe(false);
    expect(puedeRetener([{ estado: 'activa' }], false)).toBe(false);
    expect(puedeRetener([{ estado: 'activa' }], true)).toBe(true);
    const nombres = (retencion: boolean) => herramientasDeSoporte(true, true, retencion).map(({ name }) => name);
    expect(nombres(true)).toEqual(expect.arrayContaining([HERRAMIENTA_OFRECER_RETENCION, HERRAMIENTA_ACEPTAR_RETENCION]));
    expect(nombres(false)).not.toContain(HERRAMIENTA_OFRECER_RETENCION);
  });
});
