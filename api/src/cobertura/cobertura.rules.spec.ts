import { interpretarLocalidad } from '../envios/geo/catalogo.js';
import {
  busquedaDeDireccion,
  formatearResolucionCobertura,
  resolverCobertura,
  separarLugarDeDireccion,
  validarCobertura,
  validarZonas,
  type ConfigCobertura,
  type EstadoCobertura,
  type LugarRegla,
  type ZonaCoberturaRegla,
} from './cobertura.rules.js';
import type { Punto } from './geo/zonas.js';

// Ids de Georef (envios/geo/georef-ar.data.ts).
const CABA = '02';
const PALERMO = '0209801001';
const FLORES = '0204901001';
const BUENOS_AIRES = '06';
const CORDOBA = '14';

const derivar: ConfigCobertura = { sinMarcar: 'derivar', proximamenteDesde: null };
const barrio = (localidadId: string, estado: EstadoCobertura): LugarRegla => ({
  nivel: 'localidad',
  provinciaId: CABA,
  localidadId,
  cp: null,
  estado,
});
const provincia = (provinciaId: string, estado: EstadoCobertura): LugarRegla => ({
  nivel: 'provincia',
  provinciaId,
  localidadId: null,
  cp: null,
  estado,
});

describe('resolverCobertura', () => {
  it('dice que atiende en un barrio marcado', () => {
    const r = resolverCobertura(derivar, [barrio(PALERMO, 'atiende')], { localidad: 'Palermo' });
    expect(r.estado).toBe('atiende');
    expect(r.destino.localidad).toBe('Palermo');
    expect(r.siguienteAccion).toBe('informar');
  });

  it('informa los próximamente con el "desde" del dueño', () => {
    const r = resolverCobertura({ sinMarcar: 'derivar', proximamenteDesde: 'marzo' }, [barrio(FLORES, 'proximamente')], {
      localidad: 'flores',
      provincia: 'CABA',
    });
    expect(r.estado).toBe('proximamente');
    expect(r.desde).toBe('marzo');
    expect(formatearResolucionCobertura(r)).toContain('desde marzo');
  });

  it('lo más específico gana: un barrio "no llego" dentro de una ciudad que atiende', () => {
    const lugares = [provincia(CABA, 'atiende'), barrio(FLORES, 'no_llega')];
    expect(resolverCobertura(derivar, lugares, { localidad: 'Flores', provincia: 'CABA' }).estado).toBe('no_llega');
    expect(resolverCobertura(derivar, lugares, { localidad: 'Palermo' }).estado).toBe('atiende');
  });

  it('lo no marcado se deriva o se niega según la configuración', () => {
    const lugares = [barrio(PALERMO, 'atiende')];
    const derivado = resolverCobertura(derivar, lugares, { provincia: 'Córdoba' });
    expect(derivado.estado).toBe('sin_marcar');
    expect(derivado.siguienteAccion).toBe('derivar');
    const negado = resolverCobertura({ sinMarcar: 'no_llega', proximamenteDesde: null }, lugares, { provincia: 'Córdoba' });
    expect(negado.estado).toBe('no_llega');
  });

  it('pide el barrio si la ciudad tiene respuestas distintas', () => {
    const r = resolverCobertura(derivar, [barrio(PALERMO, 'atiende')], { provincia: 'Capital Federal' });
    expect(r.estado).toBe('falta_dato');
    expect(r.faltante).toBe('localidad');
    expect(r.siguienteAccion).toBe('pedir_dato');
  });

  it('responde una provincia entera sin pedir más si es uniforme', () => {
    expect(resolverCobertura(derivar, [provincia(CORDOBA, 'atiende')], { provincia: 'Cba' }).estado).toBe('atiende');
  });

  it('no elige un lugar dudoso', () => {
    const r = resolverCobertura(derivar, [barrio(PALERMO, 'atiende')], { localidad: 'Palermmo' });
    expect(r.estado).toBe('ubicacion_incierta');
    expect(r.siguienteAccion).toBe('confirmar_ubicacion');
  });

  it('sin datos de ubicación pide la localidad', () => {
    expect(resolverCobertura(derivar, [], {}).estado).toBe('falta_dato');
  });
});

describe('validarCobertura', () => {
  it('normaliza la provincia desde la localidad del catálogo', () => {
    const r = validarCobertura(derivar, [{ nivel: 'localidad', provinciaId: BUENOS_AIRES, localidadId: PALERMO, cp: null, estado: 'atiende' }]);
    expect(r.ok && r.lugares[0]).toMatchObject({ provinciaId: CABA, clave: `localidad:${PALERMO}` });
  });

  it('rechaza un lugar repetido', () => {
    const r = validarCobertura(derivar, [barrio(PALERMO, 'atiende'), barrio(PALERMO, 'no_llega')]);
    expect(r.ok).toBe(false);
  });

  it('rechaza lugares que no están en el catálogo', () => {
    expect(validarCobertura(derivar, [barrio('99999999', 'atiende')]).ok).toBe(false);
  });

  it('limpia el "desde cuándo" y le pone tope', () => {
    const r = validarCobertura({ sinMarcar: 'derivar', proximamenteDesde: '  marzo   2027 ' }, []);
    expect(r.ok && r.config.proximamenteDesde).toBe('marzo 2027');
    expect(validarCobertura({ sinMarcar: 'derivar', proximamenteDesde: 'x'.repeat(41) }, []).ok).toBe(false);
  });
});

describe('zonas y radios', () => {
  const BELGRANO = '0209101001';
  const CABILDO_2000: Punto = [-58.45587, -34.56299];
  const LIBERTADOR_Y_LA_PAMPA: Punto = [-58.4395, -34.5615];
  const radio: ZonaCoberturaRegla = {
    nombre: 'Cerca de la base',
    estado: 'no_llega',
    forma: { tipo: 'radio', centro: CABILDO_2000, radioMetros: 500 },
    base: 'Av. Cabildo 2000',
  };
  const lugares = [barrio(BELGRANO, 'atiende'), barrio(PALERMO, 'atiende')];

  it('si el barrio toca una zona con otra respuesta, pide la dirección', () => {
    const r = resolverCobertura(derivar, lugares, { localidad: 'Belgrano' }, [radio]);
    expect(r.estado).toBe('falta_dato');
    expect(r.faltante).toBe('direccion');
    expect(formatearResolucionCobertura(r)).toContain('calle y la altura');
  });

  it('un barrio que la zona no toca responde como siempre', () => {
    expect(resolverCobertura(derivar, lugares, { localidad: 'Palermo' }, [radio]).estado).toBe('atiende');
  });

  it('con la dirección ubicada manda la zona, y afuera de ella el barrio', () => {
    expect(resolverCobertura(derivar, lugares, {}, [radio], CABILDO_2000).estado).toBe('no_llega');
    const afuera = resolverCobertura(derivar, lugares, {}, [radio], LIBERTADOR_Y_LA_PAMPA);
    expect(afuera.estado).toBe('atiende');
    expect(afuera.destino.localidad).toBe('Belgrano');
  });

  it('con dos zonas encima gana la más chica', () => {
    const grande: ZonaCoberturaRegla = { ...radio, estado: 'atiende', forma: { tipo: 'radio', centro: CABILDO_2000, radioMetros: 3000 } };
    const chica: ZonaCoberturaRegla = { ...radio, estado: 'proximamente', forma: { tipo: 'radio', centro: CABILDO_2000, radioMetros: 300 } };
    const r = resolverCobertura({ sinMarcar: 'derivar', proximamenteDesde: 'marzo' }, [], {}, [grande, chica], CABILDO_2000);
    expect(r.estado).toBe('proximamente');
    expect(r.desde).toBe('marzo');
  });

  it('sin lugares marcados, una zona igual decide adentro y pide la dirección en su barrio', () => {
    expect(resolverCobertura(derivar, [], { localidad: 'Belgrano' }, [radio]).faltante).toBe('direccion');
    expect(resolverCobertura(derivar, [], { localidad: 'Palermo' }, [radio]).estado).toBe('sin_marcar');
  });

  it('valida nombre, estado y forma', () => {
    expect(validarZonas([radio]).ok).toBe(true);
    expect(validarZonas([{ ...radio, nombre: '  ' }]).ok).toBe(false);
    expect(validarZonas([{ ...radio, forma: { tipo: 'radio', centro: [-64, -31], radioMetros: 500 } }]).ok).toBe(true);
    expect(validarZonas([{ ...radio, forma: { tipo: 'radio', centro: [-47, -15], radioMetros: 500 } }]).ok).toBe(false);
    const limpia = validarZonas([{ ...radio, nombre: '  Mi   base ', forma: { tipo: 'poligono', puntos: [[-58.42, -34.58], [-58.41, -34.58], [-58.41, -34.59]] } }]);
    expect(limpia.ok && limpia.zonas[0]).toMatchObject({ nombre: 'Mi base', base: null });
  });
});

describe('partidos y el resto del país', () => {
  const localidad = (localidadId: string, estado: EstadoCobertura): LugarRegla => ({
    nivel: 'localidad',
    provinciaId: BUENOS_AIRES,
    localidadId,
    cp: null,
    estado,
  });
  // Tres de Febrero: la localidad censal (8 dígitos) y sus localidades, todas con el prefijo 06840.
  const TRES_DE_FEBRERO = ['06840010', '0684001001', '0684001002', '0684001003', '0684001004', '0684001005', '0684001006',
    '0684001007', '0684001008', '0684001009', '0684001010', '0684001011', '0684001012', '0684001013', '0684001014', '0684001015'];

  it('reconoce un partido por su nombre si todas sus localidades responden igual', () => {
    const lugares = TRES_DE_FEBRERO.map((id) => localidad(id, 'atiende'));
    const r = resolverCobertura(derivar, lugares, { localidad: 'Partido de Tres de Febrero', provincia: 'Buenos Aires' });
    expect(r.estado).toBe('atiende');
    expect(r.destino.localidad).toBe('Tres de Febrero');
  });

  it('un partido con respuestas distintas pide la localidad', () => {
    const lugares = [localidad('0684001001', 'atiende'), localidad('0684001004', 'no_llega')];
    const r = resolverCobertura(derivar, lugares, { localidad: 'partido de tres de febrero' });
    expect(r.estado).toBe('falta_dato');
    expect(r.faltante).toBe('localidad');
    expect(r.candidatos).toContain('Caseros');
  });

  it('un radio en Córdoba pide la dirección en Córdoba y con ella la resuelve', () => {
    const CORDOBA_CAPITAL = '14014010';
    const lugares: LugarRegla[] = [{ nivel: 'localidad', provinciaId: CORDOBA, localidadId: CORDOBA_CAPITAL, cp: null, estado: 'atiende' }];
    const centro: Punto = [-64.1888, -31.4201];
    const zona: ZonaCoberturaRegla = { nombre: 'Centro', estado: 'no_llega', forma: { tipo: 'radio', centro, radioMetros: 1000 }, base: null };
    const sinDireccion = resolverCobertura(derivar, lugares, { localidad: 'Córdoba', provincia: 'Córdoba' }, [zona]);
    expect(sinDireccion.faltante).toBe('direccion');
    expect(resolverCobertura(derivar, lugares, { localidad: 'Córdoba', provincia: 'Córdoba' }, [zona], centro).estado).toBe('no_llega');
    const lejos = resolverCobertura(derivar, lugares, { localidad: 'Córdoba', provincia: 'Córdoba' }, [zona], [-64.2, -31.37]);
    expect(lejos.estado).toBe('atiende');
    // Un radio en Córdoba no toca la Ciudad.
    expect(resolverCobertura(derivar, [barrio(PALERMO, 'atiende')], { localidad: 'Palermo' }, [zona]).estado).toBe('atiende');
  });
});

describe('nombres que dice la gente, homónimos y direcciones', () => {
  const marcar = (nombre: string, provinciaId: string, estado: EstadoCobertura): LugarRegla => {
    const [l] = interpretarLocalidad(nombre, [provinciaId]).exactas;
    if (!l) throw new Error(`${nombre} no está en el catálogo`);
    return { nivel: 'localidad', provinciaId, localidadId: l.id, cp: null, estado };
  };
  const noLlego: ConfigCobertura = { sinMarcar: 'no_llega', proximamenteDesde: null };

  it('reconoce los barrios informales de la Ciudad por su barrio oficial', () => {
    const lugares = [marcar('Palermo', CABA, 'atiende'), marcar('Boca', CABA, 'no_llega')];
    for (const dicho of ['Palermo Soho', 'Palermo Hollywood', 'Las Cañitas', 'barrio de Palermo']) {
      const r = resolverCobertura(derivar, lugares, { localidad: dicho });
      expect([dicho, r.estado, r.destino.localidad]).toEqual([dicho, 'atiende', 'Palermo']);
    }
    expect(resolverCobertura(derivar, lugares, { localidad: 'La Boca' }).estado).toBe('no_llega');
    expect(resolverCobertura(derivar, [marcar('Villa General Mitre', CABA, 'atiende')], { localidad: 'Villa Gral. Mitre' }).estado).toBe('atiende');
  });

  it('un nombre que abarca varios barrios responde si coinciden y, si no, pide la dirección', () => {
    const iguales = [marcar('Recoleta', CABA, 'atiende'), marcar('Retiro', CABA, 'atiende')];
    expect(resolverCobertura(derivar, iguales, { localidad: 'Barrio Norte' })).toMatchObject({ estado: 'atiende', destino: { localidad: 'Barrio Norte' } });
    const distintos = resolverCobertura(derivar, [marcar('Recoleta', CABA, 'atiende')], { localidad: 'Barrio Norte' });
    expect(distintos).toMatchObject({ estado: 'falta_dato', faltante: 'direccion' });
    // Con la dirección ubicada manda el barrio donde cae.
    const santaFe2500: Punto = [-58.4015, -34.5958];
    expect(resolverCobertura(derivar, [marcar('Recoleta', CABA, 'atiende')], { localidad: 'Barrio Norte' }, [], santaFe2500).estado).toBe('atiende');
  });

  it('«Capital Federal» es la Ciudad entera', () => {
    const r = resolverCobertura(derivar, [provincia(CABA, 'atiende')], { localidad: 'Capital Federal' });
    expect(r).toMatchObject({ estado: 'atiende', destino: { provinciaId: CABA } });
  });

  it('no toma un homónimo de otra provincia en vez del barrio de la Ciudad', () => {
    // Barrio Norte también existe en Río Negro: para una cuenta de la Ciudad es el de acá, aunque lo no marcado sea «no llego».
    const lugares = [marcar('Recoleta', CABA, 'atiende'), marcar('Retiro', CABA, 'atiende')];
    expect(resolverCobertura(noLlego, lugares, { localidad: 'Barrio Norte' }).estado).toBe('atiende');
    expect(resolverCobertura(noLlego, lugares, { localidad: 'Barrio Norte', provincia: 'Río Negro' })).toMatchObject({
      estado: 'no_llega',
      destino: { provincia: 'Río Negro' },
    });
    // Si la cuenta también trabaja en Córdoba, «Devoto» puede ser de los dos lados: pregunta.
    const enDos = [marcar('Palermo', CABA, 'atiende'), provincia(CORDOBA, 'atiende')];
    const devoto = resolverCobertura(derivar, enDos, { localidad: 'Devoto' });
    expect(devoto).toMatchObject({ estado: 'falta_dato', faltante: 'provincia' });
    expect(devoto.candidatos.join(' ')).toContain('Villa Devoto');
  });

  it('prefiere las provincias de la cuenta y confirma un lugar que sólo existe lejos', () => {
    const lugares = [marcar('Caseros', BUENOS_AIRES, 'atiende')];
    expect(resolverCobertura(derivar, lugares, { localidad: 'Caseros' })).toMatchObject({ estado: 'atiende', destino: { provincia: 'Buenos Aires' } });
    // Villa Carlos Paz está sólo en Córdoba, donde la cuenta no marcó nada: no la niega sin confirmar.
    const lejos = resolverCobertura(noLlego, lugares, { localidad: 'Villa Carlos Paz' });
    expect(lejos.estado).toBe('ubicacion_incierta');
    expect(lejos.candidatos[0]).toContain('Córdoba');
    expect(resolverCobertura(noLlego, lugares, { localidad: 'Carlos Paz', provincia: 'Córdoba' }).estado).toBe('no_llega');
    // Villa María está en Córdoba y en Buenos Aires: vale la de la provincia de la cuenta.
    expect(resolverCobertura(noLlego, lugares, { localidad: 'Villa María' }).destino.provincia).toBe('Buenos Aires');
  });

  it('una censal es su partido entero y sus localidades heredan lo marcado en ella', () => {
    const censal = [marcar('Tres de Febrero', BUENOS_AIRES, 'atiende')];
    expect(resolverCobertura(derivar, censal, { localidad: 'Caseros', provincia: 'Buenos Aires' }).estado).toBe('atiende');
    expect(resolverCobertura(derivar, censal, { localidad: 'Tres de Febrero' }).estado).toBe('atiende');
    // Una localidad marcada distinto gana adentro y hace que el partido pida la localidad.
    const conExcepcion = [...censal, marcar('Caseros', BUENOS_AIRES, 'no_llega')];
    expect(resolverCobertura(derivar, conExcepcion, { localidad: 'Caseros', provincia: 'Buenos Aires' }).estado).toBe('no_llega');
    expect(resolverCobertura(derivar, conExcepcion, { localidad: 'Tres de Febrero' })).toMatchObject({ estado: 'falta_dato', faltante: 'localidad' });
    expect(resolverCobertura(derivar, conExcepcion, { localidad: '3 de Febrero' }).candidatos).toContain('Caseros');
  });

  it('reconoce los partidos que se dividieron', () => {
    // Las censales de San Miguel, José C. Paz y Malvinas Argentinas (hay otra Malvinas Argentinas en Almirante Brown).
    const lugares = ['06760010', '06412010', '06515010'].map((localidadId) => ({ ...provincia(BUENOS_AIRES, 'atiende'), nivel: 'localidad' as const, localidadId }));
    expect(resolverCobertura(derivar, lugares, { localidad: 'General Sarmiento' }).estado).toBe('atiende');
    const enParte = resolverCobertura(derivar, lugares.slice(0, 1), { localidad: 'Gral. Sarmiento' });
    expect(enParte).toMatchObject({ estado: 'falta_dato', faltante: 'localidad' });
  });

  it('separa la localidad, la provincia y el CP que vienen dentro de la dirección', () => {
    expect(separarLugarDeDireccion({ direccion: 'Av. San Martín 2500, Caseros' })).toEqual({ direccion: 'Av. San Martín 2500', localidad: 'Caseros' });
    expect(separarLugarDeDireccion({ direccion: 'Honduras 5000, Palermo Soho, CABA' })).toEqual({
      direccion: 'Honduras 5000',
      localidad: 'Palermo Soho',
      provincia: 'CABA',
    });
    expect(separarLugarDeDireccion({ direccion: 'Belgrano 300, Córdoba' })).toEqual({ direccion: 'Belgrano 300', provincia: 'Córdoba', localidad: 'Córdoba' });
    expect(separarLugarDeDireccion({ direccion: 'Corrientes 1500, Buenos Aires, Argentina' })).toEqual({ direccion: 'Corrientes 1500' });
    expect(separarLugarDeDireccion({ direccion: 'Cabildo 2000, C1428' })).toEqual({ direccion: 'Cabildo 2000', codigoPostal: 'C1428' });
    // Lo que no reconoce queda en la dirección, y lo que ya dijo el cliente no se pisa.
    expect(separarLugarDeDireccion({ direccion: 'Cabildo 2000, 3° B' })).toEqual({ direccion: 'Cabildo 2000, 3° B' });
    expect(separarLugarDeDireccion({ direccion: 'San Martín 100, Caseros', localidad: 'Palermo' })).toEqual({
      direccion: 'San Martín 100, Caseros',
      localidad: 'Palermo',
    });
  });

  it('fuera de la Ciudad, una dirección ubicada responde por la localidad donde cae', () => {
    const lugares = [marcar('Caseros', BUENOS_AIRES, 'atiende'), marcar('Ciudadela', BUENOS_AIRES, 'no_llega'), marcar('Rosario', '82', 'no_llega')];
    const enTresDeFebrero = { provinciaId: BUENOS_AIRES, departamentoId: '06840', localidadCensalId: '06840010' };
    const punto: Punto = [-58.5617, -34.6007];
    // Sin la localidad, en Tres de Febrero las respuestas difieren: la pide con sus opciones.
    const sola = resolverCobertura(derivar, lugares, { direccion: 'Av. San Martín 2500' }, [], punto, enTresDeFebrero);
    expect(sola).toMatchObject({ estado: 'falta_dato', faltante: 'localidad' });
    expect(sola.candidatos).toContain('Caseros');
    // Con una localidad de ahí vale la suya; con una de otro partido manda dónde cae.
    expect(resolverCobertura(derivar, lugares, { localidad: 'Caseros', direccion: 'x' }, [], punto, enTresDeFebrero).estado).toBe('atiende');
    expect(resolverCobertura(derivar, lugares, { localidad: 'Rosario', direccion: 'x' }, [], punto, enTresDeFebrero).estado).toBe('falta_dato');
    // Una censal sin localidades adentro es la respuesta exacta.
    const enRosario = { provinciaId: '82', departamentoId: '82084', localidadCensalId: '82084270' };
    expect(resolverCobertura(derivar, lugares, { direccion: 'Pellegrini 1500' }, [], [-60.65, -32.95], enRosario)).toMatchObject({
      estado: 'no_llega',
      destino: { localidad: 'Rosario' },
    });
  });

  it('busca la dirección en la provincia del lugar o en la única de la cuenta', () => {
    const ciudad = [marcar('Palermo', CABA, 'atiende')];
    const radio: ZonaCoberturaRegla = { nombre: 'Radio', estado: 'no_llega', forma: { tipo: 'radio', centro: [-58.4559, -34.563], radioMetros: 1000 }, base: null };
    const sinLugar = resolverCobertura(derivar, ciudad, { direccion: 'Cabildo 2000' }, [radio]);
    // El radio de la Ciudad no suma la provincia de Buenos Aires (su caja envuelve a la Ciudad).
    expect(busquedaDeDireccion({ direccion: 'Cabildo 2000' }, sinLugar, ciudad, [radio])).toEqual({ provinciaId: CABA, localidad: null, preferidas: [CABA] });
    const conurbano = [marcar('Caseros', BUENOS_AIRES, 'atiende'), ...ciudad];
    const caseros = resolverCobertura(derivar, conurbano, { localidad: 'Caseros', direccion: 'San Martín 2500' });
    expect(busquedaDeDireccion({ localidad: 'Caseros', direccion: 'San Martín 2500' }, caseros, conurbano, [])).toMatchObject({
      provinciaId: BUENOS_AIRES,
      localidad: 'Caseros',
    });
    // En dos provincias y sin lugar: todo el país, prefiriendo las de la cuenta.
    const nada = resolverCobertura(derivar, conurbano, { direccion: 'Cabildo 2000' });
    expect(busquedaDeDireccion({ direccion: 'Cabildo 2000' }, nada, conurbano, []).provinciaId).toBeNull();
  });
});
