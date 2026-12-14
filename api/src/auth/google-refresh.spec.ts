import { afterEach, describe, expect, it, vi } from 'vitest';
import { SCOPE_CALENDARIO, verificarRefreshTokenDeGoogle } from './google-refresh.js';

const CLIENTE = { clientId: 'cliente', clientSecret: 'secreto' };

function responder(status: number, cuerpo: unknown) {
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(cuerpo), { status }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('verificarRefreshTokenDeGoogle', () => {
  it('válido si Google lo acepta y cubre el calendario', async () => {
    const fetch = responder(200, { access_token: 'x', scope: `openid ${SCOPE_CALENDARIO} email` });

    await expect(verificarRefreshTokenDeGoogle('1//r', CLIENTE, SCOPE_CALENDARIO)).resolves.toBe('valido');
    const cuerpo = new URLSearchParams(fetch.mock.calls[0][1].body as string);
    expect(cuerpo.get('grant_type')).toBe('refresh_token');
    expect(cuerpo.get('refresh_token')).toBe('1//r');
  });

  it('pide consentimiento si el token fue revocado', async () => {
    responder(400, { error: 'invalid_grant' });
    await expect(verificarRefreshTokenDeGoogle('1//r', CLIENTE, SCOPE_CALENDARIO)).resolves.toBe('requiere_consentimiento');
  });

  it('pide consentimiento si el token no cubre el calendario', async () => {
    responder(200, { access_token: 'x', scope: 'openid email' });
    await expect(verificarRefreshTokenDeGoogle('1//r', CLIENTE, SCOPE_CALENDARIO)).resolves.toBe('requiere_consentimiento');
  });

  it('desconocido si Google falla por otra cosa o no responde', async () => {
    responder(500, { error: 'backend_error' });
    await expect(verificarRefreshTokenDeGoogle('1//r', CLIENTE, SCOPE_CALENDARIO)).resolves.toBe('desconocido');

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('red')));
    await expect(verificarRefreshTokenDeGoogle('1//r', CLIENTE, SCOPE_CALENDARIO)).resolves.toBe('desconocido');
  });
});
