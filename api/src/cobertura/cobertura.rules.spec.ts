import {
  formatearResolucionCobertura,
  resolverCobertura,
  validarCobertura,
  type ConfigCobertura,
  type EstadoCobertura,
  type LugarRegla,
} from './cobertura.rules.js';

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
