import type { Page } from '@playwright/test';
import { API_URL } from '../entorno';
import {
  crearAgentePorApi,
  emailUnico,
  esperarRuta,
  expect,
  loginDev,
  ponerPassword,
  sufijo,
  telefonoUnico,
  test,
} from './fixtures';
import { completarWizard, perfilProduccion } from './onboarding';

test.describe('después de generar: /listo y /vincular', () => {
  test('una cuenta nueva va de /listo a conectar WhatsApp Business, sin QR', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgentePorApi(context.request);

    await page.goto('/listo');
    await expect(page.getByText('Prueba activa')).toBeVisible();
    await page.getByRole('button', { name: 'Vincular WhatsApp y empezar' }).click();
    await esperarRuta(page, '/vincular/oficial');

    await expect(page.getByRole('heading', { name: 'Conectá WhatsApp Business' })).toBeVisible();
    await expect(page.getByText('Dispositivos vinculados')).toHaveCount(0);
  });

  test('una cuenta que ya escaneó el QR no vuelve a vincular: va a la agenda o a los planes', async ({ page, context }) => {
    // Con teléfono, el usuario dev imita un alta hecha sólo con WhatsApp.
    await loginDev(context.request, emailUnico(), telefonoUnico());
    await ponerPassword(context.request, 'mi-clave-segura');

    await page.goto('/contanos');
    await completarWizard(page, perfilProduccion(sufijo()));
    await expect(page.getByRole('button', { name: 'Vincular WhatsApp' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Crear mi asistente' }).click();
    await esperarRuta(page, '/listo');

    await expect(page.getByText('Prueba activa')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Vincular WhatsApp y empezar' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Ir al inicio' })).toBeVisible();
    await page.getByRole('button', { name: 'Ver planes' }).click();
    await esperarRuta(page, '/plan');
  });
});

test.describe('/vincular: sólo la API oficial', () => {
  test('una cuenta de antes de la API oficial también conecta WhatsApp Business, sin QR ni código', async ({ page, context }) => {
    // Con teléfono, el usuario dev imita una cuenta de antes de la API oficial.
    await loginDev(context.request, emailUnico(), telefonoUnico());
    await ponerPassword(context.request, 'mi-clave-segura');
    await crearAgentePorApi(context.request);

    await page.goto('/vincular');
    await esperarRuta(page, '/vincular/oficial');
    await expect(page.getByRole('heading', { name: 'Conectá WhatsApp Business' })).toBeVisible();
    await expect(page.getByText('Dispositivos vinculados')).toHaveCount(0);
  });

  test('la API ya no vincula por QR ni por código', async ({ context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();

    expect((await context.request.post(`${API_URL}/whatsapp/link/start`)).status()).toBe(404);
    expect((await context.request.post(`${API_URL}/whatsapp/link/codigo`, { data: { telefono: '5491122334455' } })).status()).toBe(404);
  });
});

/** Reemplaza el SDK de Meta: `FB.login` guarda sus opciones y contesta como Embedded Signup v5. */
async function simularMeta(page: Page, enLaApp: boolean) {
  await page.route(`${API_URL}/whatsapp/cloud/config`, (route) =>
    route.fulfill({ json: { disponible: true, appId: '1', configId: '2', graphVersion: 'v27.0' } }),
  );
  const mensaje = JSON.stringify({
    type: 'WA_EMBEDDED_SIGNUP',
    event: enLaApp ? 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING' : 'FINISH',
    data: { phone_number_id: '222', messaging_account_ids: ['111'], primary_waac_ids: [], is_on_biz_app: enLaApp },
  });
  await page.route('https://connect.facebook.net/**', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      headers: { 'access-control-allow-origin': '*' },
      body: `window.FB = {
        init() {},
        login(callback, opciones) {
          window.opcionesDeMeta = opciones;
          window.dispatchEvent(new MessageEvent('message', { origin: 'https://www.facebook.com', data: ${JSON.stringify(mensaje)} }));
          callback({ authResponse: { code: 'codigo-de-meta' } });
        },
      };
      window.fbAsyncInit();`,
    }),
  );
  const altas: unknown[] = [];
  await page.route(`${API_URL}/whatsapp/cloud/alta`, (route) => {
    altas.push(route.request().postDataJSON());
    return route.fulfill({ json: { linked: true, phoneNumber: '5491122334455' } });
  });
  return altas;
}

test.describe('/vincular/oficial: Embedded Signup v5', () => {
  test('un número con la app WhatsApp Business se conecta sin elegir nada ni pedir PIN', async ({ page, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    const altas = await simularMeta(page, true);

    await page.goto('/vincular/oficial');
    await expect(page.getByRole('radio')).toHaveCount(0);
    await page.getByRole('button', { name: 'Continuar con Facebook' }).click();

    await expect(page.getByRole('button', { name: /desvincular/i })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { opcionesDeMeta: { extras: unknown } }).opcionesDeMeta.extras)).toEqual({
      version: 'v5',
    });
    expect(altas).toEqual([{ codigo: 'codigo-de-meta', wabaId: '111', phoneNumberId: '222', coexistencia: true }]);
  });

  test('un número sin la app pide el PIN recién después de Meta', async ({ page, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    const altas = await simularMeta(page, false);

    await page.goto('/vincular/oficial');
    await page.getByRole('button', { name: 'Continuar con Facebook' }).click();

    const terminar = page.getByRole('button', { name: 'Terminar de conectar' });
    await expect(terminar).toBeDisabled();
    expect(altas).toEqual([]);
    await page.getByLabel('PIN de 6 dígitos').fill('123456');
    await terminar.click();

    await expect(page.getByRole('button', { name: /desvincular/i })).toBeVisible();
    expect(altas).toEqual([
      { codigo: 'codigo-de-meta', wabaId: '111', phoneNumberId: '222', coexistencia: false, pin: '123456' },
    ]);
  });
});
