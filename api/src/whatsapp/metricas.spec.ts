import { describe, expect, it } from 'vitest';
import { PREFIJO_TIEMPOS, demoraDeEntrega, resumenDeRafaga } from './metricas.js';

describe('resumenDeRafaga', () => {
  it('suma las etapas y sólo nombra al dueño, nunca al cliente', () => {
    const linea = resumenDeRafaga('user-1', {
      entregaMs: 30_000,
      esperaMs: 3_500,
      modeloMs: 4_200,
      envioMs: 2_000,
      mensajes: 2,
      partes: 1,
    });

    expect(linea.startsWith(PREFIJO_TIEMPOS)).toBe(true);
    expect(linea).toContain('user-1');
    expect(linea).toContain('entrega=30000ms');
    expect(linea).toContain('total=39700ms');
    expect(linea).toContain('mensajes=2');
  });

  it('sin timestamp de WhatsApp la entrega queda como desconocida y no suma', () => {
    const linea = resumenDeRafaga('user-1', {
      entregaMs: null,
      esperaMs: 100,
      modeloMs: 200,
      envioMs: 300,
      mensajes: 1,
      partes: 1,
    });

    expect(linea).toContain('entrega=?');
    expect(linea).toContain('total=600ms');
  });
});

describe('demoraDeEntrega', () => {
  it('mide desde el timestamp hasta que llegó, sin bajar de cero', () => {
    expect(demoraDeEntrega(1_000, 31_000)).toBe(30_000);
    expect(demoraDeEntrega(2_000, 1_500)).toBe(0);
    expect(demoraDeEntrega(null, 1_500)).toBeNull();
  });
});
