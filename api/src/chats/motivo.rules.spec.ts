import { describe, expect, it } from 'vitest';
import { motivoDe, primeraFecha, VENTANA_VUELTA_MS } from './motivo.rules.js';

const ahora = new Date('2026-12-29T12:00:00Z');
const haceDias = (dias: number) => new Date(ahora.getTime() - dias * 24 * 60 * 60_000);

describe('motivoDe', () => {
  it('sin compras ni turnos es un cliente nuevo', () => {
    expect(motivoDe({ asistente: null, clienteDesde: null, ahora })).toBe('nuevo');
    expect(motivoDe({ asistente: 'ventas', clienteDesde: null, ahora })).toBe('nuevo');
  });

  it('quien ya compró antes es para retener', () => {
    expect(motivoDe({ asistente: null, clienteDesde: haceDias(30), ahora })).toBe('retener');
    expect(motivoDe({ asistente: 'agenda', clienteDesde: haceDias(2), ahora })).toBe('retener');
  });

  it('una compra de esta misma vuelta no lo vuelve cliente de antes', () => {
    expect(motivoDe({ asistente: null, clienteDesde: new Date(ahora.getTime() - VENTANA_VUELTA_MS + 1), ahora })).toBe('nuevo');
    expect(motivoDe({ asistente: null, clienteDesde: new Date(ahora.getTime() - VENTANA_VUELTA_MS), ahora })).toBe('retener');
  });

  it('lo que sigue soporte es soporte, aunque ya sea cliente', () => {
    expect(motivoDe({ asistente: 'soporte', clienteDesde: null, ahora })).toBe('soporte');
    expect(motivoDe({ asistente: 'soporte', clienteDesde: haceDias(90), ahora })).toBe('soporte');
  });
});

describe('primeraFecha', () => {
  it('elige la más vieja e ignora las que faltan', () => {
    expect(primeraFecha(null, undefined)).toBeNull();
    expect(primeraFecha(haceDias(1), null, haceDias(5), haceDias(3))).toEqual(haceDias(5));
  });
});
