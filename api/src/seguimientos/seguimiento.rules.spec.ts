import { describe, expect, it } from 'vitest';
import { problemaDe, PLANTILLAS_DE_TRATO, ID_PLANTILLA_SEGUIMIENTO } from '../whatsapp/cloud/plantillas.rules.js';
import { cuandoEnPalabras, hoyEnArgentina, mensajeDeSeguimiento, programar } from './seguimiento.rules.js';

/** Jueves 10/12/2026, 15:00 en Argentina. */
const AHORA = new Date('2026-12-10T18:00:00Z');

function iso(resultado: ReturnType<typeof programar>): string {
  if (!resultado.ok) throw new Error(resultado.motivo);
  return resultado.programadoPara.toISOString();
}

describe('programar', () => {
  it('sin plazo espera 2 días', () => {
    const resultado = programar({}, AHORA);
    expect(resultado).toMatchObject({ ok: true, origen: 'por_defecto' });
    expect(iso(resultado)).toBe('2026-12-12T18:00:00.000Z');
  });

  it('sin plazo no escribe de noche: lo corre a las 10 del día siguiente', () => {
    // 23:30 en Argentina: a los 2 días también son las 23:30.
    expect(iso(programar({}, new Date('2026-12-11T02:30:00Z')))).toBe('2026-12-13T13:00:00.000Z');
  });

  it('sin plazo de madrugada lo corre a las 10 del mismo día', () => {
    // 03:00 en Argentina.
    expect(iso(programar({}, new Date('2026-12-10T06:00:00Z')))).toBe('2026-12-12T13:00:00.000Z');
  });

  it('con un día sale a las 10 hora argentina', () => {
    const resultado = programar({ fecha: '2026-12-14' }, AHORA);
    expect(resultado).toMatchObject({ ok: true, origen: 'plazo' });
    expect(iso(resultado)).toBe('2026-12-14T13:00:00.000Z');
  });

  it('con día y hora sale a esa hora', () => {
    expect(iso(programar({ fecha: '2026-12-14', hora: '18:30' }, AHORA))).toBe('2026-12-14T21:30:00.000Z');
  });

  it('con sólo una hora: hoy si no pasó, si no mañana', () => {
    expect(iso(programar({ hora: '19:00' }, AHORA))).toBe('2026-12-10T22:00:00.000Z');
    expect(iso(programar({ hora: '09:00' }, AHORA))).toBe('2026-12-11T12:00:00.000Z');
  });

  it('rechaza lo que ya pasó o es inminente', () => {
    expect(programar({ fecha: '2026-12-09' }, AHORA).ok).toBe(false);
    // Hoy a las 10 ya pasó.
    const hoy = programar({ fecha: '2026-12-10' }, AHORA);
    expect(hoy.ok).toBe(false);
    expect(!hoy.ok && hoy.motivo).toMatch(/pasá también la hora/);
    expect(programar({ fecha: '2026-12-10', hora: '15:05' }, AHORA).ok).toBe(false);
  });

  it('rechaza más de 90 días', () => {
    expect(programar({ fecha: '2027-06-01' }, AHORA).ok).toBe(false);
  });

  it('rechaza fechas y horas mal formadas', () => {
    expect(programar({ fecha: '2026-02-31' }, AHORA).ok).toBe(false);
    expect(programar({ fecha: '14/12' }, AHORA).ok).toBe(false);
    expect(programar({ hora: '25:00' }, AHORA).ok).toBe(false);
    expect(programar({ hora: '6pm' }, AHORA).ok).toBe(false);
  });

  it('cadenas vacías cuentan como no dichas', () => {
    expect(programar({ fecha: ' ', hora: '' }, AHORA)).toMatchObject({ ok: true, origen: 'por_defecto' });
  });
});

describe('hoyEnArgentina', () => {
  it('usa el día argentino aunque en UTC ya sea mañana', () => {
    expect(hoyEnArgentina(new Date('2026-12-11T02:00:00Z'))).toBe('2026-12-10');
  });
});

describe('mensajeDeSeguimiento', () => {
  it('acepta una frase y la deja en una línea', () => {
    expect(mensajeDeSeguimiento('  ¿Pudiste pensar lo de la\ncampera negra talle M? ')).toEqual({
      ok: true,
      mensaje: '¿Pudiste pensar lo de la campera negra talle M?',
    });
  });

  it('rechaza precios, montos y descuentos', () => {
    for (const texto of ['Te la dejo a $ 20.000, ¿la querés?', 'Está 20000 pesos, avisame', 'Tenés 10% off si comprás hoy', 'Sale 30 USD, ¿te sirve?']) {
      expect(mensajeDeSeguimiento(texto).ok).toBe(false);
    }
  });

  it('rechaza links, arrobas y llaves', () => {
    for (const texto of ['Mirala en https://tienda.com/campera', 'Seguinos en @tienda para más', 'Entrá a mitienda.com.ar y elegí', 'Hola {nombre}, ¿cómo va?']) {
      expect(mensajeDeSeguimiento(texto).ok).toBe(false);
    }
  });

  it('rechaza frases vacías o largas', () => {
    expect(mensajeDeSeguimiento('hola').ok).toBe(false);
    expect(mensajeDeSeguimiento('a'.repeat(121)).ok).toBe(false);
  });

  it('acepta talles y números que no son precios', () => {
    expect(mensajeDeSeguimiento('¿Pudiste ver lo del talle 42 que te faltaba?').ok).toBe(true);
  });
});

describe('cuandoEnPalabras', () => {
  it('lo dice en hora argentina', () => {
    expect(cuandoEnPalabras(new Date('2026-12-14T13:00:00Z'))).toBe('el lunes 14/12 a las 10:00');
  });
});

describe('la plantilla de seguimiento de Trato', () => {
  it('es válida para mandar a revisión', () => {
    const plantilla = PLANTILLAS_DE_TRATO.find(({ id }) => id === ID_PLANTILLA_SEGUIMIENTO)!;
    expect(plantilla.envio).toBe('seguimiento');
    expect(problemaDe(plantilla, new Map())).toBeNull();
  });

  it('la variable del seguimiento sólo vale en plantillas de seguimiento', () => {
    const texto = 'Hola, {nombre}. {seguimiento} Gracias.';
    expect(problemaDe({ nombre: 'X', envio: 'manual', texto }, new Map())).toMatch(/no está disponible/);
    expect(problemaDe({ nombre: 'X', envio: 'pago', texto }, new Map())).toMatch(/no está disponible/);
    expect(problemaDe({ nombre: 'X', envio: 'seguimiento', texto }, new Map())).toBeNull();
  });
});
