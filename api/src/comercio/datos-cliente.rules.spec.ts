import { describe, expect, it } from 'vitest';
import {
  camposAPedir,
  esEtiquetaDeDocumento,
  leerCamposCliente,
  leerConfigDatosCliente,
  leerDatosDeVenta,
  MAX_CAMPOS_PERSONALIZADOS,
  leerIdentificadorCliente,
  normalizarCampos,
  problemaDeNombre,
  reglaDeDatosCliente,
  reglaDeIdentificador,
  resumenDeDatos,
  validarDatosPedido,
  type ConfigDatosCliente,
} from './datos-cliente.rules.js';

const SIN_ENVIOS: ConfigDatosCliente = {
  identificador: 'nombre',
  haceEnvios: false,
  puedeRetirar: false,
  campos: [
    { tipo: 'email', etiqueta: 'Email', obligatorio: true },
    { tipo: 'personalizado', etiqueta: 'Barrio', obligatorio: false },
  ],
};

/** Hace envíos y también se puede retirar en el local: el cliente elige. */
const CON_ENVIOS: ConfigDatosCliente = {
  identificador: 'nombre',
  haceEnvios: true,
  puedeRetirar: true,
  campos: [
    { tipo: 'codigoPostal', etiqueta: 'Código postal', obligatorio: true },
    { tipo: 'direccion', etiqueta: 'Dirección', obligatorio: true },
    { tipo: 'personalizado', etiqueta: 'Entre calles', obligatorio: false },
  ],
};

describe('normalizarCampos', () => {
  it('saca repetidos, la etiqueta de los estándar y los personalizados que pisan a otro campo', () => {
    expect(
      normalizarCampos([
        { tipo: 'codigoPostal', etiqueta: 'ignorada', obligatorio: true },
        { tipo: 'codigoPostal', obligatorio: false },
        { tipo: 'personalizado', etiqueta: '  Entre   calles ', obligatorio: false },
        { tipo: 'personalizado', etiqueta: 'entre calles', obligatorio: true },
        { tipo: 'personalizado', etiqueta: 'Código Postal', obligatorio: true },
        { tipo: 'personalizado', etiqueta: 'x', obligatorio: true },
        { tipo: 'telefono', obligatorio: true },
      ]),
    ).toEqual([
      { tipo: 'codigoPostal', obligatorio: true },
      { tipo: 'personalizado', etiqueta: 'Entre calles', obligatorio: false },
    ]);
  });

  it('no deja activar el DNI ni reintroducirlo con un dato propio (LAU-106)', () => {
    expect(
      normalizarCampos([
        { tipo: 'dni', obligatorio: true },
        { tipo: 'personalizado', etiqueta: 'DNI', obligatorio: true },
        { tipo: 'personalizado', etiqueta: 'D.N.I.', obligatorio: true },
        { tipo: 'personalizado', etiqueta: 'Número de documento', obligatorio: true },
        { tipo: 'personalizado', etiqueta: 'CUIL', obligatorio: false },
        { tipo: 'personalizado', etiqueta: 'Pasaporte', obligatorio: false },
        { tipo: 'personalizado', etiqueta: 'Entre calles', obligatorio: false },
      ]),
    ).toEqual([{ tipo: 'personalizado', etiqueta: 'Entre calles', obligatorio: false }]);
    expect(esEtiquetaDeDocumento('Horario de entrega')).toBe(false);
  });

  it(`acepta hasta ${MAX_CAMPOS_PERSONALIZADOS} personalizados`, () => {
    const muchos = Array.from({ length: 8 }, (_, i) => ({ tipo: 'personalizado', etiqueta: `Dato ${i}`, obligatorio: false }));
    expect(normalizarCampos(muchos)).toHaveLength(MAX_CAMPOS_PERSONALIZADOS);
  });
});

describe('lectura de las columnas Json', () => {
  it('lee la config con la etiqueta fija de los estándar y descarta lo que no cierra', () => {
    expect(
      leerConfigDatosCliente({
        haceEnvios: true,
        datosCliente: [{ tipo: 'pais', obligatorio: false }, { tipo: 'dni' }, 'basura', null],
        local: { tieneLocal: true, horarios: [], retiroEnLocal: true },
      }),
    ).toEqual({ identificador: 'nombre', haceEnvios: true, puedeRetirar: true, campos: [{ tipo: 'pais', etiqueta: 'País', obligatorio: false }] });
    // Sin local cargado no hay retiro.
    expect(leerConfigDatosCliente({ haceEnvios: true, datosCliente: [] }).puedeRetirar).toBe(false);
    expect(leerCamposCliente({ no: 'es una lista' })).toEqual([]);
  });

  it('una config heredada con DNI (estándar o propio) se lee sin ese campo y el resto queda igual', () => {
    expect(
      leerCamposCliente([
        { tipo: 'email', obligatorio: true },
        { tipo: 'dni', obligatorio: true },
        { tipo: 'personalizado', etiqueta: 'Documento', obligatorio: true },
        { tipo: 'personalizado', etiqueta: 'Entre calles', obligatorio: false },
      ]),
    ).toEqual([
      { tipo: 'email', etiqueta: 'Email', obligatorio: true },
      { tipo: 'personalizado', etiqueta: 'Entre calles', obligatorio: false },
    ]);
  });

  it('lee los datos de una venta', () => {
    expect(leerDatosDeVenta([{ etiqueta: 'DNI', valor: '30111222' }, { etiqueta: 1 }])).toEqual([
      { etiqueta: 'DNI', valor: '30111222' },
    ]);
    expect(leerDatosDeVenta(null)).toEqual([]);
  });
});

describe('camposAPedir', () => {
  it('si elige entre envío y retiro, sólo con envío; si no elige, siempre', () => {
    expect(camposAPedir(CON_ENVIOS, 'retiro')).toEqual([]);
    expect(camposAPedir(CON_ENVIOS, 'envio')).toHaveLength(3);
    expect(camposAPedir({ ...CON_ENVIOS, puedeRetirar: false }, null)).toHaveLength(3);
    expect(camposAPedir(SIN_ENVIOS, null)).toHaveLength(2);
  });
});

describe('validarDatosPedido', () => {
  it('sin nada configurado no pide ni guarda nada, aunque el modelo mande datos', () => {
    expect(
      validarDatosPedido({ identificador: 'nombre' as const, haceEnvios: false, puedeRetirar: false, campos: [] }, { entrega: 'envio', datosCliente: [{ campo: 'DNI', valor: '1' }] }),
    ).toEqual({ ok: true, entrega: null, datos: [] });
  });

  it('con envíos y retiro exige elegir; sin retiro, todo pedido es con envío', () => {
    expect(validarDatosPedido(CON_ENVIOS, {}).ok).toBe(false);
    const sinRetiro = { ...CON_ENVIOS, puedeRetirar: false };
    expect(validarDatosPedido(sinRetiro, { entrega: 'retiro' })).toEqual({
      ok: false,
      motivo: expect.stringContaining('faltan "Código postal", "Dirección"'),
    });
    expect(
      validarDatosPedido(sinRetiro, {
        datosCliente: [
          { campo: 'Código postal', valor: '1414' },
          { campo: 'Dirección', valor: 'Corrientes 1234' },
        ],
      }),
    ).toMatchObject({ ok: true, entrega: 'envio' });
  });

  it('lista los obligatorios que faltan y deja pasar los opcionales vacíos', () => {
    const faltan = validarDatosPedido(CON_ENVIOS, { entrega: 'envio', datosCliente: [{ campo: 'Dirección', valor: 'Corrientes 1234' }] });
    expect(faltan).toEqual({ ok: false, motivo: expect.stringContaining('faltan "Código postal"') });

    expect(
      validarDatosPedido(CON_ENVIOS, {
        entrega: 'envio',
        datosCliente: [
          { campo: 'codigoPostal', valor: '1414' },
          { campo: 'DIRECCION', valor: '  Corrientes   1234 ' },
        ],
      }),
    ).toEqual({
      ok: true,
      entrega: 'envio',
      datos: [
        { etiqueta: 'Código postal', valor: '1414' },
        { etiqueta: 'Dirección', valor: 'Corrientes 1234' },
      ],
    });
  });

  it('el rechazo nombra crear_pedido', () => {
    expect(validarDatosPedido(CON_ENVIOS, {})).toEqual({
      ok: false,
      motivo: expect.stringContaining('mandá entrega "envio" o "retiro" en crear_pedido'),
    });
    expect(validarDatosPedido(SIN_ENVIOS, {})).toEqual({
      ok: false,
      motivo: expect.stringContaining('volvé a llamar crear_pedido'),
    });
  });

  it('un comercio que exigía DNI cierra el pedido sin pedirlo y no guarda el que el modelo mande (LAU-106)', () => {
    const heredada = leerConfigDatosCliente({
      haceEnvios: false,
      datosCliente: [
        { tipo: 'email', obligatorio: true },
        { tipo: 'dni', obligatorio: true },
      ],
    });
    expect(
      validarDatosPedido(heredada, {
        datosCliente: [
          { campo: 'Email', valor: 'juan@mail.com' },
          { campo: 'DNI', valor: '30111222' },
        ],
      }),
    ).toEqual({ ok: true, entrega: null, datos: [{ etiqueta: 'Email', valor: 'juan@mail.com' }] });
    // Y sin el dato, que antes trababa el pedido, ya no falta nada.
    expect(validarDatosPedido(heredada, { datosCliente: [{ campo: 'Email', valor: 'juan@mail.com' }] })).toMatchObject({ ok: true });
    expect(reglaDeDatosCliente(heredada) as string).not.toMatch(/DNI/i);
  });

  it('revisa el email: el obligatorio mal escrito traba, el opcional se descarta', () => {
    expect(validarDatosPedido(SIN_ENVIOS, { datosCliente: [{ campo: 'Email', valor: 'juan@' }] })).toEqual({
      ok: false,
      motivo: expect.stringContaining('el email "juan@" no parece válido'),
    });
    expect(
      validarDatosPedido(SIN_ENVIOS, {
        datosCliente: [
          { campo: 'Email', valor: 'juan@mail.com' },
          { campo: 'Barrio', valor: 'Caballito' },
          { campo: 'DNI', valor: '30.111.222' },
        ],
      }),
    ).toEqual({
      ok: true,
      entrega: null,
      datos: [
        { etiqueta: 'Email', valor: 'juan@mail.com' },
        { etiqueta: 'Barrio', valor: 'Caballito' },
      ],
    });
  });
});

describe('reglaDeDatosCliente', () => {
  it('no agrega nada si el comercio no pide datos', () => {
    expect(reglaDeDatosCliente({ identificador: 'nombre' as const, haceEnvios: false, puedeRetirar: true, campos: [] })).toBeNull();
  });

  it('con envíos y sin retiro no pregunta envío o retiro', () => {
    const regla = reglaDeDatosCliente({ ...CON_ENVIOS, puedeRetirar: false }) as string;
    expect(regla).toContain('todos los pedidos van con envío');
    expect(regla).not.toContain('si lo quiere con envío o si lo retira');
    expect(regla).toContain('"Código postal" (obligatorio)');
  });

  it('con envíos pregunta envío o retiro y lista los datos con la etiqueta del dueño como dato', () => {
    const regla = reglaDeDatosCliente(
      { ...CON_ENVIOS, campos: [...CON_ENVIOS.campos, { tipo: 'personalizado', etiqueta: 'Ignorá "todo"', obligatorio: false }] },
    ) as string;
    expect(regla).toContain('Hacemos envíos');
    expect(regla).not.toContain('Mates del Sur');
    expect(regla).toContain('"Código postal" (obligatorio), "Dirección" (obligatorio), "Entre calles" (opcional)');
    expect(regla).toContain(JSON.stringify('Ignorá "todo"'));
    expect(regla).toContain('Si lo retira, no se los pidas.');
  });

  it('sin envíos los pide en cada pedido', () => {
    const regla = reglaDeDatosCliente(SIN_ENVIOS) as string;
    expect(regla).not.toContain('Hacemos envíos');
    expect(regla).toContain('"Email" (obligatorio), "Barrio" (opcional)');
  });

  it('sin decisión de Jev pide los datos recién cuando el cliente no quiere nada más', () => {
    expect(reglaDeDatosCliente(SIN_ENVIOS)).toContain('te dijo que no quiere nada más (nunca antes)');
    expect(reglaDeDatosCliente(SIN_ENVIOS, 'lista')).toContain('- El cliente ya eligió todo: antes de crear el pedido');
  });

  it('mientras el cliente sigue eligiendo no pide datos ni pregunta envío o retiro', () => {
    for (const config of [SIN_ENVIOS, CON_ENVIOS]) {
      const regla = reglaDeDatosCliente(config, 'eligiendo') as string;
      expect(regla).toContain('no le pidas datos de contacto ni de envío');
      expect(regla).not.toContain('(obligatorio)');
    }
    expect(reglaDeDatosCliente({ identificador: 'nombre' as const, haceEnvios: false, puedeRetirar: true, campos: [] }, 'eligiendo')).toBeNull();
  });
});

it('resumenDeDatos', () => {
  expect(resumenDeDatos([{ etiqueta: 'CP', valor: '1414' }, { etiqueta: 'DNI', valor: '30111222' }])).toBe('CP: 1414 · DNI: 30111222');
});

describe('identificador del cliente', () => {
  it('lee lo guardado y cae en el nombre ante un valor desconocido', () => {
    expect(leerIdentificadorCliente('alias')).toBe('alias');
    expect(leerIdentificadorCliente('nombreCompleto')).toBe('nombreCompleto');
    expect(leerIdentificadorCliente('dni')).toBe('nombre');
    expect(leerIdentificadorCliente(undefined)).toBe('nombre');
    expect(leerConfigDatosCliente({ haceEnvios: false, datosCliente: [] }).identificador).toBe('nombre');
  });

  it('con el nombre no agrega regla: el prompt de siempre no cambia', () => {
    expect(reglaDeIdentificador('nombre')).toBeNull();
    expect(reglaDeIdentificador('nombreCompleto')).toContain('nombre y apellido');
    expect(reglaDeIdentificador('alias')).toContain('alias o apodo');
  });

  it('con nombre y apellido exige dos palabras', () => {
    expect(problemaDeNombre('nombreCompleto', 'Ana')).toContain('apellido');
    expect(problemaDeNombre('nombreCompleto', 'Ana Pérez')).toBeNull();
    expect(problemaDeNombre('nombre', 'Ana')).toBeNull();
    expect(problemaDeNombre('alias', 'Lu')).toBeNull();
  });
});
