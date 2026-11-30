import { describe, expect, it } from 'vitest';
import { parsearDuracion, validateEnv } from './env.js';

const BASE = {
  DATABASE_URL: 'postgresql://postgres:postgres@db:5432/trato',
  GOOGLE_CLIENT_ID: 'client-id',
  GOOGLE_CLIENT_SECRET: 'client-secret',
  GOOGLE_CALLBACK_URL: 'http://localhost:4000/auth/google/callback',
  JWT_SECRET: 'x'.repeat(32),
  TOKEN_ENCRYPTION_KEY: 'a'.repeat(64),
};

describe('validateEnv', () => {
  const META = {
    META_APP_ID: '1234567890',
    META_APP_SECRET: 'secreto',
    META_WHATSAPP_CONFIG_ID: '987654321',
    META_WEBHOOK_VERIFY_TOKEN: 'v'.repeat(24),
  };

  it('sin las variables de Meta arranca sólo con Baileys', () => {
    const env = validateEnv(BASE);
    expect(env.META_APP_ID).toBe('');
    expect(env.META_GRAPH_URL).toBe('https://graph.facebook.com');
    expect(env.META_GRAPH_VERSION).toBe('v27.0');
    expect(env.META_PLANTILLA_PAGO_AUTOMATICA).toBe(false);
    expect(validateEnv({ ...BASE, META_PLANTILLA_PAGO_AUTOMATICA: '1' }).META_PLANTILLA_PAGO_AUTOMATICA).toBe(false);
    expect(validateEnv({ ...BASE, META_PLANTILLA_PAGO_AUTOMATICA: 'true' }).META_PLANTILLA_PAGO_AUTOMATICA).toBe(true);
  });

  it('acepta las cuatro variables de Meta juntas', () => {
    expect(validateEnv({ ...BASE, ...META }).META_WHATSAPP_CONFIG_ID).toBe('987654321');
  });

  it('no arranca con las variables de Meta a medias, un token corto o una versión rara', () => {
    expect(() => validateEnv({ ...BASE, META_APP_ID: '1' })).toThrow(/van juntas/);
    expect(() => validateEnv({ ...BASE, ...META, META_WEBHOOK_VERIFY_TOKEN: 'corto' })).toThrow(/16 caracteres/);
    expect(() => validateEnv({ ...BASE, ...META, META_APP_ID: 'abc' })).toThrow(/numéricos/);
    expect(() => validateEnv({ ...BASE, META_GRAPH_VERSION: '27' })).toThrow(/META_GRAPH_VERSION/);
    expect(() => validateEnv({ ...BASE, NODE_ENV: 'production', META_GRAPH_URL: 'http://graph.local' })).toThrow(/https/);
  });

  it('permite DEV_LOGIN_PASSWORD en desarrollo', () => {
    const env = validateEnv({ ...BASE, NODE_ENV: 'development', DEV_LOGIN_PASSWORD: 'secreta' });

    expect(env.DEV_LOGIN_PASSWORD).toBe('secreta');
  });

  it('no arranca en producción si DEV_LOGIN_PASSWORD está definida', () => {
    expect(() => validateEnv({ ...BASE, NODE_ENV: 'production', DEV_LOGIN_PASSWORD: 'secreta' })).toThrow(
      /DEV_LOGIN_PASSWORD/,
    );
  });

  it('permite DEV_LOGIN_PASSWORD en el entorno develop de Railway', () => {
    const env = validateEnv({
      ...BASE,
      NODE_ENV: 'production',
      RAILWAY_ENVIRONMENT_NAME: 'develop',
      DEV_LOGIN_PASSWORD: 'secreta',
    });

    expect(env.DEV_LOGIN_PASSWORD).toBe('secreta');
  });

  it('no arranca en el entorno production de Railway si DEV_LOGIN_PASSWORD está definida', () => {
    expect(() =>
      validateEnv({ ...BASE, NODE_ENV: 'production', RAILWAY_ENVIRONMENT_NAME: 'production', DEV_LOGIN_PASSWORD: 'secreta' }),
    ).toThrow(/DEV_LOGIN_PASSWORD/);
  });

  it('en producción sin DEV_LOGIN_PASSWORD arranca normal', () => {
    expect(validateEnv({ ...BASE, NODE_ENV: 'production' }).DEV_LOGIN_PASSWORD).toBe('');
  });

  it('LINEAR_API_URL apunta a Linear por defecto y en producción tiene que ser https', () => {
    expect(validateEnv({ ...BASE, NODE_ENV: 'production' }).LINEAR_API_URL).toBe('https://api.linear.app/graphql');
    expect(validateEnv({ ...BASE, LINEAR_API_URL: 'http://localhost:4030/graphql/' }).LINEAR_API_URL).toBe(
      'http://localhost:4030/graphql',
    );
    expect(() => validateEnv({ ...BASE, NODE_ENV: 'production', LINEAR_API_URL: 'http://linear.test' })).toThrow(
      /LINEAR_API_URL/,
    );
  });

  it('la importación rápida: hosts de prueba nunca en producción, ML por https y su app completa', () => {
    expect(validateEnv({ ...BASE, IMPORTACION_HOSTS_DE_PRUEBA: 'importacion-stub' }).IMPORTACION_HOSTS_DE_PRUEBA).toBe('importacion-stub');
    expect(() => validateEnv({ ...BASE, NODE_ENV: 'production', IMPORTACION_HOSTS_DE_PRUEBA: 'stub' })).toThrow(
      /IMPORTACION_HOSTS_DE_PRUEBA/,
    );
    expect(validateEnv({ ...BASE, NODE_ENV: 'production' }).MERCADOLIBRE_API_URL).toBe('https://api.mercadolibre.com');
    expect(() => validateEnv({ ...BASE, NODE_ENV: 'production', MERCADOLIBRE_API_URL: 'http://ml.test' })).toThrow(
      /MERCADOLIBRE_API_URL/,
    );
    expect(() => validateEnv({ ...BASE, MERCADOLIBRE_CLIENT_ID: 'app' })).toThrow(/MERCADOLIBRE_CLIENT_SECRET/);
  });

  it('OPENROUTER_BASE_URL por defecto apunta a OpenRouter y se le saca la barra final', () => {
    expect(validateEnv(BASE).OPENROUTER_BASE_URL).toBe('https://openrouter.ai/api/v1');
    expect(validateEnv({ ...BASE, OPENROUTER_BASE_URL: 'http://openrouter-stub:4010/api/v1/' }).OPENROUTER_BASE_URL).toBe(
      'http://openrouter-stub:4010/api/v1',
    );
  });

  it('OPENROUTER_EMBEDDINGS_MODEL por defecto es el modelo ZDR de 1536 dimensiones', () => {
    expect(validateEnv(BASE).OPENROUTER_EMBEDDINGS_MODEL).toBe('openai/text-embedding-3-small');
    expect(validateEnv({ ...BASE, OPENROUTER_EMBEDDINGS_MODEL: 'otro/modelo' }).OPENROUTER_EMBEDDINGS_MODEL).toBe(
      'otro/modelo',
    );
  });

  it('las sugerencias de ventas usan Jev por la Decisions API de OpenRouter, reemplazable para los E2E', () => {
    expect(validateEnv(BASE).OPENROUTER_DECISIONS_MODEL).toBe('typesafe/jev-1.13');
    expect(validateEnv(BASE).OPENROUTER_DECISIONS_URL).toBe('https://openrouter.ai/api/alpha/decisions');
    expect(
      validateEnv({ ...BASE, OPENROUTER_DECISIONS_URL: 'http://openrouter-stub:4010/api/alpha/decisions/' }).OPENROUTER_DECISIONS_URL,
    ).toBe('http://openrouter-stub:4010/api/alpha/decisions');
  });

  it('API_PUBLIC_URL sale del origen de GOOGLE_CALLBACK_URL si no se define', () => {
    const conCallback = { ...BASE, GOOGLE_CALLBACK_URL: 'https://api.tratoagenda.com/auth/google/callback' };
    expect(validateEnv(conCallback).API_PUBLIC_URL).toBe('https://api.tratoagenda.com');
    expect(validateEnv({ ...conCallback, API_PUBLIC_URL: 'https://otra.api/' }).API_PUBLIC_URL).toBe('https://otra.api');
  });

  it('MERCADOPAGO_BASE_URL por defecto es la API real', () => {
    expect(validateEnv(BASE).MERCADOPAGO_BASE_URL).toBe('https://api.mercadopago.com');
  });

  it('la ventana de historial para el modelo es de 14 días si no se configura', () => {
    expect(validateEnv(BASE).HISTORIAL_IA_VENTANA_MS).toBe(14 * 24 * 60 * 60_000);
  });

  it('acepta la ventana de historial en días, horas o minutos', () => {
    expect(validateEnv({ ...BASE, HISTORIAL_IA_VENTANA: '1d' }).HISTORIAL_IA_VENTANA_MS).toBe(24 * 60 * 60_000);
    expect(validateEnv({ ...BASE, HISTORIAL_IA_VENTANA: '2h' }).HISTORIAL_IA_VENTANA_MS).toBe(2 * 60 * 60_000);
    expect(validateEnv({ ...BASE, HISTORIAL_IA_VENTANA: '30m' }).HISTORIAL_IA_VENTANA_MS).toBe(30 * 60_000);
  });

  it('no arranca con una ventana de historial mal escrita', () => {
    for (const valor of ['14', 'dos semanas', '0d', '-1d', '1.5h', '2w', '9999999999d']) {
      expect(() => validateEnv({ ...BASE, HISTORIAL_IA_VENTANA: valor })).toThrow(/HISTORIAL_IA_VENTANA/);
    }
  });

  it('el "escribiendo…" del cliente vence a los 30 s si no se configura', () => {
    expect(validateEnv(BASE).WHATSAPP_ESCRIBIENDO_VENCE_SEGUNDOS).toBe(30);
    expect(validateEnv({ ...BASE, WHATSAPP_ESCRIBIENDO_VENCE_SEGUNDOS: '45' }).WHATSAPP_ESCRIBIENDO_VENCE_SEGUNDOS).toBe(45);
  });

  it('no arranca con un vencimiento del "escribiendo…" fuera de rango', () => {
    for (const valor of ['4', '301', '1.5', 'treinta', '-10']) {
      expect(() => validateEnv({ ...BASE, WHATSAPP_ESCRIBIENDO_VENCE_SEGUNDOS: valor })).toThrow(
        /WHATSAPP_ESCRIBIENDO_VENCE_SEGUNDOS/,
      );
    }
  });
});

describe('parsearDuracion', () => {
  it('ignora mayúsculas y espacios', () => {
    expect(parsearDuracion(' 2H ')).toBe(2 * 60 * 60_000);
    expect(parsearDuracion('7 d')).toBe(7 * 24 * 60 * 60_000);
  });
});
