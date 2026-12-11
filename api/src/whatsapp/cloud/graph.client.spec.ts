import type { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../config/env.js';
import { GraphClient } from './graph.client.js';

const valores: Partial<Env> = { META_GRAPH_URL: 'https://graph.test', META_GRAPH_VERSION: 'v27.0' };
const graph = new GraphClient({ get: (clave: keyof Env) => valores[clave] } as unknown as ConfigService<Env, true>);
const fetchFalso = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

const buscar = () => graph.buscarPlantilla('111', 'TOKEN', 'payment_received', 'es_AR');
const responder = (cuerpo: unknown, status = 200) =>
  fetchFalso.mockResolvedValueOnce(new Response(JSON.stringify(cuerpo), { status }));
const fila = (extra: Record<string, unknown> = {}) => ({
  name: 'payment_received',
  language: 'es_AR',
  status: 'APPROVED',
  category: 'UTILITY',
  components: [],
  ...extra,
});

beforeEach(() => {
  fetchFalso.mockReset();
  vi.stubGlobal('fetch', fetchFalso);
});
afterEach(() => vi.unstubAllGlobals());

describe('GraphClient.buscarPlantilla', () => {
  it('exige nombre e idioma exactos y sigue las páginas con el cursor, no con la URL de Meta', async () => {
    responder({
      data: [fila({ language: 'es' }), fila({ name: 'payment_received_2' }), null],
      paging: { cursors: { after: 'a&b' }, next: 'https://otro.test/?access_token=TOKEN' },
    });
    responder({ data: [fila({ status: 'PAUSED' })] });

    expect(await buscar()).toEqual({
      estado: 'PAUSED',
      categoria: 'UTILITY',
      formato: null,
      componentes: [],
      rechazo: null,
    });

    const urls = fetchFalso.mock.calls.map(([url]) => new URL(url));
    expect(urls.map((url) => url.origin + url.pathname)).toEqual([
      'https://graph.test/v27.0/111/message_templates',
      'https://graph.test/v27.0/111/message_templates',
    ]);
    expect(urls[1]!.searchParams.get('after')).toBe('a&b');
    // El token va sólo en el header.
    for (const [url, init] of fetchFalso.mock.calls) {
      expect(url).not.toContain('TOKEN');
      expect(init.headers).toMatchObject({ Authorization: 'Bearer TOKEN' });
    }
  });

  it('da null sólo si recorrió todo', async () => {
    responder({ data: [fila({ language: 'es' })], paging: { cursors: { after: 'x' } } });
    expect(await buscar()).toBeNull();
  });

  it('una respuesta rara, un cursor repetido o una lista demasiado larga no son "no existe"', async () => {
    responder({});
    await expect(buscar()).rejects.toThrow('consulta de plantillas');

    responder({ data: [], paging: { cursors: { after: 'x' }, next: 'n' } });
    responder({ data: [], paging: { cursors: { after: 'x' }, next: 'n' } });
    await expect(buscar()).rejects.toThrow('consulta de plantillas');

    fetchFalso.mockClear();
    for (let i = 0; i < 10; i++) responder({ data: [], paging: { cursors: { after: `c${i}` }, next: 'n' } });
    await expect(buscar()).rejects.toThrow('consulta de plantillas');
    expect(fetchFalso).toHaveBeenCalledTimes(10);
  });

  it('el error lleva el código de Meta, nunca el cuerpo', async () => {
    responder({ error: { code: 200, message: 'dato privado 5491122334455' } }, 403);
    const error = await buscar().catch((e: unknown) => e as Error);
    expect(error).toMatchObject({ estado: 403, codigo: 200 });
    expect((error as Error).message).not.toContain('549');
  });

  it('no arma una URL con algo que no es un id de Meta', async () => {
    await expect(graph.buscarPlantilla('../me', 'TOKEN', 'x', 'es')).rejects.toThrow('no es un id de Meta');
    expect(fetchFalso).not.toHaveBeenCalled();
  });
});

describe('GraphClient.crearPlantilla', () => {
  it('la manda a la WABA y devuelve el estado y la categoría que dejó Meta', async () => {
    responder({ id: '1', status: 'PENDING', category: 'UTILITY' });
    expect(await graph.crearPlantilla('111', 'TOKEN', { name: 'x' })).toEqual({ estado: 'PENDING', categoria: 'UTILITY' });
    const [url, init] = fetchFalso.mock.calls[0]!;
    expect(url).toBe('https://graph.test/v27.0/111/message_templates');
    expect(init).toMatchObject({ method: 'POST', body: '{"name":"x"}' });
  });

  it('sin estado en la respuesta, falla', async () => {
    responder({ id: '1' });
    await expect(graph.crearPlantilla('111', 'TOKEN', {})).rejects.toThrow('creación de la plantilla');
  });
});

describe('GraphClient.listarPlantillas', () => {
  it('junta las de todas las páginas en ese idioma, con el motivo de rechazo', async () => {
    responder({
      data: [fila(), fila({ name: 'otra', language: 'en' })],
      paging: { cursors: { after: 'x' }, next: 'n' },
    });
    responder({ data: [fila({ name: 'tercera', status: 'REJECTED', rejected_reason: 'PROMOTIONAL' }), { name: 5 }] });
    const plantillas = await graph.listarPlantillas('111', 'TOKEN', 'es_AR');
    expect([...plantillas.keys()]).toEqual(['payment_received', 'tercera']);
    expect(plantillas.get('tercera')).toMatchObject({ estado: 'REJECTED', rechazo: 'PROMOTIONAL' });
  });

  it('si falla una página no devuelve una lista incompleta', async () => {
    responder({ data: [fila()], paging: { cursors: { after: 'x' }, next: 'n' } });
    responder({ error: { code: 1 } }, 500);
    await expect(graph.listarPlantillas('111', 'TOKEN', 'es_AR')).rejects.toThrow('consulta de plantillas');
  });
});
