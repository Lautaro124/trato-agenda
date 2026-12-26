import { describe, expect, it } from 'vitest';
import { leerPanelGuardado, MAX_TARJETAS, MAX_VISTAS, PanelInvalidoError, validarPanel, type TarjetaPanel } from './panel.rules.js';

const tarjeta = (extra: Partial<TarjetaPanel> & Record<string, unknown> = {}) => ({
  id: 't1',
  dato: 'chats',
  grafico: 'lineas',
  periodo: 'panel',
  comparar: 'panel',
  tamano: 'mediano',
  ...extra,
});
const vista = (tarjetas: unknown[] = [tarjeta()], extra: Record<string, unknown> = {}) => ({ id: 'v1', nombre: 'Mi panel', tarjetas, ...extra });

describe('validarPanel', () => {
  it('acepta un panel válido y descarta lo que no es parte de una tarjeta', () => {
    const panel = validarPanel([vista([tarjeta({ extra: 'no va', fechas: { desde: '2026-01-01', hasta: '2026-01-02' } })])], 'v1');
    expect(panel.vistas[0].tarjetas[0]).toEqual(tarjeta());
  });

  it('guarda las fechas sólo al comparar con otras fechas, y las valida', () => {
    const conFechas = tarjeta({ comparar: 'fechas', fechas: { desde: '2026-10-01', hasta: '2026-10-31' } });
    expect(validarPanel([vista([conFechas])], 'v1').vistas[0].tarjetas[0].fechas).toEqual({ desde: '2026-10-01', hasta: '2026-10-31' });
    expect(() => validarPanel([vista([tarjeta({ comparar: 'fechas', fechas: { desde: '2026-11-01', hasta: '2026-10-01' } })])], 'v1')).toThrow(
      PanelInvalidoError,
    );
    expect(() => validarPanel([vista([tarjeta({ comparar: 'fechas' })])], 'v1')).toThrow(PanelInvalidoError);
  });

  it('rechaza un gráfico que no sirve para el dato', () => {
    expect(() => validarPanel([vista([tarjeta({ dato: 'chats', grafico: 'dona' })])], 'v1')).toThrow('Ese gráfico no sirve para ese dato.');
    expect(() => validarPanel([vista([tarjeta({ dato: 'temas', grafico: 'dona' })])], 'v1')).not.toThrow();
  });

  it('acepta las tarjetas de Soporte', () => {
    const tarjetas = [tarjeta({ dato: 'tiempoResolucion', grafico: 'numero' }), tarjeta({ id: 't2', dato: 'ticketsPorProducto', grafico: 'tabla' })];
    expect(validarPanel([vista(tarjetas)], 'v1').vistas[0].tarjetas).toHaveLength(2);
  });

  it('rechaza datos, períodos, tamaños e ids desconocidos', () => {
    for (const mala of [{ dato: 'telefonos' }, { periodo: 'siempre' }, { tamano: 'gigante' }, { id: 'con espacio' }, { dato: '__proto__' }]) {
      expect(() => validarPanel([vista([tarjeta(mala)])], 'v1')).toThrow(PanelInvalidoError);
    }
  });

  it('exige que la vista activa exista y pone límites', () => {
    expect(() => validarPanel([vista()], 'otra')).toThrow('La vista elegida no existe.');
    expect(() => validarPanel([], 'v1')).toThrow(PanelInvalidoError);
    const muchas = Array.from({ length: MAX_VISTAS + 1 }, (_, i) => vista([], { id: `v${i}` }));
    expect(() => validarPanel(muchas, 'v1')).toThrow(PanelInvalidoError);
    const tarjetas = Array.from({ length: MAX_TARJETAS + 1 }, (_, i) => tarjeta({ id: `t${i}` }));
    expect(() => validarPanel([vista(tarjetas)], 'v1')).toThrow(PanelInvalidoError);
    expect(() => validarPanel([vista([tarjeta(), tarjeta()])], 'v1')).toThrow('Hay tarjetas repetidas.');
  });

  it('pide un nombre de vista con texto', () => {
    expect(() => validarPanel([vista([], { nombre: '   ' })], 'v1')).toThrow(PanelInvalidoError);
    expect(validarPanel([vista([], { nombre: '  Ventas  ' })], 'v1').vistas[0].nombre).toBe('Ventas');
  });
});

describe('leerPanelGuardado', () => {
  it('lo que dejó de ser válido vuelve al panel de fábrica (null)', () => {
    expect(leerPanelGuardado({ activa: 'v1', vistas: [vista()] })?.activa).toBe('v1');
    expect(leerPanelGuardado({ activa: 'v1', vistas: [vista([tarjeta({ dato: 'quitado' })])] })).toBeNull();
    expect(leerPanelGuardado('basura')).toBeNull();
  });
});
