/**
 * Chequeo del refresh token de Google guardado, para decidir en el login si
 * hace falta volver a mostrar la pantalla de consentimiento.
 *
 * El login común no fuerza `prompt: consent`: cada consentimiento nuevo le
 * manda al titular una alerta de seguridad de Google ("se concedió acceso a
 * Trato Agenda"). Pero si el token guardado fue revocado o quedó con scopes
 * viejos, el login tiene que pedir el consentimiento de nuevo para repararlo;
 * si no, la agenda quedaría rota hasta que alguien lo note.
 *
 * Igual que `google-revoke.ts`, es un `fetch` pelado al endpoint público.
 * Nunca lanza ni registra la respuesta de Google.
 */
/** El scope sensible de `GOOGLE_SCOPES`: el que la agenda necesita sí o sí. */
export const SCOPE_CALENDARIO = 'https://www.googleapis.com/auth/calendar';

const URL_TOKEN ='https://oauth2.googleapis.com/token';
const TIMEOUT_MS = 10_000;

/**
 * - `valido`: Google lo aceptó y cubre el scope pedido.
 * - `requiere_consentimiento`: revocado (`invalid_grant`) o sin el scope.
 * - `desconocido`: Google no contestó o contestó otra cosa. No alcanza para
 *   mandar a nadie a consentir: con Google caído, el login sigue como antes.
 */
export type EstadoRefreshToken = 'valido' | 'requiere_consentimiento' | 'desconocido';

export interface ClienteGoogle {
  clientId: string;
  clientSecret: string;
}

export async function verificarRefreshTokenDeGoogle(
  refreshToken: string,
  cliente: ClienteGoogle,
  scopeRequerido: string,
): Promise<EstadoRefreshToken> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const res = await fetch(URL_TOKEN, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: cliente.clientId,
        client_secret: cliente.clientSecret,
      }).toString(),
    });
    const cuerpo = (await res.json().catch(() => null)) as { error?: unknown; scope?: unknown } | null;

    if (!res.ok) return cuerpo?.error === 'invalid_grant' ? 'requiere_consentimiento' : 'desconocido';
    if (typeof cuerpo?.scope !== 'string') return 'desconocido';
    return cuerpo.scope.split(' ').includes(scopeRequerido) ? 'valido' : 'requiere_consentimiento';
  } catch {
    return 'desconocido';
  } finally {
    clearTimeout(timeout);
  }
}
