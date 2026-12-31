import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { ZonaDto } from '../cobertura.controller.js';
import { interpretarRespuesta, limpiarDireccion } from './georef-direcciones.js';
import { BARRIOS_GEO, barrioDePunto, barrioGeoPorId, dentroDeZona, distanciaMetros, validarForma, zonaTocaBarrio, type Punto } from './zonas.js';

const CABILDO_2000: Punto = [-58.45587, -34.56299];
const SANTA_FE_Y_SCALABRINI: Punto = [-58.41595, -34.58515];
const OBELISCO: Punto = [-58.38157, -34.60372];
const BELGRANO = '0209101001';
const PALERMO = '0209801001';

describe('barrios de la Ciudad', () => {
  it('están los 48, con ids de Georef', () => {
    expect(BARRIOS_GEO).toHaveLength(48);
    expect(new Set(BARRIOS_GEO.map((b) => b.id)).size).toBe(48);
  });

  it('ubica un punto en su barrio', () => {
    expect(barrioDePunto(CABILDO_2000)?.nombre).toBe('Belgrano');
    expect(barrioDePunto(SANTA_FE_Y_SCALABRINI)?.nombre).toBe('Palermo');
    expect(barrioDePunto(OBELISCO)?.nombre).toBe('San Nicolás');
    // El río, afuera de todos.
    expect(barrioDePunto([-58.37, -34.55])).toBeNull();
  });
});

describe('zonas', () => {
  const radio = { tipo: 'radio', centro: CABILDO_2000, radioMetros: 500 } as const;

  it('un radio contiene lo que está a menos de su distancia', () => {
    expect(dentroDeZona([-58.452, -34.563], radio)).toBe(true);
    expect(dentroDeZona(SANTA_FE_Y_SCALABRINI, radio)).toBe(false);
    expect(distanciaMetros(CABILDO_2000, SANTA_FE_Y_SCALABRINI)).toBeGreaterThan(4000);
  });

  it('mide con la latitud de la zona: un grado de longitud en Ushuaia es más corto', () => {
    const enLaCiudad = distanciaMetros([-58, -34.6], [-59, -34.6]);
    const enUshuaia = distanciaMetros([-68, -54.8], [-69, -54.8]);
    expect(enLaCiudad).toBeGreaterThan(91_000);
    expect(enUshuaia).toBeLessThan(65_000);
  });

  it('sabe qué barrios toca una zona', () => {
    expect(zonaTocaBarrio(radio, barrioGeoPorId(BELGRANO)!)).toBe(true);
    expect(zonaTocaBarrio(radio, barrioGeoPorId(PALERMO)!)).toBe(false);
    const cuadrado = {
      tipo: 'poligono',
      puntos: [
        [-58.42, -34.582],
        [-58.412, -34.582],
        [-58.412, -34.588],
        [-58.42, -34.588],
      ],
    } as const;
    expect(dentroDeZona(SANTA_FE_Y_SCALABRINI, cuadrado)).toBe(true);
    expect(zonaTocaBarrio(cuadrado, barrioGeoPorId(PALERMO)!)).toBe(true);
    expect(zonaTocaBarrio(cuadrado, barrioGeoPorId(BELGRANO)!)).toBe(false);
  });

  it('valida que la forma esté en el país y con sus topes', () => {
    expect(validarForma({ tipo: 'radio', centro: [-60, -31], radioMetros: 1000 })).toMatchObject({ radioMetros: 1000 });
    expect(validarForma({ tipo: 'radio', centro: [-47, -15], radioMetros: 1000 })).toBeTypeOf('string');
    expect(validarForma({ tipo: 'radio', centro: CABILDO_2000, radioMetros: 60_000 })).toBeTypeOf('string');
    expect(validarForma({ tipo: 'radio', centro: CABILDO_2000, radioMetros: 1500 })).toMatchObject({ radioMetros: 1500 });
    expect(validarForma({ tipo: 'poligono', puntos: [CABILDO_2000, OBELISCO] })).toBeTypeOf('string');
    expect(validarForma({ tipo: 'poligono', puntos: [CABILDO_2000, OBELISCO, [Number.NaN, -34.6]] })).toBeTypeOf('string');
  });
});

describe('Georef', () => {
  it('limpia la dirección y le pone tope', () => {
    expect(limpiarDireccion('  Av.\nCabildo   2000 ')).toBe('Av. Cabildo 2000');
    expect(limpiarDireccion('x'.repeat(300))).toHaveLength(120);
  });

  it('una sola ubicación es la dirección; varias lejos entre sí son ambiguas', () => {
    const una = interpretarRespuesta(
      { direcciones: [{ nomenclatura: 'AV CABILDO 2000', ubicacion: { lat: CABILDO_2000[1], lon: CABILDO_2000[0] } }] },
      distanciaMetros,
    );
    expect(una).toMatchObject({ estado: 'encontrada', direccion: { punto: CABILDO_2000 } });
    const varias = interpretarRespuesta(
      {
        direcciones: [
          { nomenclatura: 'A', ubicacion: { lat: CABILDO_2000[1], lon: CABILDO_2000[0] } },
          { nomenclatura: 'B', ubicacion: { lat: OBELISCO[1], lon: OBELISCO[0] } },
        ],
      },
      distanciaMetros,
    );
    expect(varias.estado).toBe('ambigua');
    expect(interpretarRespuesta({ direcciones: [] }, distanciaMetros).estado).toBe('no_encontrada');
    expect(interpretarRespuesta({ direcciones: [{ ubicacion: { lat: null, lon: null } }] }, distanciaMetros).estado).toBe('no_encontrada');
  });

  it('guarda dónde cae y prefiere las provincias de la cuenta', () => {
    const cuerpo = {
      direcciones: [
        {
          nomenclatura: 'CABILDO 2000, Escobar, Buenos Aires',
          ubicacion: { lat: -34.35, lon: -58.79 },
          provincia: { id: '06' },
          departamento: { id: '06252' },
          localidad_censal: { id: '06252050' },
        },
        {
          nomenclatura: 'AV CABILDO 2000, Comuna 13, Ciudad Autónoma de Buenos Aires',
          ubicacion: { lat: CABILDO_2000[1], lon: CABILDO_2000[0] },
          provincia: { id: '02' },
          departamento: { id: '02091' },
          localidad_censal: { id: 'no es un id' },
        },
      ],
    };
    expect(interpretarRespuesta(cuerpo, distanciaMetros).estado).toBe('ambigua');
    expect(interpretarRespuesta(cuerpo, distanciaMetros, ['02'])).toMatchObject({
      estado: 'encontrada',
      direccion: { provinciaId: '02', departamentoId: '02091', localidadCensalId: null },
    });
    // Si ninguna cae donde trabaja la cuenta, cuentan todas.
    expect(interpretarRespuesta(cuerpo, distanciaMetros, ['14']).estado).toBe('ambigua');
  });
});

describe('ZonaDto', () => {
  it('acepta un polígono de pares y rechaza lo que no lo es', async () => {
    const poligono = { nombre: 'Z', estado: 'atiende', tipo: 'poligono', puntos: [[-58.42, -34.58], [-58.41, -34.58], [-58.41, -34.59]] };
    expect(await validate(plainToInstance(ZonaDto, poligono))).toHaveLength(0);
    expect(await validate(plainToInstance(ZonaDto, { ...poligono, puntos: [[1], [2], [3]] }))).not.toHaveLength(0);
    const radio = { nombre: 'R', estado: 'no_llega', tipo: 'radio', centro: [-58.45, -34.56], radioMetros: 1000, base: null };
    expect(await validate(plainToInstance(ZonaDto, radio))).toHaveLength(0);
    expect(await validate(plainToInstance(ZonaDto, { ...radio, radioMetros: 1.5 }))).not.toHaveLength(0);
  });
});
