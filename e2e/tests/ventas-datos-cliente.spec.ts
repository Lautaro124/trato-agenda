import type { APIRequestContext } from '@playwright/test';
import { API_URL } from '../entorno';
import { agenteActual, esperarRuta, expect, sufijo, test, visible } from './fixtures';
import { botonContinuar, elegirAsistente, pasarHorarioAtencion } from './onboarding';
import { crearAgenteVentasPorApi, crearProductoPorApi } from './ventas';

/** El chat de prueba por API, para los tests que no prueban la pantalla del chat. */
async function decirle(request: APIRequestContext, message: string): Promise<string> {
  const res = await request.post(`${API_URL}/conversation/test`, { data: { message } });
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { reply: string }).reply;
}

type DatosGuardados = {
  identificadorCliente: string;
  haceEnvios: boolean;
  datosCliente: Array<{ tipo: string; etiqueta: string; obligatorio: boolean }>;
};

test.describe('datos que el asistente de ventas le pide al cliente', () => {
  test('se eligen en el onboarding y se editan después en Cuenta', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await page.goto('/contanos');
    await elegirAsistente(page, 'ventas');
    await visible(page.getByLabel('¿Cómo se llama tu negocio?')).fill(`Mates E2E ${sufijo()}`);
    await botonContinuar(page).click();
    // "Tu local": sin local, todo pedido va con envío.
    await expect(visible(page.getByRole('radio', { name: 'No, vendo sólo online' }))).toHaveAttribute('aria-checked', 'true');
    await botonContinuar(page).click();

    // Sin envíos no aparecen los datos de dirección.
    await expect(visible(page.getByText('No le pide dirección'))).toBeVisible();
    await expect(page.getByRole('button', { name: 'Código postal', exact: true })).toHaveCount(0);
    await page.getByRole('radio', { name: 'Nombre y apellido', exact: true }).click();
    // Con envíos vienen marcados código postal y dirección (obligatorios) y la provincia (opcional).
    await page.getByRole('radio', { name: 'Sí, hago envíos' }).click();
    await expect(page.getByRole('button', { name: 'Código postal', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Provincia obligatorio' })).toHaveAttribute('aria-pressed', 'false');
    await page.getByLabel('Nuevo dato del cliente').fill('Entre calles');
    await page.getByRole('button', { name: 'Agregar', exact: true }).click();
    // La vista previa muestra cómo los pide (sin retiro, no pregunta envío o retiro).
    await expect(visible(page.getByText('Para el pedido pasame: código postal, dirección, provincia, entre calles.'))).toBeVisible();
    await expect(page.getByText('¿Te lo envío o lo retirás?', { exact: false })).toHaveCount(0);
    await botonContinuar(page).click();

    // Cobro sin link: se deja en "coordinar por el chat".
    await botonContinuar(page).click();
    await pasarHorarioAtencion(page);
    await visible(page.getByLabel('Nombre del asistente')).fill('Sol');
    await page.getByRole('button', { name: 'Vincular WhatsApp' }).click();
    await esperarRuta(page, '/listo');

    const agente = (await agenteActual(context.request)) as unknown as DatosGuardados;
    expect(agente.haceEnvios).toBe(true);
    expect(agente.identificadorCliente).toBe('nombreCompleto');
    expect(agente.datosCliente).toEqual([
      { tipo: 'codigoPostal', etiqueta: 'Código postal', obligatorio: true },
      { tipo: 'direccion', etiqueta: 'Dirección', obligatorio: true },
      { tipo: 'provincia', etiqueta: 'Provincia', obligatorio: false },
      { tipo: 'personalizado', etiqueta: 'Entre calles', obligatorio: true },
    ]);

    // En Cuenta: quita "Entre calles" y deja de hacer envíos (los datos de dirección dejan de pedirse).
    await page.goto('/cuenta');
    const seccion = page.getByRole('region', { name: 'Datos que pide tu asistente' });
    await seccion.getByRole('button', { name: 'Quitar Entre calles' }).click();
    await seccion.getByRole('radio', { name: 'No hago envíos' }).click();
    await seccion.getByRole('button', { name: 'Guardar datos' }).click();
    await expect(seccion.getByText('Listo: tu asistente ya pide estos datos.')).toBeVisible();

    const editado = (await agenteActual(context.request)) as unknown as DatosGuardados;
    expect(editado.haceEnvios).toBe(false);
    expect(editado.datosCliente).toEqual([]);
    expect(editado.identificadorCliente).toBe('nombreCompleto');
  });

  test('con envío, el pedido guarda los datos y el dueño los ve en Ventas', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request, {
      // Con retiro en el local, el cliente elige entre envío y retiro.
      local: { tieneLocal: true, horarios: [], retiroEnLocal: true },
      haceEnvios: true,
      datosCliente: [
        { tipo: 'codigoPostal', obligatorio: true },
        { tipo: 'personalizado', etiqueta: 'Entre calles', obligatorio: false },
      ],
    });
    await crearProductoPorApi(context.request, { codigo: 'MATE-DC', nombre: 'Mate imperial', precioCentavos: 900_000, stock: 3 });

    await decirle(context.request, '¿tenés mate imperial?');
    // Sin decir si es envío o retiro, no hay pedido.
    expect(await decirle(context.request, 'quiero 1, soy Ana')).toContain('si lo quiere con envío o si lo retira');
    // Con envío pero sin el código postal (obligatorio), tampoco.
    expect(await decirle(context.request, 'quiero 1, soy Ana con envío')).toContain('faltan "Código postal"');
    expect(
      await decirle(context.request, 'quiero 1, soy Ana con envío; Código postal: 1414; Entre calles: Thames y Uriarte'),
    ).toContain('Pedido creado para "Ana"');

    await page.goto('/ventas');
    await page.getByLabel('Incluir pedidos del chat de prueba').check();
    await page.getByRole('list', { name: 'Ventas' }).getByRole('button', { name: /Ana/ }).click();
    const detalle = page.getByRole('dialog');
    await expect(detalle.getByText('Con envío')).toBeVisible();
    await expect(detalle.getByText('1414')).toBeVisible();
    await expect(detalle.getByText('Thames y Uriarte')).toBeVisible();
  });
});
