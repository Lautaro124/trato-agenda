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
    await expect(page.getByRole('button', { name: 'Ir a mi agenda' })).toBeVisible();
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
