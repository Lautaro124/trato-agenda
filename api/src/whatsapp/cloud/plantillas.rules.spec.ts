import { describe, expect, it } from 'vitest';
import { definicionDePlantilla, estadoDePlantilla, PLANTILLA_PAGO } from './plantilla-pago.js';
import {
  armarMensaje,
  claveDeEtiqueta,
  cuerpoParaMeta,
  esEditable,
  limpiarValor,
  motivoDeRechazo,
  nombreEnMeta,
  normalizarTexto,
  paraMeta,
  PLANTILLAS_DE_TRATO,
  problemaDe,
  type Envio,
  type VariablePropia,
} from './plantillas.rules.js';

const VARIABLES = new Map<string, VariablePropia>([
  ['direccion', { clave: 'direccion', etiqueta: 'Dirección', tipo: 'fija', valor: 'San Martín 450' }],
  ['dia', { clave: 'dia', etiqueta: 'Día', tipo: 'enviar', valor: 'el jueves' }],
]);
const problema = (texto: string, envio: Envio = 'manual') => problemaDe({ nombre: 'Aviso', envio, texto }, VARIABLES);

describe('las de Trato', () => {
  it.each(PLANTILLAS_DE_TRATO)('$nombre cumple las mismas reglas que las propias', (plantilla) => {
    expect(problemaDe(plantilla, new Map())).toBeNull();
    expect(plantilla.nombreMeta).toMatch(/^[a-z0-9_]+$/);
  });

  it('la de pago es la misma que ya existe en las cuentas', () => {
    expect(paraMeta(PLANTILLAS_DE_TRATO[0]!, new Map())).toEqual(PLANTILLA_PAGO);
  });
});

describe('problemaDe', () => {
  it('acepta un texto con variables de Trato y propias', () => {
    expect(problema('Hola, {nombre}. Pasá {dia} por {direccion}. ¡Gracias!')).toBeNull();
    expect(problema('Gracias por tu compra.')).toBeNull();
  });

  it.each([
    ['', 'Escribí el texto'],
    ['   \n ', 'Escribí el texto'],
    ['a'.repeat(1025), '1.024'],
    ['{nombre}, tu pedido está listo.', 'no puede empezar'],
    ['¡{nombre}, tu pedido está listo!', 'no puede empezar'],
    ['Tu pedido está listo, {nombre}', 'no puede terminar'],
    ['Tu pedido está listo, {nombre}!', 'no puede terminar'],
    ['Hola {nombre} {direccion} gracias.', 'están juntas'],
    ['Hola {nombre}{direccion} gracias.', 'están juntas'],
    ['Hola, {inventada}. Gracias.', '{inventada} no existe'],
    ['Hola, {{1}}. Gracias.', '{1} no existe'],
    ['Hola, {{nombre}}. Gracias.', 'llaves sueltas'],
    ['Hola, {constructor}. Gracias.', '{constructor} no existe'],
    ['Pagaste {total} hoy.', 'no está disponible'],
  ])('rechaza "%.40s"', (texto, esperado) => {
    expect(problema(texto)).toContain(esperado);
  });

  it('en las que salen solas hay datos del pedido, pero no variables para escribir al enviar', () => {
    expect(problema('Recibimos {total} por {detalle}. Retiralo en {direccion}. Gracias.', 'pago')).toBeNull();
    expect(problema('Te esperamos {dia} en el local.', 'pago')).toContain('sale sola');
  });

  it('cuenta el largo que le llega a Meta, y pide un nombre', () => {
    const vs = new Map([['a', { clave: 'a', etiqueta: 'A', tipo: 'fija', valor: 'x' } as const]]);
    const texto = `${'b {a} '.repeat(170)}fin`;
    expect(texto.length).toBeLessThanOrEqual(1024);
    expect(problemaDe({ nombre: 'x', envio: 'manual', texto }, vs)).toContain('1.024');
    expect(problemaDe({ nombre: ' ', envio: 'manual', texto: 'Hola' }, vs)).toContain('nombre');
  });
});

describe('lo que va a Meta', () => {
  it('numera cada aparición en orden y manda un ejemplo por cada una', () => {
    const plantilla = { nombreMeta: 'x', texto: 'Hola, {nombre}. Es {dia} en {direccion}, {nombre}. ¡Gracias!' };
    expect(cuerpoParaMeta(plantilla.texto)).toBe('Hola, {{1}}. Es {{2}} en {{3}}, {{4}}. ¡Gracias!');
    expect(paraMeta(plantilla, VARIABLES).ejemplos).toEqual(['Ana', 'el jueves', 'San Martín 450', 'Ana']);
  });

  it('reconoce la propia y no otra con el mismo nombre', () => {
    const enviable = paraMeta({ nombreMeta: 'x', texto: 'Pasá {dia} por el local.' }, VARIABLES);
    const { category: categoria, parameter_format: formato, components: componentes } = definicionDePlantilla(enviable);
    const enMeta = { estado: 'APPROVED', categoria, formato, componentes };
    expect(estadoDePlantilla(enMeta, enviable.cuerpo)).toBe('aprobada');
    expect(estadoDePlantilla(enMeta, 'Pasá {{1}} por la tienda.')).toBe('incompatible');
  });

  it('sin variables no manda ejemplos ni parámetros', () => {
    const plantilla = { nombreMeta: 'x', texto: 'Hoy cerramos a las 18.' };
    expect(definicionDePlantilla(paraMeta(plantilla, new Map())).components).toEqual([{ type: 'BODY', text: plantilla.texto }]);
    expect(armarMensaje(plantilla, new Map())).toEqual({
      template: { name: 'x', language: { code: 'es_AR' } },
      texto: plantilla.texto,
    });
  });

  it('el nombre sólo lleva lo que Meta acepta', () => {
    expect(nombreEnMeta('¡Pedido listo, señor!', 'a1b2')).toBe('trato_pedido_listo_senor_a1b2');
    expect(nombreEnMeta('🎉', 'a1b2')).toBe('trato_a1b2');
    expect(nombreEnMeta('Ñandú '.repeat(20), 'a1b2')).toMatch(/^[a-z0-9_]{1,60}$/);
  });
});

describe('armarMensaje', () => {
  it('un valor es un dato: no abre otra variable ni rompe el reemplazo', () => {
    const mensaje = armarMensaje(
      { nombreMeta: 'x', texto: 'Hola, {nombre}. Pasá por {direccion} hoy.' },
      new Map([
        ['nombre', '{direccion}'],
        ['direccion', "$& $1 $'"],
      ]),
    );
    expect(mensaje!.texto).toBe("Hola, {direccion}. Pasá por $& $1 $' hoy.");
    expect(mensaje!.template.components).toEqual([
      {
        type: 'body',
        parameters: [
          { type: 'text', text: '{direccion}' },
          { type: 'text', text: "$& $1 $'" },
        ],
      },
    ]);
  });

  it('sin algún valor no arma nada', () => {
    const plantilla = { nombreMeta: 'x', texto: 'Hola, {nombre}. Gracias.' };
    expect(armarMensaje(plantilla, new Map())).toBeNull();
    expect(armarMensaje(plantilla, new Map([['nombre', ' \n\t ']]))).toBeNull();
  });
});

it('limpiarValor deja una línea, sin caracteres de control y con tope', () => {
  expect(limpiarValor(' uno\n\ndos\t\ttres\u0000     cuatro ')).toBe('uno dos tres cuatro');
  expect(limpiarValor('a'.repeat(200))).toHaveLength(120);
});

it('normalizarTexto y claveDeEtiqueta', () => {
  expect(normalizarTexto(' Hola\r\n\r\n\r\n\r\nchau ')).toBe('Hola\n\nchau');
  expect(claveDeEtiqueta('  Día de Retiro (ñ)  ')).toBe('dia_de_retiro_n');
  expect(claveDeEtiqueta('¿?')).toBe('');
});

it('sólo se edita lo que no está en Meta o Meta no aceptó', () => {
  for (const estado of ['borrador', 'rechazada', 'no_existe', 'otra_categoria'] as const) expect(esEditable(estado)).toBe(true);
  for (const estado of ['aprobada', 'pendiente', 'pausada', 'incompatible', 'sin_verificar'] as const) {
    expect(esEditable(estado)).toBe(false);
  }
});

it('motivoDeRechazo agrupa los códigos de Meta', () => {
  expect(motivoDeRechazo('PROMOTIONAL')).toBe('promocion');
  expect(motivoDeRechazo('INVALID_FORMAT')).toBe('formato');
  expect(motivoDeRechazo('SCAM')).toBe('contenido');
  expect(motivoDeRechazo('constructor')).toBe('otro');
  expect(motivoDeRechazo(null)).toBe('otro');
});
