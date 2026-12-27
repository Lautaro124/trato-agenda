import type { Page } from '@playwright/test';
import { expect, hablarConAgente, test } from './fixtures';
import { crearAgenteVentasPorApi } from './ventas';

/** El radio del pincel está oculto detrás de su tarjeta: se elige tocando la tarjeta, como lo hace una persona. */
async function elegirPincel(page: Page, nombre: RegExp) {
  await page.locator('label').filter({ has: page.getByRole('radio', { name: nombre }) }).click();
}

test.describe('cobertura de servicios', () => {
  test('el dueño marca barrios, los guarda y el asistente responde con lo marcado', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request, { rubro: 'servicios' });

    await page.goto('/inicio');
    await page.getByRole('link', { name: 'Cobertura' }).first().click();
    await expect(page.getByRole('heading', { name: 'Cobertura', level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Guardar cambios' }).first()).toBeDisabled();

    // Con «Atiendo acá» (el pincel por defecto) cada toque marca el barrio; un segundo toque lo desmarca.
    await page.getByRole('button', { name: 'Palermo: sin marcar' }).click();
    await page.getByRole('button', { name: 'Belgrano: sin marcar' }).click();
    await page.getByRole('button', { name: 'Belgrano: atendés' }).click();
    await expect(page.getByRole('button', { name: 'Belgrano: sin marcar' })).toBeVisible();

    await elegirPincel(page, /^Próximamente/);
    await page.getByRole('button', { name: 'Caballito: sin marcar' }).click();
    await page.getByLabel('Desde cuándo (opcional)').fill('marzo');

    await elegirPincel(page, /^No llego/);
    await page.getByRole('button', { name: 'Villa Lugano: sin marcar' }).click();

    await page.getByRole('button', { name: 'Guardar cambios' }).filter({ visible: true }).click();
    await expect(page.getByText('Guardamos tu cobertura.')).toBeVisible();

    await page.reload();
    await expect(page.getByRole('button', { name: 'Palermo: atendés' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Caballito: próximamente' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Villa Lugano: no llegás' })).toBeVisible();
    await expect(page.getByLabel('Desde cuándo (opcional)')).toHaveValue('marzo');

    // La respuesta sale del resolvedor, no del modelo: el stub repite lo que le devuelve consultar_cobertura.
    expect((await hablarConAgente(context.request, '¿Llegan a Palermo?')).reply).toContain('presta servicios en Palermo');
    expect((await hablarConAgente(context.request, '¿Trabajan a Caballito?')).reply).toContain('(desde marzo)');
    expect((await hablarConAgente(context.request, '¿Atienden a Villa Lugano?')).reply).toContain('no presta servicios en Villa Lugano');
  });

  test('en el celular se desliza el mapa y se guarda desde la barra de abajo @movil', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request, { rubro: 'servicios' });

    await page.goto('/cobertura');
    await expect(page.getByText('Deslizá el mapa para ver los barrios del este.')).toBeVisible();
    // Puerto Madero está al este, fuera de la pantalla: el clic lo trae a la vista.
    await page.getByRole('button', { name: 'Puerto Madero: sin marcar' }).click();

    const barra = page.getByText('Cambios sin guardar', { exact: true }).locator('..');
    await barra.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Guardamos tu cobertura.')).toBeVisible();
    await expect(page.getByText('Cambios sin guardar', { exact: true })).toBeHidden();

    await page.reload();
    await expect(page.getByRole('button', { name: 'Puerto Madero: atendés' })).toBeAttached();
  });

  test('una cuenta que vende productos no ve la cobertura', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request);

    await page.goto('/cobertura');
    await page.waitForURL('**/inicio');
    await expect(page.getByRole('link', { name: 'Cobertura' })).toHaveCount(0);
  });
});
