import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Reglas del servidor OAuth que usan ChatGPT y Claude para conectarse al MCP,
 * como funciones puras: se testean sin base y son la referencia de lo que
 * acepta `oauth.service.ts`.
 *
 * Clientes públicos (sin secreto) con PKCE S256 obligatorio, registro dinámico
 * (RFC 7591) y tokens opacos de los que sólo se guarda el hash.
 */

/** Lo que una conexión puede tocar. La fase 1 abre sólo el catálogo. */
export const SCOPES = ['catalogo'] as const;
export type Scope = (typeof SCOPES)[number];

export const MINUTOS_SOLICITUD = 10;
/** Desde que el dueño aprueba hasta que la app canjea el código. */
export const MINUTOS_CODIGO = 5;
export const MINUTOS_ACCESO = 60;
export const DIAS_REFRESCO = 30;
/** Un cliente registrado que nunca llegó a conectarse se borra pasado esto. */
export const HORAS_CLIENTE_SIN_CONEXION = 24;

export const MAX_REDIRECT_URIS = 5;
const MAX_LARGO_URI = 2000;
const MAX_LARGO_NOMBRE = 80;
const MAX_LARGO_STATE = 500;

/** Prefijos visibles: ayudan a reconocer un token filtrado en un log o en un repo. */
export const PREFIJO_ACCESO = 'trato_at';
export const PREFIJO_REFRESCO = 'trato_rt';
export const PREFIJO_CODIGO = 'trato_ac';
export const PREFIJO_CLIENTE = 'trato_cl';

export function generarToken(prefijo: string): string {
  return `${prefijo}_${randomBytes(32).toString('base64url')}`;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Las direcciones a las que puede volver una app: https sin fragmento, o
 * http sólo contra la propia máquina (clientes de escritorio y de terminal).
 * Nunca con usuario y contraseña embebidos.
 */
export function redirectUriValida(uri: unknown): uri is string {
  if (typeof uri !== 'string' || uri.length === 0 || uri.length > MAX_LARGO_URI) return false;
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

/** El dominio que se muestra en la pantalla de aprobación: lo único verificable de la app. */
export function dominioDe(uri: string): string {
  return new URL(uri).host;
}

/** El nombre que manda la app al registrarse, sin caracteres de control y acotado. */
export function nombreDeCliente(valor: unknown): string {
  if (typeof valor !== 'string') return 'App sin nombre';
  // eslint-disable-next-line no-control-regex
  const limpio = valor.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim();
  return limpio ? limpio.slice(0, MAX_LARGO_NOMBRE) : 'App sin nombre';
}

/** Sin `scope` vale todo lo que hay; con uno desconocido, la solicitud se rechaza (null). */
export function parsearScopes(valor: unknown): Scope[] | null {
  if (valor === undefined || valor === null || valor === '') return [...SCOPES];
  if (typeof valor !== 'string') return null;
  const pedidos = [...new Set(valor.split(' ').filter(Boolean))];
  if (pedidos.length === 0) return [...SCOPES];
  return pedidos.every((s): s is Scope => (SCOPES as readonly string[]).includes(s)) ? pedidos : null;
}

/** RFC 7636: 32 bytes en base64url, como manda S256. */
export function challengeValido(valor: unknown): valor is string {
  return typeof valor === 'string' && /^[A-Za-z0-9_-]{43}$/.test(valor);
}

export function stateValido(valor: unknown): valor is string | undefined {
  return valor === undefined || (typeof valor === 'string' && valor.length <= MAX_LARGO_STATE);
}

export function verificarPkce(verifier: unknown, challenge: string): boolean {
  if (typeof verifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  const calculado = Buffer.from(createHash('sha256').update(verifier).digest('base64url'));
  const esperado = Buffer.from(challenge);
  return calculado.length === esperado.length && timingSafeEqual(calculado, esperado);
}

function sinBarraFinal(url: string): string {
  // Sin regex: el recurso lo manda la app y `/\/+$/` retrocede en cadenas largas de barras.
  let fin = url.length;
  while (fin > 0 && url[fin - 1] === '/') fin--;
  return url.slice(0, fin);
}

/**
 * RFC 8707: si la app nombra el recurso, tiene que ser este MCP. Sin
 * `resource` (clientes viejos) se asume este mismo.
 */
export function recursoValido(valor: unknown, esperado: string): boolean {
  if (valor === undefined || valor === null || valor === '') return true;
  return typeof valor === 'string' && sinBarraFinal(valor) === sinBarraFinal(esperado);
}

/** La vuelta a la app con los parámetros de la respuesta (código o error, `state`, `iss`). */
export function armarRedireccion(redirectUri: string, parametros: Record<string, string | undefined>): string {
  const url = new URL(redirectUri);
  for (const [clave, valor] of Object.entries(parametros)) {
    if (valor !== undefined) url.searchParams.set(clave, valor);
  }
  return url.toString();
}

export function sumarMinutos(fecha: Date, minutos: number): Date {
  return new Date(fecha.getTime() + minutos * 60_000);
}
