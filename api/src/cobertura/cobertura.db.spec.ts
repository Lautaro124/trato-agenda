/**
 * Cobertura contra Postgres real: que cada cuenta sólo vea y resuelva con sus
 * lugares, que guardar reemplace todo y que sea sólo de cuentas de servicios.
 * Ver test/base-de-prueba.ts.
 */
import { ConflictException } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { User } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { crearPrismaDePrueba, crearUsuarioDePrueba, hayBaseDePrueba } from '../../test/base-de-prueba.js';
import { CoberturaInvalidaError, CoberturaService } from './cobertura.service.js';
import type { GeorefDirecciones } from './geo/georef-direcciones.js';

const CABILDO_2000 = [-58.45587, -34.56299] as const;
/** Sin red: Georef siempre ubica Av. Cabildo 2000. */
const georef = {
  llamadas: 0,
  async ubicar() {
    georef.llamadas++;
    return {
      estado: 'encontrada' as const,
      direccion: { nomenclatura: 'AV CABILDO 2000', punto: CABILDO_2000, provinciaId: '02', departamentoId: '02091', localidadCensalId: '02000010' },
    };
  },
};

const AGENTE = { descripcion: '.', tipoUso: 'otro', systemPrompt: '.', allowedActions: [], horaDesde: '00:00', horaHasta: '23:59' };
const PALERMO = '0209801001';
const FLORES = '0204901001';
const derivar = { sinMarcar: 'derivar' as const, proximamenteDesde: null };

describe.skipIf(!hayBaseDePrueba)('cobertura (Postgres real)', () => {
  let prisma: PrismaService;
  let cobertura: CoberturaService;
  let dueno: User;
  let otroDueno: User;
  let deProductos: User;

  beforeAll(async () => {
    prisma = crearPrismaDePrueba();
    await prisma.$connect();
    cobertura = new CoberturaService(prisma, georef as unknown as GeorefDirecciones);
    dueno = await crearUsuarioDePrueba(prisma);
    otroDueno = await crearUsuarioDePrueba(prisma);
    deProductos = await crearUsuarioDePrueba(prisma);
    for (const [usuario, rubro] of [
      [dueno, 'servicios'],
      [otroDueno, 'servicios'],
      [deProductos, 'productos'],
    ] as const) {
      await prisma.agent.create({ data: { ...AGENTE, userId: usuario.id, tipoAsistente: 'ventas', rubro } });
    }
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [dueno.id, otroDueno.id, deProductos.id] } } });
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.lugarCobertura.deleteMany({ where: { userId: { in: [dueno.id, otroDueno.id] } } });
    await prisma.zonaCobertura.deleteMany({ where: { userId: { in: [dueno.id, otroDueno.id] } } });
    await prisma.configuracionCobertura.deleteMany({ where: { userId: { in: [dueno.id, otroDueno.id] } } });
  });

  it('guarda, reemplaza y resuelve sólo con los lugares de la cuenta', async () => {
    const barrio = (localidadId: string, estado: 'atiende' | 'proximamente' | 'no_llega') =>
      ({ nivel: 'localidad', provinciaId: '02', localidadId, cp: null, estado }) as const;
    await cobertura.guardar(dueno.id, derivar, [barrio(PALERMO, 'atiende'), barrio(FLORES, 'proximamente')], []);
    await cobertura.guardar(otroDueno.id, derivar, [barrio(PALERMO, 'no_llega')], []);

    const vista = await cobertura.obtener(dueno.id);
    expect(vista.lugares.map((l) => [l.localidadId, l.estado]).sort()).toEqual([
      [FLORES, 'proximamente'],
      [PALERMO, 'atiende'],
    ]);
    expect((await cobertura.resolver(dueno.id, { localidad: 'Palermo' })).estado).toBe('atiende');
    expect((await cobertura.resolver(otroDueno.id, { localidad: 'Palermo' })).estado).toBe('no_llega');
    expect(await cobertura.activoPara(dueno.id)).toBe(true);

    // Guardar de nuevo reemplaza todo: Flores deja de estar marcado.
    await cobertura.guardar(dueno.id, { sinMarcar: 'no_llega', proximamenteDesde: 'marzo' }, [barrio(PALERMO, 'atiende')], []);
    const despues = await cobertura.obtener(dueno.id);
    expect(despues.lugares).toHaveLength(1);
    expect(despues.proximamenteDesde).toBe('marzo');
    expect((await cobertura.resolver(dueno.id, { localidad: 'Flores', provincia: 'CABA' })).estado).toBe('no_llega');
  });

  it('rechaza lo inválido sin tocar lo guardado', async () => {
    await cobertura.guardar(dueno.id, derivar, [{ nivel: 'localidad', provinciaId: '02', localidadId: PALERMO, cp: null, estado: 'atiende' }], []);
    await expect(
      cobertura.guardar(dueno.id, derivar, [{ nivel: 'localidad', provinciaId: '02', localidadId: '99999999', cp: null, estado: 'atiende' }], []),
    ).rejects.toBeInstanceOf(CoberturaInvalidaError);
    expect((await cobertura.obtener(dueno.id)).lugares).toHaveLength(1);
  });

  it('guarda zonas y radios, y ubica la dirección del cliente aunque no haya zonas', async () => {
    const barrio = { nivel: 'localidad', provinciaId: '02', localidadId: '0209101001', cp: null, estado: 'atiende' } as const;
    await cobertura.guardar(dueno.id, derivar, [barrio], []);
    georef.llamadas = 0;
    expect((await cobertura.resolver(dueno.id, { direccion: 'Av. Cabildo 2000' })).estado).toBe('atiende');
    expect(georef.llamadas).toBe(1);

    await cobertura.guardar(dueno.id, derivar, [barrio], [
      { nombre: 'Radio', estado: 'no_llega', forma: { tipo: 'radio', centro: [-58.45587, -34.56299], radioMetros: 500 }, base: 'Cabildo 2000' },
      { nombre: 'Zona', estado: 'proximamente', forma: { tipo: 'poligono', puntos: [[-58.42, -34.582], [-58.412, -34.582], [-58.412, -34.588]] }, base: 'no va' },
    ]);
    const vista = await cobertura.obtener(dueno.id);
    expect(vista.zonas.map((z) => [z.nombre, z.forma.tipo, z.base])).toEqual([
      ['Radio', 'radio', 'Cabildo 2000'],
      ['Zona', 'poligono', null],
    ]);
    expect((await cobertura.resolver(dueno.id, { localidad: 'Belgrano' })).faltante).toBe('direccion');
    expect((await cobertura.resolver(dueno.id, { localidad: 'Belgrano', direccion: 'Av. Cabildo 2000' })).estado).toBe('no_llega');
    expect(georef.llamadas).toBe(2);
    expect((await cobertura.resolver(otroDueno.id, { localidad: 'Belgrano', direccion: 'Av. Cabildo 2000' })).estado).toBe('sin_marcar');
  });

  it('es sólo de las cuentas que venden servicios', async () => {
    await expect(cobertura.obtener(deProductos.id)).rejects.toBeInstanceOf(ConflictException);
    await expect(cobertura.guardar(deProductos.id, derivar, [], [])).rejects.toBeInstanceOf(ConflictException);
  });
});
