import { API_URL } from '../entorno';
import { expect, test } from './fixtures';
import { crearAgenteVentasPorApi, crearProductoPorApi } from './ventas';

type PreguntaGuardada = {
  id: string;
  texto: string;
  tipo: 'opciones' | 'texto';
  momento: 'inicio' | 'producto' | 'pedido' | 'cierre';
  obligatoria: boolean;
  alcance: 'global' | 'producto';
  productos: string[];
  dependeDe: { preguntaId: string; siRespuestas: string[] } | null;
  opciones: Array<{ id: string; texto: string; soloSi: string[]; reaccion: unknown }>;
  otra: { etiqueta: string } | null;
  ayuda: string | null;
};

test.describe('preguntas del pedido (LAU-100)', () => {
  test('el dueño arma una pregunta por producto con colores según la tela y una global de texto libre', async ({
    page,
    context,
    usuarioDev,
  }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request);
    const sillon = await crearProductoPorApi(context.request, { codigo: 'SILLON-E2E', nombre: 'Sillón Nube', precioCentavos: 100_000, stock: 3 });

    await page.goto('/preguntas');
    await expect(page.getByRole('heading', { name: 'Preguntas', level: 1 })).toBeVisible();
    const guardar = async () => {
      await page.getByRole('button', { name: 'Guardar', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Preguntas', level: 1 })).toBeVisible();
    };
    const opcion = page.getByLabel('Opción', { exact: true });

    // Tela: sólo para el sillón, con dos opciones. Lino contesta un texto fijo y pasa la charla.
    await page.getByRole('button', { name: 'Nueva pregunta' }).click();
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByText('Escribí qué le pregunta el asistente.')).toBeVisible();
    await page.getByLabel('Qué pregunta', { exact: true }).fill('¿Qué tela querés?');
    await page.getByText('Más ajustes').click();
    await page.getByText('Sólo con algunos').click();
    await page.getByLabel('Agregar producto').fill('nube');
    await page.getByRole('button', { name: '+ Sillón Nube' }).click();
    await expect(page.getByRole('list', { name: 'Productos elegidos' }).getByText('Sillón Nube')).toBeVisible();
    await opcion.fill('Lino');
    await page.getByText('Un texto fijo').click();
    await page.getByLabel('Texto, tal cual le llega').fill('El lino lo ve un vendedor.');
    await page.getByLabel('Y después').selectOption({ label: 'Te pasa la charla a vos' });
    await expect(page.getByText('Texto fijo y te pasa la charla')).toBeVisible();
    await opcion.press('Enter');
    await opcion.fill('Pana');
    await page.getByText('Lo escribe el asistente').click();
    await page.getByRole('button', { name: 'Contarle ventajas' }).click();
    await guardar();

    // Color: depende de la tela; Lino ofrece Verde y Rojo, Pana sólo Gris; acepta un pedido especial.
    await page.getByRole('button', { name: 'Agregar acá: Al armar el pedido' }).click();
    await page.getByLabel('Qué pregunta', { exact: true }).fill('¿Qué color querés?');
    await page.getByText('Más ajustes').click();
    await page.getByLabel('Depende de otra pregunta').selectOption({ label: '¿Qué tela querés?' });
    await expect(page.getByText('En los mismos que «¿Qué tela querés?».')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Lino', pressed: true })).toBeVisible();
    for (const color of ['Verde', 'Rojo']) {
      await page.getByRole('button', { name: 'Agregar opción' }).click();
      await opcion.fill(color);
    }
    await page.getByRole('button', { name: 'Pana', exact: true }).click();
    await page.getByRole('button', { name: 'Agregar opción' }).click();
    await opcion.fill('Gris');
    await page.getByRole('switch', { name: /Aceptar otra respuesta/ }).check();
    await guardar();

    // Al empezar, con sus palabras y sin ser obligatoria.
    await page.getByRole('button', { name: 'Agregar acá: Al empezar' }).click();
    await page.getByLabel('Qué pregunta', { exact: true }).fill('¿Qué andás buscando?');
    await page.getByText('Con sus palabras', { exact: true }).click();
    await page.getByText('Más ajustes').click();
    await page.getByLabel('Ayuda para el cliente (opcional)').fill('Ej.: es para regalo');
    await guardar();

    const res = await context.request.get(`${API_URL}/preguntas`);
    expect(res.ok(), await res.text()).toBe(true);
    const { preguntas } = (await res.json()) as { preguntas: PreguntaGuardada[] };
    expect(preguntas.map((p) => p.texto)).toEqual(['¿Qué andás buscando?', '¿Qué tela querés?', '¿Qué color querés?']);
    const [inicio, tela, color] = preguntas;
    expect(tela).toMatchObject({ momento: 'pedido', alcance: 'producto', productos: [sillon.id], tipo: 'opciones' });
    const lino = tela.opciones.find((o) => o.texto === 'Lino')?.id;
    const pana = tela.opciones.find((o) => o.texto === 'Pana')?.id;
    expect(color).toMatchObject({
      alcance: 'producto',
      productos: [sillon.id],
      dependeDe: { preguntaId: tela.id, siRespuestas: [] },
      otra: { etiqueta: 'Personalizar' },
    });
    expect(color.opciones.map((o) => [o.texto, o.soloSi])).toEqual([
      ['Verde', [lino]],
      ['Rojo', [lino]],
      ['Gris', [pana]],
    ]);
    expect(tela.opciones.map((o) => o.reaccion)).toEqual([
      { respuesta: { tipo: 'fija', texto: 'El lino lo ve un vendedor.', imagenId: null }, accion: { tipo: 'derivar' } },
      { respuesta: { tipo: 'asistente', intencion: 'Contarle por qué esa opción le conviene', imagenId: null }, accion: { tipo: 'seguir' } },
    ]);
    expect(inicio).toMatchObject({ momento: 'inicio', tipo: 'texto', alcance: 'global', obligatoria: false, ayuda: 'Ej.: es para regalo' });

    // El color depende de la tela: no se puede subir antes.
    await page.getByRole('button', { name: 'Subir «¿Qué color querés?»' }).click();
    await expect(page.getByText('Una pregunta que depende de otra va después de esa.')).toBeVisible();

    // Al volver, se ve lo guardado; el formulario del producto las muestra.
    await page.reload();
    await expect(page.getByRole('button', { name: /^¿Qué color querés\?/ })).toBeVisible();
    await page.goto('/productos');
    await page.getByRole('button', { name: 'Editar Sillón Nube' }).click();
    const seccion = page.getByRole('region', { name: 'Preguntas al pedir' });
    await expect(seccion.getByText('¿Qué tela querés?')).toBeVisible();
    await expect(seccion.getByText('hay 1 pregunta para todos los productos', { exact: false })).toBeVisible();
  });

  test('con muchas, cada momento muestra cuatro y hay buscador, y las etiquetas de más quedan plegadas', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request);
    const productos: string[] = [];
    for (let i = 1; i <= 10; i++) {
      const producto = await crearProductoPorApi(context.request, {
        codigo: `PLEGADO-${i}`,
        nombre: `Sillón ${i}`,
        categoria: `Categoría ${i}`,
        precioCentavos: 100_000,
        stock: 3,
      });
      productos.push(producto.id);
    }
    const res = await context.request.put(`${API_URL}/preguntas`, {
      data: {
        preguntas: Array.from({ length: 9 }, (_, i) => ({
          id: `p${i + 1}`,
          texto: `¿Pregunta ${i + 1}?`,
          tipo: 'texto',
          alcance: i === 0 ? 'producto' : 'global',
          productos: i === 0 ? productos : [],
          opciones: [],
        })),
      },
    });
    expect(res.ok(), await res.text()).toBe(true);

    await page.goto('/preguntas');
    await expect(page.getByText('Sillón 1 y 9 más')).toBeVisible();
    const novena = page.getByRole('button', { name: /^¿Pregunta 9\?/ });
    await expect(novena).toHaveCount(0);
    await page.getByRole('button', { name: 'Ver las 9: Al armar el pedido' }).click();
    await expect(novena).toBeVisible();
    await page.getByLabel('Buscar entre 9 preguntas').fill('sillon 10');
    await expect(novena).toHaveCount(0);
    await page.getByRole('button', { name: /^¿Pregunta 1\?/ }).click();
    await page.getByText('Más ajustes').click();

    // Seis productos a la vista; el resto, a pedido.
    const quitar = page.getByRole('list', { name: 'Productos elegidos' }).getByRole('button', { name: /^Quitar/ });
    await expect(quitar).toHaveCount(6);
    await page.getByRole('button', { name: 'Ver 4 más productos' }).click();
    await expect(quitar).toHaveCount(10);
    await page.getByRole('button', { name: 'Ver menos productos' }).click();
    await expect(quitar).toHaveCount(6);

    await page.goto('/recomendaciones');
    await page.getByRole('button', { name: 'Crear la primera' }).click();
    for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Nueva recomendación' }).click();
    await expect(page.getByText('Página 2 de 2')).toBeVisible();
    await page.getByText('Si no puede responder, te pasa la conversación').click();
    await expect(page.getByRole('radio', { name: 'Si no puede responder, te pasa la conversación' })).toBeChecked();

    // El filtro elegido queda a la vista aunque se plieguen las categorías.
    await page.goto('/productos');
    const filtros = page.getByRole('group', { name: 'Filtrar por categoría' });
    await filtros.getByRole('button', { name: 'Ver 2 más categorías' }).click();
    await filtros.getByRole('button', { name: /^Categoría 9/ }).click();
    await filtros.getByRole('button', { name: 'Ver menos categorías' }).click();
    await expect(filtros.getByRole('button', { name: /^Categoría 9/, pressed: true })).toBeVisible();
  });

  test('la API rechaza preguntas mal formadas o con productos ajenos', async ({ context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request);
    const opcionUnica = await context.request.put(`${API_URL}/preguntas`, {
      data: { preguntas: [{ id: 'p1', texto: '¿Color?', tipo: 'opciones', alcance: 'global', opciones: [] }] },
    });
    expect(opcionUnica.status()).toBe(422);
    const ajeno = await context.request.put(`${API_URL}/preguntas`, {
      data: {
        preguntas: [
          { id: 'p1', texto: '¿Talle?', tipo: 'opciones', alcance: 'producto', productos: ['no-es-mio'], opciones: [{ id: 'o1', texto: 'S' }] },
        ],
      },
    });
    expect(ajeno.status()).toBe(422);
  });
});
