import { describe, expect, it } from 'vitest';
import { conCita, MAX_CARACTERES_CITA, MAX_CARACTERES_GUARDADOS, PREFIJO_CITA, textoParaCitar } from './mensajes-citados.js';

describe('textoParaCitar', () => {
  it('guarda el texto o el epígrafe de la foto', () => {
    expect(textoParaCitar({ texto: ' Hola ' })).toBe('Hola');
    expect(textoParaCitar({ imagen: Buffer.from(''), leyenda: 'Colador de malla fina · $ 6.900' })).toBe(
      'Colador de malla fina · $ 6.900',
    );
  });

  it('una foto sin epígrafe no tiene qué citar', () => {
    expect(textoParaCitar({ imagen: Buffer.from('') })).toBeNull();
    expect(textoParaCitar({ texto: '   ' })).toBeNull();
  });

  it('recorta lo largo', () => {
    expect(textoParaCitar({ texto: 'a'.repeat(MAX_CARACTERES_GUARDADOS + 50) })).toHaveLength(MAX_CARACTERES_GUARDADOS);
  });
});

describe('conCita', () => {
  it('sin cita deja el texto como está', () => {
    expect(conCita('hola', null)).toBe('hola');
  });

  it('pone la cita adelante, en una sola línea', () => {
    expect(conCita('quiero este', 'Colador con mango\n\n$ 8.900')).toBe(`${PREFIJO_CITA}Colador con mango $ 8.900»]\nquiero este`);
  });

  it('recorta una cita larga', () => {
    const cita = conCita('sí', 'b'.repeat(MAX_CARACTERES_CITA + 10));
    expect(cita).toBe(`${PREFIJO_CITA}${'b'.repeat(MAX_CARACTERES_CITA)}…»]\nsí`);
  });
});
