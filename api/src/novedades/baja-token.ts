import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Token del link de baja de las novedades: `<userId>.<firma>`, con la firma
 * HMAC-SHA256 del id. No vence a propósito: un link de baja tiene que andar
 * aunque el email tenga meses. Sólo sirve para prender o apagar las novedades
 * de esa cuenta, nunca para entrar.
 *
 * La clave es JWT_SECRET con un prefijo propio, así la firma no se puede
 * reutilizar en otro lado. Rotar JWT_SECRET invalida los links ya mandados.
 */
const PREFIJO = 'trato:novedades-baja:';
/** Los ids son cuids; el límite corta tokens absurdos antes de calcular nada. */
const MAX_LARGO = 200;

function firma(userId: string, secreto: string): Buffer {
  return createHmac('sha256', secreto).update(PREFIJO + userId).digest();
}

export function firmarBaja(userId: string, secreto: string): string {
  return `${userId}.${firma(userId, secreto).toString('base64url')}`;
}

/** El id de la cuenta si la firma es válida; si no, null. */
export function verificarBaja(token: unknown, secreto: string): string | null {
  if (typeof token !== 'string' || token.length > MAX_LARGO) return null;
  const punto = token.lastIndexOf('.');
  if (punto <= 0) return null;
  const userId = token.slice(0, punto);
  if (!/^[a-z0-9]+$/i.test(userId)) return null;
  const recibida = Buffer.from(token.slice(punto + 1), 'base64url');
  const esperada = firma(userId, secreto);
  if (recibida.length !== esperada.length || !timingSafeEqual(recibida, esperada)) return null;
  return userId;
}
