import { API_URL } from '../entorno';
import { expect, test } from './fixtures';
import { crearAgenteVentasPorApi, crearProductoPorApi } from './ventas';

test('el dueño prende Soporte, lo enlaza desde Preguntas y configura un ticket con un dato propio', async ({ page, context, usuarioDev }) => {
  expect(usuarioDev.email).toBeTruthy();
  await crearAgenteVentasPorApi(context.request);
  await crearProductoPorApi(context.request, { codigo: 'MATE-SOP', nombre: 'Mate', precioCentavos: 100_000, stock: 3 });
  const nav = page.getByRole('navigation', { name: 'Navegación principal' });

  // Con uno solo no hay nada que elegir, y no se puede apagar.
  await page.goto('/asistentes');
  await expect(page.getByRole('heading', { name: 'Tus asistentes', level: 1 })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Ventas' })).toBeChecked();
  await expect(nav.getByRole('button', { name: 'Soporte' })).toHaveCount(0);
  await page.getByRole('switch', { name: 'Ventas' }).click();
  await expect(page.getByText('Dejá al menos un asistente prendido.')).toBeVisible();

  await page.getByRole('switch', { name: 'Soporte' }).click();
  await expect(page.getByText('Falta elegir cuándo atiende')).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Tickets' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Ventas' })).toBeChecked();

  // La pregunta filtro.
  await page.getByRole('link', { name: 'Elegir en Preguntas' }).last().click();
  await page.getByRole('button', { name: 'Agregar acá: Al empezar' }).click();
  await page.getByLabel('Qué pregunta', { exact: true }).fill('¿En qué te ayudo?');
  await page.getByLabel('Opción', { exact: true }).fill('Tengo un problema');
  await page.getByLabel('Y después').selectOption({ label: 'Lo atiende otro asistente' });
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Elegí qué asistente atiende en «Tengo un problema».')).toBeVisible();
  await page.getByRole('group', { name: 'Qué asistente' }).getByText('Soporte').click();
  await expect(page.getByText('Lo atiende Soporte')).toBeVisible();
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Preguntas', level: 1 })).toBeVisible();

  await page.goto('/asistentes');
  await expect(page.getByText('Atiende cuando el cliente responde «Tengo un problema»')).toBeVisible();
  await expect(page.getByText('Falta elegir cuándo atiende')).toHaveCount(0);

  // El ticket: un caso común y un dato propio, sin repetidos.
  await page.getByRole('link', { name: 'Configurar tickets' }).click();
  await expect(page.getByRole('heading', { name: 'Tickets', level: 1 })).toBeVisible();
  await expect(page.getByLabel('Cómo se llama')).toHaveValue('Llegó dañado o con fallas');
  await page.getByRole('button', { name: '+ Agregar caso' }).click();
  await page.getByLabel('Si el cliente dice').fill('No enciende');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText(/Completá los casos comunes/)).toBeVisible();
  await page.getByLabel('Le responde').fill('Cargalo una hora y probá de nuevo.');
  const otroDato = page.getByLabel('Pedirle algo más');
  await otroDato.fill('número de PEDIDO');
  await expect(page.getByText('Ya está en la lista.')).toBeVisible();
  await otroDato.fill('Número de serie');
  await otroDato.press('Enter');
  await expect(page.getByRole('button', { name: 'Quitar Número de serie' })).toBeVisible();
  await page.getByText('Te avisa y sigue atendiendo').click();
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Guardado. Soporte ya lo usa.')).toBeVisible();

  const res = await context.request.get(`${API_URL}/soporte/tipos`);
  expect(res.ok(), await res.text()).toBe(true);
  const { tipos } = (await res.json()) as { tipos: Array<Record<string, unknown>> };
  expect(tipos).toHaveLength(5);
  expect(tipos[0]).toMatchObject({
    casos: [{ dice: 'No enciende', responde: 'Cargalo una hora y probá de nuevo.' }],
    otros: ['Número de serie'],
    alCompletar: 'avisar',
  });

  await page.getByRole('button', { name: 'De tus clientes' }).click();
  await expect(page.getByText('No hay tickets abiertos.')).toBeVisible();
});

test('una cuenta de ventas suma el Calendario y carga su horario', async ({ page, context, usuarioDev }) => {
  expect(usuarioDev.email).toBeTruthy();
  await crearAgenteVentasPorApi(context.request);
  await page.goto('/asistentes');
  await page.getByRole('switch', { name: 'Calendario' }).click();
  await expect(page.getByText('Falta cargar las reuniones')).toBeVisible();
  await page.getByRole('link', { name: 'Cargar reuniones' }).click();
  await expect(page.getByRole('heading', { name: 'Tus reuniones' })).toBeVisible();
  await page.getByLabel('Desde').fill('10:00');
  await expect(page.getByLabel('Hasta')).toHaveValue('18:00');
});
