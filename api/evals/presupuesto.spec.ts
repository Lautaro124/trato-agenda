import { vi } from 'vitest';

/** El archivo del gasto, en memoria: el test no toca el de verdad. */
const disco = vi.hoisted(() => ({ contenido: null as string | null }));
vi.mock('node:fs', () => ({
  mkdirSync: () => undefined,
  readFileSync: () => {
    if (disco.contenido === null) throw Object.assign(new Error('no existe'), { code: 'ENOENT' });
    return disco.contenido;
  },
  writeFileSync: (_ruta: string, contenido: string) => {
    disco.contenido = contenido;
  },
}));

import { fetchConTope, gastoAcumulado } from './presupuesto.js';

const URL_OK = 'https://us.openrouter.ai/api/v1/embeddings';
const POLITICA = { zdr: true, data_collection: 'deny' };
const pedido = (extra: Record<string, unknown> = {}) => ({
  method: 'POST',
  body: JSON.stringify({ input: 'x'.repeat(1000), provider: POLITICA, ...extra }),
});
const respuesta = (cuerpo: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(cuerpo), { status }));

describe('fetchConTope', () => {
  beforeEach(() => {
    disco.contenido = null;
  });

  it('anota el costo real cuando viene en la respuesta y lo suma entre corridas', async () => {
    await fetchConTope(1, respuesta({ usage: { cost: 0.01 } }))(URL_OK, pedido());
    await fetchConTope(1, respuesta({ usage: { cost: 0.02 } }))(URL_OK, pedido());
    expect(gastoAcumulado()).toBeCloseTo(0.03);
  });

  it('sin costo, con error o si la red falla, deja la reserva', async () => {
    await fetchConTope(1, respuesta({}))(URL_OK, pedido());
    const primero = gastoAcumulado();
    expect(primero).toBeGreaterThan(0);

    await fetchConTope(1, respuesta({ usage: { cost: 0 } }, 500))(URL_OK, pedido());
    const segundo = gastoAcumulado();
    expect(segundo).toBeGreaterThan(primero);

    const caida = vi.fn().mockRejectedValue(new Error('red'));
    await expect(fetchConTope(1, caida)(URL_OK, pedido())).rejects.toThrow('red');
    expect(gastoAcumulado()).toBeGreaterThan(segundo);
  });

  it('no llama si la reserva pasa el tope, y reserva por cada pregunta', async () => {
    disco.contenido = JSON.stringify({ usd: 0.9995 });
    const original = respuesta({ usage: { cost: 0.0001 } });
    const questions = { a: {}, b: {}, c: {} };
    await expect(fetchConTope(1, original)(URL_OK, pedido({ questions }))).rejects.toThrow('Tope');
    expect(original).not.toHaveBeenCalled();
  });

  it('aunque se llame en paralelo, va de a una y no pierde gasto', async () => {
    const conTope = fetchConTope(1, respuesta({ usage: { cost: 0.01 } }));
    await Promise.all([conTope(URL_OK, pedido()), conTope(URL_OK, pedido()), conTope(URL_OK, pedido())]);
    expect(gastoAcumulado()).toBeCloseTo(0.03);
  });

  it('bloquea otro host y los pedidos sin la política de no retención', async () => {
    const original = respuesta({});
    const conTope = fetchConTope(1, original);
    await expect(conTope('https://openrouter.ai/api/v1/embeddings', pedido())).rejects.toThrow('bloqueada');
    await expect(conTope('http://us.openrouter.ai/api/v1/embeddings', pedido())).rejects.toThrow('bloqueada');
    await expect(conTope(URL_OK, pedido({ provider: { zdr: true } }))).rejects.toThrow('no retención');
    expect(original).not.toHaveBeenCalled();
  });

  it('un archivo de gasto roto corta en vez de empezar de cero', async () => {
    disco.contenido = '{"usd":"mucho"}';
    const original = respuesta({});
    await expect(fetchConTope(1, original)(URL_OK, pedido())).rejects.toThrow('gasto válido');
    expect(original).not.toHaveBeenCalled();
  });
});
