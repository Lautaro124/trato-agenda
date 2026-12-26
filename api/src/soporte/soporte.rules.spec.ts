import { describe, expect, it } from 'vitest';
import { datosDelTicket, etiquetasDe, leerTiposTicket, normalizarTiposTicket, TIPOS_INICIALES, type TipoTicket, reconocerProducto } from './soporte.rules.js';

const FALLA: TipoTicket = {
  id: 'fallas',
  nombre: 'Llegó con fallas',
  ambitos: ['productos'],
  casos: [{ dice: 'No enciende', responde: 'Cargalo una hora.' }],
  datos: ['pedido', 'foto'],
  otros: ['Número de serie'],
  alCompletar: 'pasar',
};

const errorDe = (cambio: Record<string, unknown>) => {
  const resultado = normalizarTiposTicket([{ ...FALLA, ...cambio }]);
  return 'error' in resultado ? resultado.error : null;
};

describe('tipos de ticket', () => {
  it('los de fábrica son válidos y no traen casos inventados', () => {
    expect(normalizarTiposTicket(TIPOS_INICIALES)).toEqual({ tipos: TIPOS_INICIALES });
    expect(TIPOS_INICIALES.every((tipo) => tipo.casos.length === 0)).toBe(true);
  });

  it('guarda los datos propios limpios y descarta los casos vacíos', () => {
    const resultado = normalizarTiposTicket([
      { ...FALLA, otros: ['  Número   de serie ', ''], casos: [{ dice: '', responde: '' }, ...FALLA.casos] },
    ]);
    expect(resultado).toEqual({ tipos: [FALLA] });
  });

  it('rechaza lo que no se puede usar', () => {
    expect(errorDe({ nombre: ' ' })).toMatch(/nombre/);
    expect(errorDe({ ambitos: ['autos'] })).toMatch(/para qué/);
    expect(errorDe({ datos: [], otros: [] })).toMatch(/al menos un dato/);
    expect(errorDe({ otros: ['Color', 'cólor'] })).toMatch(/dos veces/);
    expect(errorDe({ otros: ['Número de pedido'] })).toMatch(/dos veces/);
    expect(errorDe({ otros: ['x'.repeat(61)] })).toMatch(/60/);
    expect(errorDe({ casos: [{ dice: 'No anda', responde: '' }] })).toMatch(/caso común/);
    expect(errorDe({ alCompletar: 'borrar' })).toMatch(/qué pasa/);
    expect(errorDe({ id: 'con espacios' })).not.toBeNull();
    expect(normalizarTiposTicket([FALLA, { ...FALLA, id: 'otro', nombre: 'llego con FALLAS' }])).toHaveProperty('error');
  });

  it('no deja pedir documentos de identidad, ni como dato ni en un caso', () => {
    expect(errorDe({ otros: ['DNI'] })).toMatch(/DNI/);
    expect(errorDe({ casos: [{ dice: 'No llegó', responde: 'Mandame tu DNI' }] })).toMatch(/documento/);
  });

  it('al leer descarta sólo lo dañado', () => {
    expect(leerTiposTicket([FALLA, { id: 'x' }, null])).toEqual([FALLA]);
    expect(leerTiposTicket(null)).toEqual([]);
  });
});

describe('datosDelTicket', () => {
  const dados = [
    { dato: 'numero de pedido', valor: ' 123 ' },
    { dato: 'Número de serie', valor: 'AB-9' },
    { dato: 'Foto del problema', valor: 'dice que la mandó' },
  ];

  it('completa en el orden del tipo, con la descripción de la foto que llegó', () => {
    expect(datosDelTicket(FALLA, dados, 'La mandó por el chat.')).toEqual({
      datos: [
        { etiqueta: 'Número de pedido', valor: '123' },
        { etiqueta: 'Foto del problema', valor: 'La mandó por el chat.' },
        { etiqueta: 'Número de serie', valor: 'AB-9' },
      ],
    });
    expect(etiquetasDe(FALLA)).toHaveLength(3);
  });

  it('no le cree al modelo que hubo foto, ni acepta un dato vacío', () => {
    expect(datosDelTicket(FALLA, dados, null)).toEqual({ faltan: ['Foto del problema'] });
    expect(datosDelTicket(FALLA, [{ dato: 'Número de pedido', valor: '  ' }], 'x')).toEqual({
      faltan: ['Número de pedido', 'Número de serie'],
    });
  });
});

describe('reconocerProducto', () => {
  const productos = [
    { id: 'a', nombre: 'Mate Imperial' },
    { id: 'b', nombre: 'Mate Camionero' },
    { id: 'c', nombre: 'Termo' },
  ];

  it('por el nombre igual, o el único que lo contiene o está nombrado', () => {
    expect(reconocerProducto('mate  IMPERIAL', productos)).toBe('a');
    expect(reconocerProducto('camionero', productos)).toBe('b');
    expect(reconocerProducto('el termo de acero', productos)).toBe('c');
  });

  it('con dos posibles, uno desconocido o muy corto no adivina', () => {
    expect(reconocerProducto('mate', productos)).toBeNull();
    expect(reconocerProducto('bombilla', productos)).toBeNull();
    expect(reconocerProducto('te', productos)).toBeNull();
  });
});
