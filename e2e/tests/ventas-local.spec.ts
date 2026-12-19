import { API_URL } from '../entorno';
import { expect, hablarConAgente, test } from './fixtures';
import { crearAgenteVentasPorApi } from './ventas';

test.describe('local a la calle de un comercio', () => {
  test('lo carga en /cuenta y el asistente contesta dónde queda y si se retira', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request);

    await page.goto('/cuenta');
    const seccion = page.getByRole('region', { name: 'Tu local' });
    await seccion.getByRole('radio', { name: 'Sí, tengo local' }).click();
    await seccion.getByLabel('Dirección').fill('Belgrano 100, Rosario');
    await seccion.getByLabel('Link de Google Maps').fill('http://maps.example.com');
    await expect(seccion.getByText('Pegá el link completo, que empiece con https://')).toBeVisible();
    await expect(seccion.getByRole('button', { name: 'Guardar local' })).toBeDisabled();
    await seccion.getByLabel('Link de Google Maps').fill('https://maps.app.goo.gl/abc');

    // Los horarios arrancan en la versión simple: un horario igual para los días que abre.
    await expect(seccion.getByLabel('Abre', { exact: true })).toHaveValue('09:00');
    await seccion.getByRole('button', { name: 'Poner horarios distintos según el día' }).click();
    // Un horario que cierra antes de abrir no se puede guardar.
    await seccion.getByLabel('Lunes: cierra').selectOption('08:00');
    await expect(seccion.getByText('Tiene que cerrar después de abrir.')).toBeVisible();
    await seccion.getByLabel('Lunes: cierra').selectOption('18:00');

    await seccion.getByRole('checkbox', { name: 'Se pueden retirar las compras en el local' }).check();
    await seccion.getByRole('button', { name: 'Guardar local' }).click();
    await expect(seccion.getByRole('status')).toHaveText('Listo: tu asistente ya usa estos datos del local.');

    await page.reload();
    await expect(page.getByRole('region', { name: 'Tu local' }).getByLabel('Dirección')).toHaveValue('Belgrano 100, Rosario');

    expect((await hablarConAgente(context.request, '¿Dónde queda el local? ¿Puedo retirar ahí?')).reply).toContain(
      'Estamos en Belgrano 100, Rosario. Podés retirar tu compra ahí.',
    );
  });

  test('carga cómo llegar y los otros canales, con o sin local', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request);

    await page.goto('/cuenta');
    const seccion = page.getByRole('region', { name: 'Tu local' });
    await seccion.getByRole('radio', { name: 'No, vendo sólo online' }).click();
    await seccion.getByLabel('Página web').fill('http://mates.example.com');
    await expect(seccion.getByText('Pegá la dirección completa, que empiece con https://')).toBeVisible();
    await expect(seccion.getByRole('button', { name: 'Guardar local' })).toBeDisabled();
    await seccion.getByLabel('Página web').fill('https://mates.example.com');
    await seccion.getByLabel('Instagram').fill('@mates.del_sur');
    await seccion.getByLabel('Teléfono del local').fill('011 4555-1234');
    await seccion.getByLabel('Email de contacto').fill('hola@mates.example.com');
    await seccion.getByRole('button', { name: 'Guardar local' }).click();
    await expect(seccion.getByRole('status')).toHaveText('Listo: tu asistente ya usa estos datos del local.');

    let agente = await (await context.request.get(`${API_URL}/agents/me`)).json();
    expect(agente.local).toMatchObject({
      tieneLocal: false,
      contacto: {
        web: 'https://mates.example.com',
        instagram: 'mates.del_sur',
        telefono: '011 4555-1234',
        email: 'hola@mates.example.com',
      },
    });

    await page.reload();
    await expect(seccion.getByLabel('Instagram')).toHaveValue('@mates.del_sur');
    await seccion.getByRole('radio', { name: 'Sí, tengo local' }).click();
    await seccion.getByLabel('Dirección').fill('Belgrano 100, Rosario');
    await seccion.getByLabel('Cómo llegar').fill('Entre Mitre y Perón, timbre B');
    await seccion.getByRole('button', { name: 'Guardar local' }).click();
    await expect(seccion.getByRole('status')).toHaveText('Listo: tu asistente ya usa estos datos del local.');
    agente = await (await context.request.get(`${API_URL}/agents/me`)).json();
    expect(agente.local).toMatchObject({ tieneLocal: true, comoLlegar: 'Entre Mitre y Perón, timbre B' });
    expect(agente.local.contacto.instagram).toBe('mates.del_sur');
  });

  test('sin local, el asistente lo dice claro', async ({ context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request, { local: { tieneLocal: false } });

    expect((await hablarConAgente(context.request, '¿cuál es la dirección del local?')).reply).toContain(
      'No tenemos local a la calle: vendemos sólo por acá.',
    );
  });
});
