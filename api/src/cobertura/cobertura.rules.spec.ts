import {
  formatearResolucionCobertura,
  resolverCobertura,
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
