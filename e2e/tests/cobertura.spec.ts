import type { Page } from '@playwright/test';
import { expect, hablarConAgente, test } from './fixtures';
import { crearAgenteVentasPorApi } from './ventas';

/** El radio del pincel está oculto detrás de su tarjeta: se elige tocando la tarjeta, como lo hace una persona. */
async function elegirPincel(page: Page, nombre: RegExp) {
  await page.locator('label').filter({ has: page.getByRole('radio', { name: nombre }) }).click();
}

/**
 * Cada lugar de la provincia elegida también es un botón de la lista de al
 * lado del mapa (el mapa es un canvas): se marca desde ahí, como con el teclado.
 */
async function tocarBarrio(page: Page, nombre: string) {
  await page.getByRole('button', { name: nombre, exact: true }).press('Enter');
}

/**
 * Una cuenta nueva arranca en todo el país: se elige la provincia y se espera
 * su detalle (el interruptor de «toda la provincia»), que aparece al tomarla.
 */
async function elegirProvincia(page: Page, id: string) {
  const provincia = page.getByRole('combobox', { name: 'Provincia', exact: true });
  await expect(async () => {
    await provincia.selectOption(id);
    await expect(page.getByRole('button', { name: /^Toda la (Ciudad|provincia de .+): / })).toBeVisible({ timeout: 2000 });
  }).toPass();
}

test.describe('cobertura de servicios', () => {
  test('el dueño marca barrios, los guarda y el asistente responde con lo marcado', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request, { rubro: 'servicios' });

    await page.goto('/inicio');
    await page.getByRole('link', { name: 'Cobertura' }).first().click();
    await expect(page.getByRole('heading', { name: 'Cobertura', level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Guardar cambios' }).first()).toBeDisabled();
    await elegirProvincia(page, '02');

    // Con «Atiendo acá» (el pincel por defecto) cada toque marca el barrio; un segundo toque lo desmarca.
    await tocarBarrio(page, 'Palermo: sin marcar');
    await tocarBarrio(page, 'Belgrano: sin marcar');
    await tocarBarrio(page, 'Belgrano: atendés');
    await expect(page.getByRole('button', { name: 'Belgrano: sin marcar' })).toBeVisible();

    await elegirPincel(page, /^Próximamente/);
    await tocarBarrio(page, 'Caballito: sin marcar');
    await page.getByLabel('Desde cuándo (opcional)').fill('marzo');

    await elegirPincel(page, /^No llego/);
    await tocarBarrio(page, 'Villa Lugano: sin marcar');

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
    // Sin zonas dibujadas, la dirección igual se ubica y responde el barrio donde cae; un nombre informal es su barrio oficial.
    expect((await hablarConAgente(context.request, '¿Llegan a Santa Fe 3800?')).reply).toContain('presta servicios en Palermo');
    expect((await hablarConAgente(context.request, '¿Llegan a Palermo Soho?')).reply).toContain('presta servicios en Palermo');
  });

  test('en el celular se marca desde la lista y se guarda desde la barra de abajo @movil', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request, { rubro: 'servicios' });

    await page.goto('/cobertura');
    await elegirProvincia(page, '02');
    await tocarBarrio(page, 'Puerto Madero: sin marcar');

    const barra = page.getByText('Cambios sin guardar', { exact: true }).locator('..');
    await barra.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Guardamos tu cobertura.')).toBeVisible();
    await expect(page.getByText('Cambios sin guardar', { exact: true })).toBeHidden();

    await page.reload();
    await expect(page.getByRole('button', { name: 'Puerto Madero: atendés' })).toBeAttached();
  });

  test('el dueño fija un radio desde su base y el asistente pide la dirección en ese barrio', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request, { rubro: 'servicios' });

    await page.goto('/cobertura');
    await elegirProvincia(page, '02');
    await tocarBarrio(page, 'Belgrano: sin marcar');

    // Un radio «No llego» de 1 km alrededor de Av. Cabildo 2000: el resto de Belgrano sigue atendido.
    await elegirPincel(page, /^No llego/);
    await page.getByRole('button', { name: 'Radio desde un punto' }).click();
    await expect(page.getByText('Paso 1 de 2.')).toBeVisible();
    await page.getByLabel('Dirección de tu base').fill('Av. Cabildo 2000');
    await page.getByRole('button', { name: 'Ubicar' }).click();
    await expect(page.getByText('Paso 2 de 2.')).toBeVisible();
    await page.getByRole('button', { name: '1 km' }).click();
    await page.getByRole('button', { name: 'Listo, dejarlo fijo' }).click();
    await expect(page.getByText('Radio de 1 km desde Av. Cabildo 2000')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Radio desde un punto' })).toHaveAttribute('aria-pressed', 'false');

    await page.getByRole('button', { name: 'Guardar cambios' }).filter({ visible: true }).click();
    await expect(page.getByText('Guardamos tu cobertura.')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Radio de 1 km desde Av. Cabildo 2000')).toBeVisible();

    // Con el barrio solo no alcanza: pide la dirección. Con la dirección, manda el radio.
    expect((await hablarConAgente(context.request, '¿Llegan a Belgrano?')).reply).toContain('la respuesta depende de la cuadra');
    expect((await hablarConAgente(context.request, '¿Llegan a Cabildo 2000?')).reply).toContain('no presta servicios en Belgrano');
    expect((await hablarConAgente(context.request, '¿Llegan a Libertador 6000?')).reply).toContain('presta servicios en Belgrano');
  });

  test('el dueño marca un partido entero en otra provincia y el asistente lo reconoce', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request, { rubro: 'servicios' });

    await page.goto('/cobertura');
    await elegirProvincia(page, '06');
    await page.getByLabel('Buscar un partido o una localidad de Buenos Aires').fill('tres de febrero');
    await tocarBarrio(page, 'Partido Tres de Febrero: sin marcar');
    await expect(page.getByRole('button', { name: 'Partido Tres de Febrero: atendés' })).toBeVisible();

    // Una localidad del partido con otra respuesta: el partido queda «en parte».
    await elegirPincel(page, /^No llego/);
    await page.getByRole('button', { name: 'Ver las localidades de Tres de Febrero' }).click();
    await tocarBarrio(page, 'Villa Bosch: atendés');
    await expect(page.getByRole('button', { name: 'Partido Tres de Febrero: en parte' })).toBeVisible();

    await page.getByRole('button', { name: 'Guardar cambios' }).filter({ visible: true }).click();
    await expect(page.getByText('Guardamos tu cobertura.')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('combobox', { name: 'Provincia', exact: true })).toHaveValue('06');

    expect((await hablarConAgente(context.request, '¿Llegan a Ciudadela?')).reply).toContain('presta servicios en Ciudadela');
    expect((await hablarConAgente(context.request, '¿Atienden a Villa Bosch?')).reply).toContain('no presta servicios en Villa Bosch');
  });

  test('una cuenta que vende productos no ve la cobertura', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request);

    await page.goto('/cobertura');
    await page.waitForURL('**/inicio');
    await expect(page.getByRole('link', { name: 'Cobertura' })).toHaveCount(0);
  });
});
