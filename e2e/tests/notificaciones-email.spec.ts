import { API_URL } from '../entorno';
import { expect, test } from './fixtures';
import { crearAgenteVentasPorApi } from './ventas';

test.describe('avisos por email en Configuración', () => {
  test('el dueño elige qué avisos recibe y queda guardado', async ({ page, context, usuarioDev }) => {
    await crearAgenteVentasPorApi(context.request);
    await page.goto('/cuenta');
    const seccion = page.getByRole('region', { name: 'Avisos por email' });
    await expect(seccion.getByText(usuarioDev.email)).toBeVisible();
    await expect(seccion.getByRole('switch', { name: 'Ventas' })).toBeChecked();
    await expect(seccion.getByRole('switch', { name: 'Clientes que te esperan' })).toBeChecked();
    await expect(seccion.getByRole('switch', { name: 'Stock y cuenta' })).not.toBeChecked();

    await seccion.getByRole('switch', { name: 'Ventas' }).uncheck();
    await expect(seccion.getByRole('status')).toHaveText('Guardado');

    await page.reload();
    await expect(seccion.getByRole('switch', { name: 'Ventas' })).not.toBeChecked();
    await expect(seccion.getByRole('switch', { name: 'Clientes que te esperan' })).toBeChecked();

    const res = await context.request.put(`${API_URL}/notificaciones/email`, { data: { ventas: null } });
    expect(res.status()).toBe(400);
  });
});
