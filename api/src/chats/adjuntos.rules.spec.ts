import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { aMensajesPublicos } from '../comercio/ventas.types.js';
import {
  AdjuntoInvalidoError,
  LARGO_MAX_NOMBRE_ADJUNTO,
  leerAdjuntoGuardado,
  leerDocumento,
  limpiarNombre,
  MAX_BYTES_DOCUMENTO,
} from './adjuntos.rules.js';

const PDF = Buffer.from('%PDF-1.7\n...');
const ZIP = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(20)]);
const OLE = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(20)]);

describe('limpiarNombre', () => {
  it('saca carpetas, caracteres de control y puntos iniciales', () => {
    expect(limpiarNombre('C:\\fakepath\\../presu\u0000puesto.pdf')).toBe('presupuesto.pdf');
    expect(limpiarNombre('/tmp/...oculto.txt')).toBe('oculto.txt');
    expect(limpiarNombre('  Mi   factura\u202e.pdf ')).toBe('Mi factura.pdf');
  });

  it('recorta los nombres largos', () => {
    expect(limpiarNombre('a'.repeat(500))).toHaveLength(LARGO_MAX_NOMBRE_ADJUNTO);
  });
});

describe('leerDocumento', () => {
  it('reconoce un PDF por su contenido y le pone la extensión que corresponde', () => {
    expect(leerDocumento(PDF, 'factura.PDF')).toEqual({ mime: 'application/pdf', nombre: 'factura.pdf' });
    expect(leerDocumento(PDF, 'factura.exe')).toEqual({ mime: 'application/pdf', nombre: 'factura.pdf' });
    expect(leerDocumento(PDF, '')).toEqual({ mime: 'application/pdf', nombre: 'documento.pdf' });
  });

  it('dentro de un ZIP u OLE la extensión elige el tipo de Office', () => {
    expect(leerDocumento(ZIP, 'lista.xlsx').mime).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(leerDocumento(ZIP, 'carta.docx').nombre).toBe('carta.docx');
    expect(leerDocumento(OLE, 'viejo.doc').mime).toBe('application/msword');
  });

  it('rechaza un ZIP que no es de Office y lo que no reconoce', () => {
    expect(() => leerDocumento(ZIP, 'fotos.zip')).toThrow(AdjuntoInvalidoError);
    expect(() => leerDocumento(Buffer.from('MZ\u0090\u0000'), 'programa.exe')).toThrow(AdjuntoInvalidoError);
    expect(() => leerDocumento(Buffer.from('<svg/>'), 'dibujo.svg')).toThrow(AdjuntoInvalidoError);
  });

  it('acepta texto sólo si es UTF-8 sin bytes nulos', () => {
    expect(leerDocumento(Buffer.from('Horarios: lun a vie ñ'), 'horarios.txt').mime).toBe('text/plain');
    expect(() => leerDocumento(Buffer.from([0x68, 0x00, 0x69]), 'raro.txt')).toThrow(AdjuntoInvalidoError);
    expect(() => leerDocumento(Buffer.from('hola'), 'hola.md')).toThrow(AdjuntoInvalidoError);
  });

  it('rechaza vacíos y los que pasan del tope', () => {
    expect(() => leerDocumento(Buffer.alloc(0), 'a.pdf')).toThrow('vacío');
    const grande = Buffer.concat([PDF, Buffer.alloc(MAX_BYTES_DOCUMENTO)]);
    expect(() => leerDocumento(grande, 'a.pdf')).toThrow('pesa demasiado');
  });
});

describe('adjunto en el historial', () => {
  it('lee sólo formas válidas', () => {
    expect(leerAdjuntoGuardado({ tipo: 'documento', nombre: 'a.pdf' })).toEqual({ tipo: 'documento', nombre: 'a.pdf' });
    expect(leerAdjuntoGuardado({ tipo: 'video', nombre: 'a.mp4' })).toBeNull();
    expect(leerAdjuntoGuardado('imagen')).toBeNull();
  });

  it('un mensaje del dueño con foto y sin pie igual aparece, y el del asistente no toma adjuntos', () => {
    const createdAt = new Date();
    const publicos = aMensajesPublicos([
      { role: 'assistant', content: { content: '', humano: true, adjunto: { tipo: 'imagen', nombre: 'foto.jpg' } }, createdAt },
      { role: 'assistant', content: { content: 'Hola', adjunto: { tipo: 'imagen', nombre: 'x.jpg' } }, createdAt },
    ]);
    expect(publicos).toEqual([
      { de: 'dueno', texto: '', adjunto: { tipo: 'imagen', nombre: 'foto.jpg' }, createdAt },
      { de: 'asistente', texto: 'Hola', createdAt },
    ]);
  });
});
