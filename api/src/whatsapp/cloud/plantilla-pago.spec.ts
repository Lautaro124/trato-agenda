import { describe, expect, it } from 'vitest';
import {
  definicionDePlantilla,
  estadoDePlantilla,
  mensajeDePlantilla,
  motivoDeCodigo,
  nombreParaPlantilla,
  PLANTILLA_PAGO,
  ventanaAbierta,
  VENTANA_MS,
  type PlantillaDeMeta,
} from './plantilla-pago.js';

const APROBADA: PlantillaDeMeta = {
  estado: 'APPROVED',
  categoria: 'UTILITY',
  formato: 'POSITIONAL',
  componentes: [{ type: 'BODY', text: PLANTILLA_PAGO.cuerpo }],
};

describe('estadoDePlantilla', () => {
  it('sólo da por aprobada la de utilidad, con el texto esperado', () => {
    expect(estadoDePlantilla(APROBADA)).toBe('aprobada');
    // Las posicionales pueden venir sin formato, y Meta Manager puede cambiar los saltos de línea.
    expect(
      estadoDePlantilla({
        ...APROBADA,
        formato: null,
        componentes: [{ type: 'body', text: PLANTILLA_PAGO.cuerpo.replace('\n', '\r\n\r\n') }],
      }),
    ).toBe('aprobada');
  });

  it.each([
    ['PENDING', 'pendiente'],
    ['REJECTED', 'rechazada'],
    ['PAUSED', 'pausada'],
    ['DISABLED', 'deshabilitada'],
    ['IN_APPEAL', 'no_disponible'],
    ['ARCHIVED', 'no_disponible'],
    ['', 'no_disponible'],
    ['constructor', 'no_disponible'],
  ])('con el estado "%s" no se puede usar (%s)', (estado, esperado) => {
    expect(estadoDePlantilla({ ...APROBADA, estado })).toBe(esperado);
  });

  it('no usa una que no existe, cambió de categoría o es otra con el mismo nombre', () => {
    expect(estadoDePlantilla(null)).toBe('no_existe');
    expect(estadoDePlantilla({ ...APROBADA, categoria: 'MARKETING' })).toBe('otra_categoria');
    expect(estadoDePlantilla({ ...APROBADA, formato: 'NAMED' })).toBe('incompatible');
    expect(estadoDePlantilla({ ...APROBADA, componentes: [] })).toBe('incompatible');
    expect(estadoDePlantilla({ ...APROBADA, componentes: [null] })).toBe('incompatible');
    expect(
      estadoDePlantilla({ ...APROBADA, componentes: [{ type: 'BODY', text: 'Pedido {{1}} del {{2}} pagado.' }] }),
    ).toBe('incompatible');
    expect(
      estadoDePlantilla({ ...APROBADA, componentes: [...APROBADA.componentes, { type: 'FOOTER', text: '20% off' }] }),
    ).toBe('incompatible');
  });

  it('la que crea Trato es la que después reconoce', () => {
    const { parameter_format: formato, components: componentes, category: categoria } = definicionDePlantilla();
    expect(estadoDePlantilla({ estado: 'APPROVED', categoria, formato, componentes })).toBe('aprobada');
  });
});

describe('mensajeDePlantilla', () => {
  it('arma los parámetros en orden, con el monto de la base, y el texto que lee el cliente', () => {
    expect(mensajeDePlantilla({ nombreCliente: ' Juan Pérez ', totalCentavos: 4_500_050, moneda: 'ARS' })).toEqual({
      template: {
        name: 'payment_received',
        language: { code: 'es_AR' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: 'Juan' },
              { type: 'text', text: '$ 45.000,50' },
            ],
          },
        ],
      },
      texto: 'Hola, Juan. Tu pago de $ 45.000,50 fue aprobado.\nGracias por tu compra.',
    });
    expect(mensajeDePlantilla({ nombreCliente: null, totalCentavos: 2_000, moneda: 'USD' })?.texto).toContain(
      'Hola, cliente. Tu pago de US$ 20 fue',
    );
  });

  it.each([null, 0, -100, 10.5, Number.NaN])('sin un importe válido (%s) no arma nada', (totalCentavos) => {
    expect(mensajeDePlantilla({ nombreCliente: 'Ana', totalCentavos, moneda: 'ARS' })).toBeNull();
  });
});

describe('nombreParaPlantilla', () => {
  it.each(['Ana', 'José', "D'Angelo", 'María-José', 'Ñandú'])('deja pasar "%s"', (nombre) => {
    expect(nombreParaPlantilla(nombre)).toBe(nombre);
  });

  it.each([null, '', '  \n ', 'https://estafa.com', 'estafa.com', '{{2}}', '*Ana*', '5491122334455', 'a'.repeat(60)])(
    'reemplaza "%s"',
    (nombre) => {
      expect(nombreParaPlantilla(nombre)).toBe('cliente');
    },
  );
});

describe('ventanaAbierta', () => {
  it('dura 24 h justas y sin mensajes está cerrada', () => {
    expect(ventanaAbierta(0, VENTANA_MS - 1)).toBe(true);
    expect(ventanaAbierta(0, VENTANA_MS)).toBe(false);
    expect(ventanaAbierta(null, 0)).toBe(false);
  });
});

it('motivoDeCodigo traduce los códigos de Meta y nunca deja pasar otra cosa', () => {
  expect(motivoDeCodigo(131047)).toBe('ventana_cerrada');
  expect(motivoDeCodigo(131042)).toBe('pago_en_meta');
  expect(motivoDeCodigo(132001)).toBe('plantilla_no_disponible');
  expect(motivoDeCodigo(132015)).toBe('plantilla_pausada');
  expect(motivoDeCodigo(null)).toBe('rechazado_por_meta');
  expect(motivoDeCodigo(999)).toBe('rechazado_por_meta');
});
