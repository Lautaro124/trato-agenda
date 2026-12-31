import { ENTORNO_RAILWAY_DEV, loginDevPermitido } from '../auth/usuario-dev.js';
import { ESCRIBIENDO_VENCE_POR_DEFECTO_MS } from '../whatsapp/ritmo-humano.js';

/** Variables de entorno que la API necesita sí o sí para arrancar. */
export type Env = {
  NODE_ENV: 'development' | 'production' | 'test';
  PORT: number;
  DATABASE_URL: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  GOOGLE_CALLBACK_URL: string;
  JWT_SECRET: string;
  JWT_EXPIRES_IN: string;
  TOKEN_ENCRYPTION_KEY: string;
  FRONTEND_URL: string;
  SESSION_COOKIE_NAME: string;
  OPENROUTER_API_KEY: string;
  OPENROUTER_MODEL: string;
  /** Base del endpoint OpenAI-compatible. Los E2E la apuntan a un OpenRouter falso. */
  OPENROUTER_BASE_URL: string;
  /**
   * Modelo de embeddings del catálogo de ventas. Tiene que tener endpoint ZDR
   * y dar vectores de 1536 dimensiones (la columna Producto.embedding).
   */
  OPENROUTER_EMBEDDINGS_MODEL: string;
  /**
   * Modelo de decisiones (no de chat) con el que el asistente de ventas elige
   * qué categorías o productos sugerir: Reflex, de Morph (antes Jev, de
   * TypeSafe). Tiene que tener endpoint ZDR en EE. UU., igual que los otros dos.
   */
  OPENROUTER_DECISIONS_MODEL: string;
  /** La Decisions API de OpenRouter no cuelga de /api/v1. Los E2E la apuntan al stub. */
  OPENROUTER_DECISIONS_URL: string;
  /** Contraseña del login de desarrollo. Vacía = login dev apagado. Prohibida en producción (salvo Railway develop). */
  DEV_LOGIN_PASSWORD: string;
  /** Nombre del entorno de Railway (`develop` / `production`); vacío fuera de Railway. */
  RAILWAY_ENVIRONMENT_NAME: string;
  /** Aplicación de las suscripciones a Trato (la cuenta propia). */
  MERCADOPAGO_ACCESS_TOKEN: string;
  MERCADOPAGO_WEBHOOK_SECRET: string;
  /**
   * OAuth de la aplicación de los comercios: con esto cada comercio conecta su
   * cuenta y el asistente de ventas cobra a su nombre. Puede ser otra
   * aplicación que la de las suscripciones: Mercado Pago sólo habilita el flujo
   * authorization code a cuentas reales en algunos tipos de aplicación.
   */
  MERCADOPAGO_CLIENT_ID: string;
  MERCADOPAGO_CLIENT_SECRET: string;
  /**
   * Clave de los webhooks de esa aplicación de OAuth, si no es la misma que la
   * de las suscripciones: los cobros creados con el token de un comercio llegan
   * firmados por ella. Vacía = sólo se acepta MERCADOPAGO_WEBHOOK_SECRET.
   */
  MERCADOPAGO_OAUTH_WEBHOOK_SECRET: string;
  /** Base de la API de Mercado Pago. Los E2E la apuntan a un Mercado Pago falso. */
  MERCADOPAGO_BASE_URL: string;
  /** Dónde se autoriza el OAuth (la pantalla de Mercado Pago). Los E2E también la reemplazan. */
  MERCADOPAGO_AUTH_URL: string;
  /**
   * URL pública de la propia API: el redirect del OAuth de Mercado Pago y el
   * notification_url de los links de pago. Por defecto, el origen de
   * GOOGLE_CALLBACK_URL, que ya es la API.
   */
  API_PUBLIC_URL: string;
  /** Precio mensual del plan único. */
  SUSCRIPCION_PRECIO_ARS: number;
  /**
   * Hasta cuánto para atrás ve el modelo el historial de un chat
   * (HISTORIAL_IA_VENTANA, "14d", "1d", "2h", "30m"). Lo más viejo sigue en
   * la base; sólo deja de mandarse al modelo.
   */
  HISTORIAL_IA_VENTANA_MS: number;
  /**
   * API key de Linear para copiar ahí las sugerencias de mejora (LAU-14).
   * Vacía = se guardan igual en Postgres y quedan pendientes.
   */
  LINEAR_API_KEY: string;
  /** Equipo de Linear donde se crean los issues de sugerencias (su id, no la clave "LAU"). */
  LINEAR_TEAM_ID: string;
  /** Etiqueta opcional que se les pone (ej. "Sugerencia"). */
  LINEAR_LABEL_ID: string;
  /** Proyecto opcional donde quedan (ej. "Trato"); su id, del mismo equipo. Vacío = sin proyecto. */
  LINEAR_PROJECT_ID: string;
  /** Endpoint GraphQL de Linear. Sólo lo cambiaría un stub. */
  LINEAR_API_URL: string;
  /** API de Mercado Libre para la importación rápida (LAU-31). Sólo la cambiaría un stub. */
  MERCADOLIBRE_API_URL: string;
  /** API de Georef (datos.gob.ar) para ubicar direcciones de la cobertura. Sólo la cambiaría un stub. */
  GEOREF_API_URL: string;
  /**
   * App de Mercado Libre (developers.mercadolibre.com.ar): con ellas la API
   * pide un token de aplicación, que Mercado Libre exige para leer
   * publicaciones. Vacías = se lee la página de la publicación como cualquier
   * otra web, que puede no traer todo.
   */
  MERCADOLIBRE_CLIENT_ID: string;
  MERCADOLIBRE_CLIENT_SECRET: string;
  /**
   * Sólo para los e2e: hosts (separados por coma) a los que la importación
   * puede pedir aunque sean http, de otro puerto o de la red interna. En
   * producción no arranca con esto puesto.
   */
  IMPORTACION_HOSTS_DE_PRUEBA: string;
  /**
   * Cuántos segundos dura el "escribiendo…" de un cliente sin un aviso de que
   * paró, antes de contestarle igual (ver AgrupadorDeRafagas).
   */
  WHATSAPP_ESCRIBIENDO_VENCE_SEGUNDOS: number;
  /** Sesión efímera del comercio de pruebas, exclusiva de Railway develop. */
  whatsappPrueba: {
    email: string;
    permitido: string;
    phoneNumberId: string;
    wabaId: string;
    token: string;
  } | null;
  /**
   * App de Meta para la API oficial de WhatsApp (Cloud API con Embedded
   * Signup). Las cuatro van juntas; vacías = no se puede conectar WhatsApp. El id
   * de la app y el de la configuración son públicos (los usa el SDK del
   * navegador); el secreto y el token de verificación, no.
   */
  META_APP_ID: string;
  META_APP_SECRET: string;
  /** La configuración de Facebook Login for Business con la variación "WhatsApp Embedded Signup". */
  META_WHATSAPP_CONFIG_ID: string;
  /** Lo que se carga en Meta como "Verify token" del webhook. */
  META_WEBHOOK_VERIFY_TOKEN: string;
  /**
   * Crea la plantilla del aviso de pago en la WABA de cada cuenta que se
   * conecta por primera vez. Apagada salvo con "true": escribe en Meta.
   */
  META_PLANTILLA_PAGO_AUTOMATICA: boolean;
  /** Base de la Graph API. Sólo la cambiaría un stub. */
  META_GRAPH_URL: string;
  /** Versión de la Graph API (v27.0). */
  META_GRAPH_VERSION: string;
  /** Servidor SMTP de los emails de la cuenta (LAU-109). Por defecto, el de Gmail. */
  SMTP_HOST: string;
  /** 465 = TLS directo; cualquier otro puerto exige STARTTLS. */
  SMTP_PORT: number;
  /**
   * Usuario y contraseña de aplicación del SMTP. Van juntas: vacías = no se
   * mandan emails y la web no ofrece sumar uno.
   */
  SMTP_USER: string;
  SMTP_PASS: string;
  /** Remitente: el usuario SMTP o un alias suyo con "Enviar como" configurado. */
  EMAIL_FROM: string;
  /** Adónde van las respuestas. Vacía = sin Reply-To. */
  EMAIL_REPLY_TO: string;
  /**
   * Emails de Google (en minúscula) que pueden entrar al panel de
   * administrador de novedades. Vacía = nadie. Ver src/admin/admin.guard.ts.
   */
  ADMIN_EMAILS: string[];
  /** Tope de emails de novedades por día, debajo del límite de Gmail (~2000). */
  NOVEDADES_MAX_POR_DIA: number;
};

const REQUIRED = [
  'DATABASE_URL',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_CALLBACK_URL',
  'JWT_SECRET',
  'TOKEN_ENCRYPTION_KEY',
] as const;
// OPENROUTER_API_KEY no está en REQUIRED a propósito: sin ella la API arranca
// igual (login y vinculación de WhatsApp no la necesitan), pero
// OpenRouterClient falla con un error claro apenas se intenta generar un
// agente o procesar un mensaje. Lo mismo vale para las MERCADOPAGO_*: sin
// ellas el producto funciona entero durante el mes de prueba y sólo falla al
// intentar suscribirse, o (las de OAuth) al conectar Mercado Pago para vender.
// Las LINEAR_* tampoco: sin ellas las sugerencias se guardan y quedan pendientes.

export const OPENROUTER_BASE_URL_POR_DEFECTO = 'https://openrouter.ai/api/v1';
export const OPENROUTER_DECISIONS_URL_POR_DEFECTO = 'https://openrouter.ai/api/alpha/decisions';
export const MERCADOPAGO_BASE_URL_POR_DEFECTO = 'https://api.mercadopago.com';
export const LINEAR_API_URL_POR_DEFECTO = 'https://api.linear.app/graphql';
export const MERCADOLIBRE_API_URL_POR_DEFECTO = 'https://api.mercadolibre.com';
export const GEOREF_API_URL_POR_DEFECTO = 'https://apis.datos.gob.ar/georef/api';
export const META_GRAPH_URL_POR_DEFECTO = 'https://graph.facebook.com';
export const META_GRAPH_VERSION_POR_DEFECTO = 'v27.0';
export const SMTP_HOST_POR_DEFECTO = 'smtp.gmail.com';
export const SMTP_PORT_POR_DEFECTO = 465;
export const NOVEDADES_MAX_POR_DIA_POR_DEFECTO = 1500;
export const EMAIL_FROM_POR_DEFECTO = 'Trato <no-reply@tratoagenda.com>';

export const HISTORIAL_IA_VENTANA_POR_DEFECTO = '14d';

const MS_POR_UNIDAD = { m: 60_000, h: 60 * 60_000, d: 24 * 60 * 60_000 } as const;

/** Más de diez años no es una ventana, es un error de tipeo (y saca la fecha de rango). */
const DURACION_MAXIMA_MS = 3650 * MS_POR_UNIDAD.d;

/** "14d" → milisegundos. Minutos, horas o días enteros, mayores a cero y hasta diez años; si no, null. */
export function parsearDuracion(texto: string): number | null {
  const coincidencia = /^(\d+)\s*([mhd])$/i.exec(texto.trim());
  if (!coincidencia) return null;
  const cantidad = Number(coincidencia[1]);
  if (!Number.isSafeInteger(cantidad) || cantidad <= 0) return null;
  const ms = cantidad * MS_POR_UNIDAD[coincidencia[2].toLowerCase() as keyof typeof MS_POR_UNIDAD];
  return ms <= DURACION_MAXIMA_MS ? ms : null;
}

/** Saca las barras finales de una URL. Sin regex: `/\/+$/` hace backtracking cuadrático. */
function sinBarrasFinales(url: string): string {
  let fin = url.length;
  while (fin > 0 && url[fin - 1] === '/') fin--;
  return url.slice(0, fin);
}

function origenDe(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

/**
 * Validación de entorno: mejor romper al arrancar que descubrir a mitad
 * del flujo de OAuth que falta una credencial.
 */
export function validateEnv(raw: Record<string, unknown>): Env {
  const faltantes = REQUIRED.filter((clave) => !raw[clave]);
  if (faltantes.length > 0) {
    throw new Error(
      `Faltan variables de entorno: ${faltantes.join(', ')}. Definilas en api/.env (ver la tabla de variables en el README de la raíz).`,
    );
  }

  const claveHex = String(raw.TOKEN_ENCRYPTION_KEY);
  if (!/^[0-9a-fA-F]{64}$/.test(claveHex)) {
    throw new Error(
      'TOKEN_ENCRYPTION_KEY tiene que ser 32 bytes en hexadecimal (64 caracteres). Generala con: openssl rand -hex 32',
    );
  }

  if (String(raw.JWT_SECRET).length < 32) {
    throw new Error('JWT_SECRET tiene que tener al menos 32 caracteres.');
  }

  const nodeEnv = (raw.NODE_ENV as Env['NODE_ENV']) ?? 'development';
  const devLoginPassword = String(raw.DEV_LOGIN_PASSWORD ?? '');
  const entornoRailway = String(raw.RAILWAY_ENVIRONMENT_NAME ?? '');
  // El login con contraseña saltea Google entero: si alguien la deja puesta en
  // el entorno production de Railway, mejor que el deploy no arranque a que
  // quede una puerta abierta. En Railway develop sí se permite.
  if (devLoginPassword && !loginDevPermitido(nodeEnv, entornoRailway)) {
    throw new Error('DEV_LOGIN_PASSWORD no puede estar definida en producción. Borrala de las variables del deploy.');
  }

  const ventanaHistorial = String(raw.HISTORIAL_IA_VENTANA || HISTORIAL_IA_VENTANA_POR_DEFECTO);
  const ventanaHistorialMs = parsearDuracion(ventanaHistorial);
  if (ventanaHistorialMs === null) {
    throw new Error(
      `HISTORIAL_IA_VENTANA tiene que ser un número entero seguido de m, h o d (por ejemplo 14d, 1d o 2h); vino "${ventanaHistorial}".`,
    );
  }

  const linearApiUrl = sinBarrasFinales(String(raw.LINEAR_API_URL || LINEAR_API_URL_POR_DEFECTO));
  // La API key viaja en el header: en producción, nunca por texto plano.
  if (nodeEnv === 'production' && !linearApiUrl.startsWith('https://')) {
    throw new Error('LINEAR_API_URL tiene que ser https en producción.');
  }

  const hostsDePrueba = String(raw.IMPORTACION_HOSTS_DE_PRUEBA ?? '').trim();
  // Abre la importación a la red interna: en producción sería un SSRF servido en bandeja.
  if (nodeEnv === 'production' && hostsDePrueba) {
    throw new Error('IMPORTACION_HOSTS_DE_PRUEBA no puede estar definida en producción. Borrala de las variables del deploy.');
  }
  const mercadoLibreApiUrl = sinBarrasFinales(String(raw.MERCADOLIBRE_API_URL || MERCADOLIBRE_API_URL_POR_DEFECTO));
  // El token de aplicación viaja en el header.
  if (nodeEnv === 'production' && !mercadoLibreApiUrl.startsWith('https://')) {
    throw new Error('MERCADOLIBRE_API_URL tiene que ser https en producción.');
  }
  const georefApiUrl = sinBarrasFinales(String(raw.GEOREF_API_URL || GEOREF_API_URL_POR_DEFECTO));
  // Viaja la dirección del cliente: en producción, sólo cifrada.
  if (nodeEnv === 'production' && !georefApiUrl.startsWith('https://')) {
    throw new Error('GEOREF_API_URL tiene que ser https en producción.');
  }
  const mercadoLibreClientId = String(raw.MERCADOLIBRE_CLIENT_ID ?? '');
  const mercadoLibreClientSecret = String(raw.MERCADOLIBRE_CLIENT_SECRET ?? '');
  if (Boolean(mercadoLibreClientId) !== Boolean(mercadoLibreClientSecret)) {
    throw new Error('MERCADOLIBRE_CLIENT_ID y MERCADOLIBRE_CLIENT_SECRET van juntas: definí las dos o ninguna.');
  }

  const smtpUser = String(raw.SMTP_USER ?? '').trim();
  const smtpPass = String(raw.SMTP_PASS ?? '').replaceAll(' ', '');
  if (Boolean(smtpUser) !== Boolean(smtpPass)) {
    throw new Error('SMTP_USER y SMTP_PASS van juntas: definí las dos o ninguna.');
  }
  const novedadesMaxPorDia = Number(String(raw.NOVEDADES_MAX_POR_DIA || NOVEDADES_MAX_POR_DIA_POR_DEFECTO));
  if (!Number.isInteger(novedadesMaxPorDia) || novedadesMaxPorDia < 1 || novedadesMaxPorDia > 10_000) {
    throw new Error('NOVEDADES_MAX_POR_DIA tiene que ser un entero entre 1 y 10000.');
  }
  const smtpPort = Number(String(raw.SMTP_PORT || SMTP_PORT_POR_DEFECTO));
  if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65_535) {
    throw new Error('SMTP_PORT tiene que ser un puerto válido (465 o 587).');
  }

  const escribiendoVence = String(raw.WHATSAPP_ESCRIBIENDO_VENCE_SEGUNDOS || ESCRIBIENDO_VENCE_POR_DEFECTO_MS / 1000);
  const escribiendoVenceSegundos = Number(escribiendoVence);
  if (!Number.isInteger(escribiendoVenceSegundos) || escribiendoVenceSegundos < 5 || escribiendoVenceSegundos > 300) {
    throw new Error(
      `WHATSAPP_ESCRIBIENDO_VENCE_SEGUNDOS tiene que ser un número entero de segundos entre 5 y 300; vino "${escribiendoVence}".`,
    );
  }

  const meta = {
    META_APP_ID: String(raw.META_APP_ID ?? '').trim(),
    META_APP_SECRET: String(raw.META_APP_SECRET ?? '').trim(),
    META_WHATSAPP_CONFIG_ID: String(raw.META_WHATSAPP_CONFIG_ID ?? '').trim(),
    META_WEBHOOK_VERIFY_TOKEN: String(raw.META_WEBHOOK_VERIFY_TOKEN ?? '').trim(),
  };
  const metaDefinidas = Object.values(meta).filter(Boolean).length;
  if (metaDefinidas !== 0 && metaDefinidas !== 4) {
    throw new Error(
      'META_APP_ID, META_APP_SECRET, META_WHATSAPP_CONFIG_ID y META_WEBHOOK_VERIFY_TOKEN van juntas: definí las cuatro o ninguna.',
    );
  }
  if (metaDefinidas === 4) {
    if (!/^\d{1,25}$/.test(meta.META_APP_ID) || !/^\d{1,25}$/.test(meta.META_WHATSAPP_CONFIG_ID)) {
      throw new Error('META_APP_ID y META_WHATSAPP_CONFIG_ID son ids numéricos de Meta.');
    }
    // Cualquiera que lo adivine puede dar de alta otra URL de webhook con el nombre de la app.
    if (meta.META_WEBHOOK_VERIFY_TOKEN.length < 16) {
      throw new Error('META_WEBHOOK_VERIFY_TOKEN tiene que tener al menos 16 caracteres. Generalo con: openssl rand -hex 24');
    }
  }
  const metaGraphUrl = sinBarrasFinales(String(raw.META_GRAPH_URL || META_GRAPH_URL_POR_DEFECTO));
  // Los tokens de los comercios viajan en el header.
  if (nodeEnv === 'production' && !metaGraphUrl.startsWith('https://')) {
    throw new Error('META_GRAPH_URL tiene que ser https en producción.');
  }
  const metaGraphVersion = String(raw.META_GRAPH_VERSION || META_GRAPH_VERSION_POR_DEFECTO).trim();
  if (!/^v\d{1,3}\.\d{1,2}$/.test(metaGraphVersion)) {
    throw new Error(`META_GRAPH_VERSION tiene que ser como v27.0; vino "${metaGraphVersion}".`);
  }

  const apiPublicUrl = sinBarrasFinales(String(raw.API_PUBLIC_URL || origenDe(String(raw.GOOGLE_CALLBACK_URL))));
  let whatsappPrueba: Env['whatsappPrueba'] = null;
  if (Object.keys(raw).some((key) => key.startsWith('WHATSAPP_TEST_') && raw[key])) {
    if (entornoRailway !== ENTORNO_RAILWAY_DEV || apiPublicUrl !== 'https://api.develop.tratoagenda.com' ||
        new URL(String(raw.DATABASE_URL)).hostname !== 'postgres.railway.internal' || metaGraphUrl !== META_GRAPH_URL_POR_DEFECTO) {
      throw new Error('WHATSAPP_TEST_* requiere Railway develop, su API, Postgres interno y la API oficial de Meta.');
    }
    const valor = (campo: string) => String(raw['WHATSAPP_TEST_' + campo] ?? '').trim();
    const email = valor('EMAIL').toLowerCase();
    const permitido = valor('ALLOWED_NUMBER').replace(/^\+/, '');
    const phoneNumberId = valor('PHONE_NUMBER_ID');
    const wabaId = valor('WABA_ID');
    const token = valor('ACCESS_TOKEN');
    const secreto = valor('APP_SECRET');
    const verificar = valor('VERIFY_TOKEN');
    if (valor('MODE') !== 'true' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^[1-9]\d{7,14}$/.test(permitido) ||
        !/^\d{1,25}$/.test(phoneNumberId) || !/^\d{1,25}$/.test(wabaId) || !token || !secreto || verificar.length < 16) {
      throw new Error('WHATSAPP_TEST_* incompleto o inválido. Revisá la configuración de pruebas de WhatsApp.');
    }
    if (secreto === meta.META_APP_SECRET || verificar === meta.META_WEBHOOK_VERIFY_TOKEN) {
      throw new Error('La app de pruebas requiere su propio secreto y token de verificación.');
    }
    whatsappPrueba = { email, permitido, phoneNumberId, wabaId, token };
    // El webhook mantiene la verificación habitual. Se deshabilita Embedded Signup.
    meta.META_APP_SECRET = secreto;
    meta.META_WEBHOOK_VERIFY_TOKEN = verificar;
    meta.META_APP_ID = '';
    meta.META_WHATSAPP_CONFIG_ID = '';
  }

  return {
    whatsappPrueba,
    NODE_ENV: nodeEnv,
    PORT: Number(raw.PORT ?? 4000),
    DATABASE_URL: String(raw.DATABASE_URL),
    GOOGLE_CLIENT_ID: String(raw.GOOGLE_CLIENT_ID),
    GOOGLE_CLIENT_SECRET: String(raw.GOOGLE_CLIENT_SECRET),
    GOOGLE_CALLBACK_URL: String(raw.GOOGLE_CALLBACK_URL),
    JWT_SECRET: String(raw.JWT_SECRET),
    JWT_EXPIRES_IN: String(raw.JWT_EXPIRES_IN ?? '7d'),
    TOKEN_ENCRYPTION_KEY: claveHex,
    FRONTEND_URL: String(raw.FRONTEND_URL ?? 'http://localhost:3000'),
    SESSION_COOKIE_NAME: String(raw.SESSION_COOKIE_NAME ?? 'trato_session'),
    OPENROUTER_API_KEY: String(raw.OPENROUTER_API_KEY ?? ''),
    OPENROUTER_MODEL: String(raw.OPENROUTER_MODEL ?? 'google/gemma-4-31b-it'),
    OPENROUTER_BASE_URL: sinBarrasFinales(String(raw.OPENROUTER_BASE_URL || OPENROUTER_BASE_URL_POR_DEFECTO)),
    OPENROUTER_EMBEDDINGS_MODEL: String(raw.OPENROUTER_EMBEDDINGS_MODEL || 'qwen/qwen3-embedding-8b'),
    OPENROUTER_DECISIONS_MODEL: String(raw.OPENROUTER_DECISIONS_MODEL || 'morph/reflex'),
    OPENROUTER_DECISIONS_URL: sinBarrasFinales(String(raw.OPENROUTER_DECISIONS_URL || OPENROUTER_DECISIONS_URL_POR_DEFECTO)),
    DEV_LOGIN_PASSWORD: devLoginPassword,
    RAILWAY_ENVIRONMENT_NAME: entornoRailway,
    MERCADOPAGO_ACCESS_TOKEN: String(raw.MERCADOPAGO_ACCESS_TOKEN ?? ''),
    MERCADOPAGO_WEBHOOK_SECRET: String(raw.MERCADOPAGO_WEBHOOK_SECRET ?? ''),
    MERCADOPAGO_CLIENT_ID: String(raw.MERCADOPAGO_CLIENT_ID ?? ''),
    MERCADOPAGO_CLIENT_SECRET: String(raw.MERCADOPAGO_CLIENT_SECRET ?? ''),
    MERCADOPAGO_OAUTH_WEBHOOK_SECRET: String(raw.MERCADOPAGO_OAUTH_WEBHOOK_SECRET ?? ''),
    MERCADOPAGO_BASE_URL: sinBarrasFinales(String(raw.MERCADOPAGO_BASE_URL || MERCADOPAGO_BASE_URL_POR_DEFECTO)),
    MERCADOPAGO_AUTH_URL: sinBarrasFinales(String(raw.MERCADOPAGO_AUTH_URL || 'https://auth.mercadopago.com')),
    API_PUBLIC_URL: apiPublicUrl,
    SUSCRIPCION_PRECIO_ARS: Number(raw.SUSCRIPCION_PRECIO_ARS ?? 75000),
    HISTORIAL_IA_VENTANA_MS: ventanaHistorialMs,
    LINEAR_API_KEY: String(raw.LINEAR_API_KEY ?? ''),
    LINEAR_TEAM_ID: String(raw.LINEAR_TEAM_ID ?? ''),
    LINEAR_LABEL_ID: String(raw.LINEAR_LABEL_ID ?? ''),
    LINEAR_PROJECT_ID: String(raw.LINEAR_PROJECT_ID ?? ''),
    LINEAR_API_URL: linearApiUrl,
    MERCADOLIBRE_API_URL: mercadoLibreApiUrl,
    GEOREF_API_URL: georefApiUrl,
    MERCADOLIBRE_CLIENT_ID: mercadoLibreClientId,
    MERCADOLIBRE_CLIENT_SECRET: mercadoLibreClientSecret,
    IMPORTACION_HOSTS_DE_PRUEBA: hostsDePrueba,
    WHATSAPP_ESCRIBIENDO_VENCE_SEGUNDOS: escribiendoVenceSegundos,
    ...meta,
    META_PLANTILLA_PAGO_AUTOMATICA:
      typeof raw.META_PLANTILLA_PAGO_AUTOMATICA === 'string' && raw.META_PLANTILLA_PAGO_AUTOMATICA.trim() === 'true',
    META_GRAPH_URL: metaGraphUrl,
    META_GRAPH_VERSION: metaGraphVersion,
    SMTP_HOST: String(raw.SMTP_HOST || SMTP_HOST_POR_DEFECTO).trim(),
    SMTP_PORT: smtpPort,
    SMTP_USER: smtpUser,
    SMTP_PASS: smtpPass,
    EMAIL_FROM: String(raw.EMAIL_FROM || EMAIL_FROM_POR_DEFECTO),
    EMAIL_REPLY_TO: String(raw.EMAIL_REPLY_TO ?? '').trim(),
    ADMIN_EMAILS: String(raw.ADMIN_EMAILS ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
    NOVEDADES_MAX_POR_DIA: novedadesMaxPorDia,
  };
}
