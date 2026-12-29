import { describe, expect, it } from 'vitest';
import {
  CONFIG_POR_DEFECTO,
  conTopes,
  escalonesPara,
  leerConfigRetencion,
  motivoSinOferta,
  MOTIVOS_POR_DEFECTO,
  normalizarConfigRetencion,
  precioRebajado,
  type ConfigRetencion,
} from './retencion.rules.js';
import { resumirIntentos } from './retencion.service.js';

const valida = (cambios: Partial<ConfigRetencion> = {}) => ({ ...CONFIG_POR_DEFECTO, activa: true, ...cambios });

describe('normalizarConfigRetencion', () => {
  it('acepta la configuración por defecto prendida', () => {
    expect(normalizarConfigRetencion(valida())).toEqual({ ok: true, config: valida() });
  });

  it('no deja un escalón por encima del tope de la cuenta', () => {
    const motivos = { ...MOTIVOS_POR_DEFECTO, competencia: { activo: true, escalones: [{ porcentaje: 60, cobros: 3 }] } };
    const leida = normalizarConfigRetencion(valida({ motivos }));
    expect(leida).toEqual({ ok: false, error: expect.stringContaining('entre 1% y 50%') });
    const largo = { ...MOTIVOS_POR_DEFECTO, precio: { activo: true, escalones: [{ porcentaje: 10, cobros: 7 }] } };
    expect(normalizarConfigRetencion(valida({ motivos: largo }))).toMatchObject({ ok: false });
  });

  it('cada escalón da al menos lo mismo que el anterior', () => {
    const motivos = {
      ...MOTIVOS_POR_DEFECTO,
      precio: { activo: true, escalones: [{ porcentaje: 20, cobros: 3 }, { porcentaje: 10, cobros: 6 }] },
    };
    expect(normalizarConfigRetencion(valida({ motivos }))).toEqual({ ok: false, error: expect.stringContaining('escalón 2') });
  });

  it('rechaza más de tres escalones, un motivo prendido vacío, un 100% y datos que no son números', () => {
    const cuatro = Array.from({ length: 4 }, () => ({ porcentaje: 10, cobros: 1 }));
    expect(normalizarConfigRetencion(valida({ motivos: { ...MOTIVOS_POR_DEFECTO, uso: { activo: true, escalones: cuatro } } })).ok).toBe(false);
    expect(normalizarConfigRetencion(valida({ motivos: { ...MOTIVOS_POR_DEFECTO, uso: { activo: true, escalones: [] } } })).ok).toBe(false);
    expect(normalizarConfigRetencion(valida({ topePorcentaje: 100 })).ok).toBe(false);
    expect(normalizarConfigRetencion({ ...valida(), topeCobros: '6' }).ok).toBe(false);
    expect(normalizarConfigRetencion(null).ok).toBe(false);
  });

  it('un motivo apagado puede quedar sin escalones', () => {
    const motivos = { ...MOTIVOS_POR_DEFECTO, mudanza: { activo: false, escalones: [] } };
    expect(normalizarConfigRetencion(valida({ motivos })).ok).toBe(true);
  });
});

describe('leerConfigRetencion', () => {
  it('sin fila está apagada; un motivo mal guardado vuelve al de por defecto', () => {
    expect(leerConfigRetencion(null).activa).toBe(false);
    const leida = leerConfigRetencion({ ...valida(), motivos: { precio: 'cualquier cosa' } });
    expect(leida.motivos.precio).toEqual(MOTIVOS_POR_DEFECTO.precio);
  });
});

describe('ofertas', () => {
  it('los topes se aplican aunque lo guardado diga otra cosa', () => {
    expect(conTopes({ porcentaje: 80, cobros: 12 }, { topePorcentaje: 40, topeCobros: 3 })).toEqual({ porcentaje: 40, cobros: 3 });
  });

  it('el precio rebajado es en pesos enteros y nunca menos de $1', () => {
    expect(precioRebajado(2_400_000, 15)).toBe(2_040_000);
    expect(precioRebajado(999_99, 33)).toBe(67_000);
    expect(precioRebajado(150, 90)).toBe(100);
  });

  it('con el motivo apagado usa los escalones de «otro»', () => {
    const config = valida({ motivos: { ...MOTIVOS_POR_DEFECTO, mudanza: { activo: false, escalones: [] } } });
    expect(escalonesPara(config, 'mudanza')).toEqual(MOTIVOS_POR_DEFECTO.otro.escalones);
  });

  it('no ofrece apagada, sin estar activa, con pocos cobros, con una rebaja vigente o reciente', () => {
    const ahora = new Date('2026-12-28T12:00:00Z');
    const base = { estado: 'activa', cobrosHechos: 3, ultimaAceptadaAt: null, rebajaVigente: false };
    expect(motivoSinOferta(valida(), base, ahora)).toBeNull();
    expect(motivoSinOferta(CONFIG_POR_DEFECTO, base, ahora)).toBe('apagada');
    expect(motivoSinOferta(valida(), { ...base, estado: 'pausada' }, ahora)).toBe('no_activa');
    expect(motivoSinOferta(valida(), { ...base, cobrosHechos: 1 }, ahora)).toBe('pocos_cobros');
    expect(motivoSinOferta(valida(), { ...base, rebajaVigente: true }, ahora)).toBe('rebaja_vigente');
    expect(motivoSinOferta(valida(), { ...base, ultimaAceptadaAt: new Date('2026-06-01T00:00:00Z') }, ahora)).toBe('rebaja_reciente');
    expect(motivoSinOferta(valida(), { ...base, ultimaAceptadaAt: new Date('2025-11-01T00:00:00Z') }, ahora)).toBeNull();
  });
});

describe('resumirIntentos', () => {
  const ahora = new Date('2026-12-28T12:00:00Z');
  const intento = (cambios: Record<string, unknown>) => ({
    motivo: 'precio',
    escalon: 1,
    estado: 'aceptado',
    porcentaje: 10,
    precioRebajadoCentavos: 2_160_000,
    createdAt: new Date('2026-12-20T12:00:00Z'),
    restauradoAt: null,
    bajaDespuesAt: null,
    ...cambios,
  });

  it('cuenta los que se quedaron con y sin rebaja, las bajas y lo que pasó después', () => {
    const resumen = resumirIntentos(
      [
        intento({}),
        intento({ escalon: 3, porcentaje: 30, motivo: 'competencia', restauradoAt: new Date() }),
        intento({ estado: 'abierto', porcentaje: 10, createdAt: new Date('2026-12-01T00:00:00Z') }),
        intento({ estado: 'abierto', createdAt: new Date('2026-12-27T00:00:00Z') }),
        intento({ estado: 'baja', motivo: 'sin_motivo', escalon: 0, porcentaje: null }),
      ] as never,
      ahora,
    );
    expect(resumen).toMatchObject({
      pedidos: 5,
      retenidos: 3,
      conRebaja: 2,
      sinRebaja: 1,
      bajas: 1,
      descuentoPromedio: 20,
      porEscalon: { escalon1: 1, escalon2: 0, escalon3: 1, sinRebaja: 1, baja: 1 },
      despues: { terminadas: 1, siguen: 1, volvieronABaja: 0 },
    });
    expect(resumen.porMotivo.map(({ motivo }) => motivo)).toEqual(['competencia', 'precio', 'sin_motivo']);
  });
});
