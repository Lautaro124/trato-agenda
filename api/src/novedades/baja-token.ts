import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Token del link de baja de las novedades, con la firma HMAC-SHA256 del
 * destinatario:
 *  - cuenta: `<userId>.<firma>` (el formato de siempre: los links ya mandados siguen andando);
 *  - miembro de un equipo: `m_<miembroId>.<firma>`, firmado con otro prefijo.
 * Los ids son cuids (sólo letras y números), así que `m_` no choca con una
 * cuenta, y la firma de uno no sirve para el otro.
 *
 * No vence a propósito: un link de baja tiene que andar aunque el email tenga
 * meses. Sólo sirve para prender o apagar las novedades de ese destinatario,
 * nunca para entrar.
 *
 * La clave es JWT_SECRET con un prefijo propio, así la firma no se puede
 * reutilizar en otro lado. Rotar JWT_SECRET invalida los links ya mandados.
 */
const PREFIJO = 'trato:novedades-baja:';
const PREFIJO_MIEMBRO = 'trato:novedades-baja:miembro:';
const MARCA_MIEMBRO = 'm_';
/** Los ids son cuids; el límite corta tokens absurdos antes de calcular nada. */
const MAX_LARGO = 200;

export type DestinatarioBaja = { tipo: 'cuenta' | 'miembro'; id: string };

function firma({ tipo, id }: DestinatarioBaja, secreto: string): Buffer {
  return createHmac('sha256', secreto)
    .update((tipo === 'miembro' ? PREFIJO_MIEMBRO : PREFIJO) + id)
    .digest();
}

export function firmarBaja(destinatario: DestinatarioBaja, secreto: string): string {
  const marca = destinatario.tipo === 'miembro' ? MARCA_MIEMBRO : '';
  return `${marca}${destinatario.id}.${firma(destinatario, secreto).toString('base64url')}`;
}

/** El destinatario si la firma es válida; si no, null. */
export function verificarBaja(token: unknown, secreto: string): DestinatarioBaja | null {
  if (typeof token !== 'string' || token.length > MAX_LARGO) return null;
  const punto = token.lastIndexOf('.');
  if (punto <= 0) return null;
  const sujeto = token.slice(0, punto);
  const esMiembro = sujeto.startsWith(MARCA_MIEMBRO);
  const id = esMiembro ? sujeto.slice(MARCA_MIEMBRO.length) : sujeto;
  if (!/^[a-z0-9]+$/i.test(id)) return null;
  const destinatario: DestinatarioBaja = { tipo: esMiembro ? 'miembro' : 'cuenta', id };
  const recibida = Buffer.from(token.slice(punto + 1), 'base64url');
  const esperada = firma(destinatario, secreto);
  if (recibida.length !== esperada.length || !timingSafeEqual(recibida, esperada)) return null;
  return destinatario;
}
