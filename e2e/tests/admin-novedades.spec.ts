import { API_URL } from '../entorno';
import { emailUnico, esperarRuta, expect, loginDev, test } from './fixtures';

/** El único admin del stack (ADMIN_EMAILS en docker-compose.e2e.yml). */
const ADMIN = 'admin-novedades@trato.local';

/** PNG de 1×1: alcanza para probar la subida de una captura. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test.describe('panel de novedades', () => {
  test('quien no es admin no ve el panel ni la API', async ({ page }) => {
    await loginDev(page.context().request, emailUnico());

    expect((await page.context().request.get(`${API_URL}/admin/novedades`)).status()).toBe(404);
    await page.goto('/admin/novedades');
    await expect(page.getByRole('heading', { name: 'No encontramos esta página' })).toBeVisible();
  });

  test('arma una edición con captura, se manda la prueba, la envía y cancela', async ({ page }) => {
    const asunto = `Novedades E2E ${Date.now()}`;
    await loginDev(page.context().request, ADMIN);

    await page.goto('/admin/novedades');
    await page.getByRole('button', { name: 'Nueva edición' }).click();
    await page.waitForURL(/\/admin\/novedades\/[a-z0-9]+$/);

    await page.getByLabel('Asunto').fill(asunto);
    await page.getByLabel('Resumen').fill('Etiquetas en tus chats');
    await page.getByLabel('Título', { exact: true }).fill('Etiquetas en tus chats');
    await page.getByLabel('Introducción').fill('Subimos una versión nueva.');
    await page.getByRole('button', { name: 'Agregar novedad' }).click();

    const novedad = page.getByRole('group', { name: 'Novedad 1' });
    await novedad.getByLabel('Título').fill('Etiquetas');
    await novedad.getByLabel('Descripción').fill('Ahora podés etiquetar cada chat.');
    await novedad.getByLabel('Subir captura').setInputFiles({ name: 'captura.png', mimeType: 'image/png', buffer: PNG });
    await novedad.getByLabel('Texto de la captura').fill('Chats con etiquetas');

    // La vista previa se arma en la API con la plantilla real.
    const previa = page.frameLocator('iframe[title="Vista previa del email"]');
    await expect(previa.getByText('Ahora podés etiquetar cada chat.')).toBeVisible();
    await expect(previa.getByRole('img', { name: 'Chats con etiquetas' })).toBeVisible();

    await page.getByRole('button', { name: 'Mandarme una prueba' }).click();
    await expect(page.getByText('Te mandamos la prueba a tu email.')).toBeVisible();
    await expect
      .poll(async () => {
        const res = await page.context().request.get(`${API_URL}/auth/dev/ultimo-email?para=${encodeURIComponent(ADMIN)}`);
        return ((await res.json()) as { asunto: string | null }).asunto;
      })
      .toBe(`[Prueba] ${asunto}`);

    await page.getByRole('button', { name: 'Enviar a todos' }).click();
    await page.getByRole('button', { name: 'Sí, mandar a todos' }).click();
    await expect(page.getByText('Enviando', { exact: true })).toBeVisible();
    // Ya no se edita: los campos quedan deshabilitados.
    await expect(page.getByLabel('Asunto')).toBeDisabled();

    await page.getByRole('button', { name: 'Cancelar envío' }).click();
    await page.getByRole('button', { name: 'Sí, cancelar' }).click();
    await expect(page.getByText('Cancelada', { exact: true })).toBeVisible();

    await page.getByRole('link', { name: '← Ediciones' }).click();
    await esperarRuta(page, '/admin/novedades');
    await expect(page.getByRole('link', { name: asunto })).toBeVisible();
  });

  test('el editor se usa en el celular @movil', async ({ page }) => {
    await loginDev(page.context().request, ADMIN);
    await page.goto('/admin/novedades');
    await page.getByRole('button', { name: 'Nueva edición' }).click();
    await page.waitForURL(/\/admin\/novedades\/[a-z0-9]+$/);

    await page.getByLabel('Asunto').fill('Desde el celular');
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await expect(page.getByText('Cambios sin guardar')).toBeHidden();
    await expect(page.locator('iframe[title="Vista previa del email"]')).toBeVisible();

    await page.getByRole('button', { name: 'Borrar' }).click();
    await page.getByRole('button', { name: 'Sí, borrar' }).click();
    await esperarRuta(page, '/admin/novedades');
  });
});
