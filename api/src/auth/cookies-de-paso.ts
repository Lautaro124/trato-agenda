/**
 * Cookies cortas de los pasos intermedios. Van aparte de la de sesión y con
 * un JWT de `tipo` propio (ver `JwtPayload`), así ninguna vale por la otra.
 */

/** Conectar Google a una cuenta existente: ida y vuelta del consentimiento. */
export const COOKIE_CONECTAR = 'trato_conectar';
export const SEGUNDOS_CONECTAR = 10 * 60;

/**
 * Marca que el login ya fue mandado a consentir de nuevo (el token guardado no
 * servía). Si Google igual volviera sin refresh token, el callback no lo manda
 * otra vez: evita un ida y vuelta infinito. No da acceso a nada: sólo apaga
 * ese reintento, así que no necesita firma.
 */
export const COOKIE_CONSENTIR = 'trato_consentir';
export const SEGUNDOS_CONSENTIR = 10 * 60;
