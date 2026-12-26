import { API_URL } from '../entorno';
import { expect, test } from './fixtures';
import { crearAgenteVentasPorApi } from './ventas';

type Rango = { primerDia: string; ultimoDia: string };

test.describe('rendimiento a medida', () => {
  test('el período anterior sin datos no inventa comparación y trae las horas', async ({ context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request);

    // Una cuenta recién creada no tiene chats: el período anterior no tiene datos.
    const res = await context.request.get(`${API_URL}/performance`);
    expect(res.ok(), await res.text()).toBe(true);
    const performance = (await res.json()) as {
      rango: Rango;
      porDia: Array<{ dia: string; chats: number }>;
      porHora: Array<{ hora: number; chats: number }>;
      porDiaYHora: number[][];
      anterior: { rango: Rango; datos: string; conversion: unknown; porDia: unknown };
    };
    expect(performance.porDia).toHaveLength(30);
    expect(performance.porHora).toHaveLength(24);
    expect(performance.porDiaYHora).toHaveLength(7);
    expect(performance.anterior).toMatchObject({ datos: 'sin_datos', conversion: null, porDia: null });

    // Sin nada guardado, la pantalla usa el panel de fábrica.
    const panel = await context.request.get(`${API_URL}/performance/panel`);
    expect(await panel.json()).toEqual({ panel: null });
  });

  test('agrega un gráfico, lo guarda en la cuenta y lo quita desde el modo edición', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request);

    await page.goto('/rendimiento');
    await expect(page.getByRole('heading', { name: 'Rendimiento', level: 1 })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Embudo por etapa' })).toBeVisible();

    await page.getByRole('button', { name: 'Agregar gráfico' }).click();
    const editor = page.getByRole('dialog', { name: 'Agregar gráfico' });
    await editor.getByRole('button', { name: 'Preguntas sin resolver' }).click();
    await editor.getByRole('group', { name: 'Tipo de gráfico' }).getByRole('button', { name: /Tabla/ }).click();
    await editor.getByText('En vivo · hoy').click();
    await editor.getByRole('button', { name: 'Agregar al panel' }).click();
    await expect(editor).toBeHidden();
    await expect(page.getByRole('region', { name: 'Preguntas sin resolver' })).toBeVisible();

    // Quedó guardado en la cuenta: sigue después de recargar.
    await page.reload();
    const tarjeta = page.getByRole('region', { name: 'Preguntas sin resolver' });
    await expect(tarjeta).toBeVisible();
    await expect(tarjeta.getByText('En vivo')).toBeVisible();

    await page.getByRole('button', { name: 'Editar panel' }).click();
    await page.getByRole('button', { name: 'Quitar: Preguntas sin resolver' }).click();
    await page.getByRole('button', { name: 'Guardar diseño' }).click();
    await expect(page.getByRole('region', { name: 'Preguntas sin resolver' })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('region', { name: 'Embudo por etapa' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Preguntas sin resolver' })).toHaveCount(0);
  });

  test('con Soporte prendido, los tickets tienen su vista, y se suma a un panel ya armado', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request);
    const prendido = await context.request.put(`${API_URL}/agents/me/asistentes`, { data: { asistentes: ['ventas', 'soporte'], porDefecto: 'ventas' } });
    expect(prendido.ok(), await prendido.text()).toBe(true);

    // De fábrica viene sola.
    await page.goto('/rendimiento');
    await page.getByLabel('Vista').selectOption({ label: 'Soporte' });
    const problemas = page.getByRole('region', { name: 'Problemas más comunes' });
    await expect(problemas.getByText('Todavía no hay tickets en este período.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Productos con más problemas' })).toBeVisible();
    // Está dos veces: el promedio y su evolución.
    await expect(page.getByRole('region', { name: 'Tiempo de resolución' })).toHaveCount(2);
    const preguntas = page.getByRole('region', { name: 'Qué le preguntan a Soporte' });
    await expect(preguntas.getByText('Todavía no hay chats de Soporte en este período.')).toBeVisible();

    // Un panel guardado antes de prender Soporte.
    const viejo = { activa: 'v1', vistas: [{ id: 'v1', nombre: 'Lo mío', tarjetas: [] }] };
    const guardado = await context.request.put(`${API_URL}/performance/panel`, { data: viejo });
    expect(guardado.ok(), await guardado.text()).toBe(true);
    await page.reload();
    await page.getByRole('button', { name: 'Sumar vista de Soporte' }).click();
    await expect(problemas).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sumar vista de Soporte' })).toHaveCount(0);
    await page.reload();
    await expect(problemas).toBeVisible();
  });
});
