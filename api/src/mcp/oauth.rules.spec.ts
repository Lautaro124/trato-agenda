import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  armarRedireccion,
  challengeValido,
  dominioDe,
  generarToken,
  hashToken,
  nombreDeCliente,
  parsearScopes,
  recursoValido,
  redirectUriValida,
  stateValido,
  verificarPkce,
} from './oauth.rules.js';

const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const challenge = createHash('sha256').update(verifier).digest('base64url');

describe('redirectUriValida', () => {
  it('acepta https y http sólo contra la propia máquina', () => {
    expect(redirectUriValida('https://claude.ai/api/mcp/auth_callback')).toBe(true);
    expect(redirectUriValida('https://chatgpt.com/connector/oauth/abc')).toBe(true);
    expect(redirectUriValida('http://localhost:33418/callback')).toBe(true);
    expect(redirectUriValida('http://127.0.0.1:8080/cb')).toBe(true);
    expect(redirectUriValida('http://[::1]:8080/cb')).toBe(true);
  });

  it('rechaza http remoto, fragmentos, credenciales y otros esquemas', () => {
    expect(redirectUriValida('http://evil.example/cb')).toBe(false);
    expect(redirectUriValida('https://claude.ai/cb#x')).toBe(false);
    expect(redirectUriValida('https://user:pass@claude.ai/cb')).toBe(false);
    expect(redirectUriValida('javascript:alert(1)')).toBe(false);
    expect(redirectUriValida('custom://cb')).toBe(false);
    expect(redirectUriValida('no es una url')).toBe(false);
    expect(redirectUriValida(42)).toBe(false);
    expect(redirectUriValida(`https://a.com/${'x'.repeat(2001)}`)).toBe(false);
  });
});

describe('PKCE', () => {
  it('valida el challenge S256 y el verifier que le corresponde', () => {
    expect(challengeValido(challenge)).toBe(true);
    expect(verificarPkce(verifier, challenge)).toBe(true);
  });

  it('rechaza un verifier distinto, corto o con caracteres inválidos', () => {
    expect(verificarPkce(`${verifier.slice(0, -1)}Y`, challenge)).toBe(false);
    expect(verificarPkce('corto', challenge)).toBe(false);
    expect(verificarPkce(`${verifier}!`, challenge)).toBe(false);
    expect(verificarPkce(undefined, challenge)).toBe(false);
  });

  it('rechaza challenges que no son S256', () => {
    expect(challengeValido('plain-verifier')).toBe(false);
    expect(challengeValido(`${challenge}=`)).toBe(false);
  });
});

describe('parsearScopes', () => {
  it('sin scope da todos', () => {
    expect(parsearScopes(undefined)).toEqual(['catalogo']);
    expect(parsearScopes('')).toEqual(['catalogo']);
  });

  it('acepta los conocidos y rechaza el resto', () => {
    expect(parsearScopes('catalogo catalogo')).toEqual(['catalogo']);
    expect(parsearScopes('catalogo chats')).toBeNull();
    expect(parsearScopes(['catalogo'])).toBeNull();
  });
});

describe('recursoValido', () => {
  it('acepta el MCP, con o sin barra final, o ninguno', () => {
    expect(recursoValido('https://api.trato.test/mcp', 'https://api.trato.test/mcp')).toBe(true);
    expect(recursoValido('https://api.trato.test/mcp/', 'https://api.trato.test/mcp')).toBe(true);
    expect(recursoValido(undefined, 'https://api.trato.test/mcp')).toBe(true);
  });

  it('rechaza otro recurso', () => {
    expect(recursoValido('https://otra.api/mcp', 'https://api.trato.test/mcp')).toBe(false);
  });
});

describe('utilidades', () => {
  it('los tokens son distintos, con prefijo, y el hash es estable', () => {
    const a = generarToken('trato_at');
    const b = generarToken('trato_at');
    expect(a).not.toBe(b);
    expect(a.startsWith('trato_at_')).toBe(true);
    expect(hashToken(a)).toBe(hashToken(a));
    expect(hashToken(a)).not.toBe(a);
  });

  it('limpia el nombre que manda la app', () => {
    expect(nombreDeCliente('  Claude\u0000 ')).toBe('Claude');
    expect(nombreDeCliente('')).toBe('App sin nombre');
    expect(nombreDeCliente(undefined)).toBe('App sin nombre');
    expect(nombreDeCliente('x'.repeat(200))).toHaveLength(80);
  });

  it('arma la vuelta sin perder los parámetros que ya tenía', () => {
    const url = new URL(armarRedireccion('https://claude.ai/cb?x=1', { code: 'c', state: 's', iss: undefined }));
    expect(url.searchParams.get('x')).toBe('1');
    expect(url.searchParams.get('code')).toBe('c');
    expect(url.searchParams.get('state')).toBe('s');
    expect(url.searchParams.has('iss')).toBe(false);
  });

  it('muestra el dominio y acota el state', () => {
    expect(dominioDe('https://claude.ai/api/mcp/auth_callback')).toBe('claude.ai');
    expect(stateValido(undefined)).toBe(true);
    expect(stateValido('x'.repeat(501))).toBe(false);
  });
});

describe('recursoValido con muchas barras', () => {
  it('ignora las barras finales sin tardar', () => {
    const inicio = Date.now();
    expect(recursoValido(`https://api.trato.test/mcp${'/'.repeat(50_000)}x`, 'https://api.trato.test/mcp')).toBe(false);
    expect(recursoValido('https://api.trato.test/mcp///', 'https://api.trato.test/mcp')).toBe(true);
    expect(Date.now() - inicio).toBeLessThan(500);
  });
});
