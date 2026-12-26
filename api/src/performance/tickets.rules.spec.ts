import { describe, expect, it } from 'vitest';
import { rangoDeDias } from '../comercio/historico.rules.js';
import { medirTickets, type TicketMedido } from './tickets.rules.js';

const rango = rangoDeDias('2026-10-01', '2026-10-03', new Date('2026-10-03T18:00:00-03:00'));
const MATE = { id: 'mate', nombre: 'Mate' };

const ticket = (creado: string, horas: number | null, extra: Partial<TicketMedido> = {}): TicketMedido => {
  const createdAt = new Date(`${creado}:00-03:00`);
  return {
    tipoId: 'fallas',
    tipoNombre: 'Con fallas',
    createdAt,
    resueltoAt: horas === null ? null : new Date(createdAt.getTime() + horas * 3_600_000),
    producto: null,
    ...extra,
  };
};

describe('medirTickets', () => {
  it('reparte por día y hora del negocio, y suma sólo lo que tardaron los resueltos', () => {
    // Las 23:30 del 1 ya son del 2 en UTC.
    const { porDia, porHora } = medirTickets(rango, [ticket('2026-10-01T23:30', 2), ticket('2026-10-03T00:10', null)]);
    expect(porDia).toEqual([
      { dia: '2026-10-01', tickets: 1, resueltos: 1, segundosResolucion: 7200 },
      { dia: '2026-10-02', tickets: 0, resueltos: 0, segundosResolucion: 0 },
      { dia: '2026-10-03', tickets: 1, resueltos: 0, segundosResolucion: 0 },
    ]);
    expect(porHora).toHaveLength(24);
    expect(porHora[23].tickets).toBe(1);
    expect(porHora[0].tickets).toBe(1);
  });

  it('por tipo: el promedio es de los resueltos, y sin ninguno es null', () => {
    const { porTipo } = medirTickets(rango, [
      ticket('2026-10-01T10:00', 1),
      ticket('2026-10-01T11:00', 3),
      ticket('2026-10-02T10:00', null, { tipoNombre: 'Llegó roto' }),
      ticket('2026-10-02T12:00', null, { tipoId: 'cambio', tipoNombre: 'Cambio' }),
    ]);
    expect(porTipo).toEqual([
      { tipoId: 'fallas', nombre: 'Llegó roto', tickets: 3, sinResolver: 1, segundosPromedio: 7200 },
      { tipoId: 'cambio', nombre: 'Cambio', tickets: 1, sinResolver: 1, segundosPromedio: null },
    ]);
  });

  it('por producto: su problema más común, y aparte los que no se reconocieron', () => {
    const { porProducto, sinProducto } = medirTickets(rango, [
      ticket('2026-10-01T10:00', 1, { producto: MATE }),
      ticket('2026-10-01T11:00', null, { producto: MATE, tipoId: 'cambio', tipoNombre: 'Cambio' }),
      ticket('2026-10-02T10:00', 1, { producto: MATE }),
      ticket('2026-10-02T11:00', null),
    ]);
    expect(porProducto).toEqual([{ productoId: 'mate', nombre: 'Mate', tickets: 3, sinResolver: 1, tipoPrincipal: 'Con fallas' }]);
    expect(sinProducto).toBe(1);
  });
});
