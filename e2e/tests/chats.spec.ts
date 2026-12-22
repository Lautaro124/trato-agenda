import type { APIRequestContext, Page } from '@playwright/test';
import { API_URL } from '../entorno';
import { crearAgentePorApi, emailUnico, esperarRuta, expect, loginDev, telefonoUnico, test } from './fixtures';
import { crearAgenteVentasPorApi, crearProductoPorApi } from './ventas';

type Mensaje = { de: 'cliente' | 'asistente'; texto: string };

/** No hay WhatsApp real en el stack: el chat se siembra como si el cliente le hubiera escrito. */
async function sembrarChat(request: APIRequestContext, nombre: string, mensajes: Mensaje[]): Promise<string> {
  const res = await request.post(`${API_URL}/auth/dev/chat`, { data: { telefono: telefonoUnico(), nombre, mensajes } });
  expect(res.status(), await res.text()).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

/** En el celular la lista y el chat se ven de a uno: hay que tocar el chat para abrirlo. */
async function abrirChat(page: Page, nombre: string): Promise<void> {
  await page.getByRole('button', { name: new RegExp(nombre) }).click();
  await expect(page.getByRole('heading', { name: nombre })).toBeVisible();
}

test.describe('chats en Inicio (LAU-81)', () => {
  test('ver un chat, tomar el control, filtrar y devolverlo al bot', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgentePorApi(context.request);
    await sembrarChat(context.request, 'Julián Pérez', [
      { de: 'cliente', texto: '¿Hacen barba también?' },
      { de: 'asistente', texto: 'Sí, Julián. ¿Querés reservar?' },
    ]);
    await sembrarChat(context.request, 'Martina López', [
      { de: 'cliente', texto: 'Hola! Quería saber si hacen alisado' },
      { de: 'asistente', texto: '¡Hola Martina! Sí, hacemos alisado.' },
      { de: 'cliente', texto: '¿Tenés lugar el jueves a la tarde?' },
    ]);

    // Los enlaces viejos a /chats llevan a Inicio, donde ahora están los chats.
    await page.goto('/chats');
    await esperarRuta(page, '/inicio');

    await abrirChat(page, 'Martina López');
    const chat = page.getByRole('region', { name: 'Chat con Martina López' });
    await expect(chat.getByText('¿Tenés lugar el jueves a la tarde?')).toBeVisible();
    await expect(chat.getByText('Contesta el bot')).toBeVisible();

    await chat.getByRole('button', { name: 'Tomar el control' }).click();
    await expect(chat.getByRole('button', { name: 'Devolver al bot' })).toBeVisible();
    await expect(chat.getByText('El bot está en pausa en este chat hasta que lo devuelvas.')).toBeVisible();

    // Sin WhatsApp vinculado el mensaje no sale y lo escrito queda para reintentar.
    const caja = chat.getByLabel('Tu mensaje para Martina López');
    await caja.fill('Sí, a las 17:30');
    await chat.getByRole('button', { name: 'Enviar mensaje' }).click();
    await expect(page.getByText(/No se pudo mandar/)).toBeVisible();
    await expect(caja).toHaveValue('Sí, a las 17:30');

    // El cliente quedó sin respuesta: devolverlo pregunta qué hace el bot.
    await chat.getByRole('button', { name: 'Devolver al bot' }).click();
    const dialogo = page.getByRole('dialog', { name: 'Devolver el chat al bot' });
    await expect(dialogo.getByText('“¿Tenés lugar el jueves a la tarde?”')).toBeVisible();
    await expect(dialogo.getByLabel(/Nota para el bot/)).toBeVisible();
    await dialogo.getByRole('radio', { name: /Ya lo resolví/ }).check();
    await expect(dialogo.getByLabel(/Nota para el bot/)).toBeHidden();
    await dialogo.getByRole('button', { name: 'Devolver al bot' }).click();
    await expect(dialogo).toBeHidden();
    await expect(chat.getByText('Contesta el bot')).toBeVisible();
    await expect(chat.getByRole('button', { name: 'Tomar el control' })).toBeVisible();
  });

  test('el filtro Bot/Vos y la marca "Te espera"', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgentePorApi(context.request);
    const id = await sembrarChat(context.request, 'Sofía Ramírez', [{ de: 'cliente', texto: 'Te paso el comprobante' }]);
    await sembrarChat(context.request, 'Carlos Díaz', [
      { de: 'cliente', texto: 'Gracias!' },
      { de: 'asistente', texto: '¡De nada, Carlos!' },
    ]);
    const res = await context.request.post(`${API_URL}/chats/${id}/atencion`, { data: { humana: true } });
    expect(res.status(), await res.text()).toBe(200);

    await page.goto('/inicio');
    const lista = page.getByRole('region', { name: 'Lista de chats' });
    await expect(lista.getByRole('button', { name: 'Vos 1' })).toBeVisible();
    await lista.getByRole('button', { name: 'Vos 1' }).click();
    await expect(lista.getByRole('button', { name: /Sofía Ramírez/ })).toContainText('Te espera');
    await expect(lista.getByRole('button', { name: /Carlos Díaz/ })).toBeHidden();

    await lista.getByRole('button', { name: 'Bot 1' }).click();
    await expect(lista.getByRole('button', { name: /Carlos Díaz/ })).toBeVisible();
    await expect(lista.getByRole('button', { name: /Sofía Ramírez/ })).toBeHidden();

    // El indicador de intervenciones es un atajo al mismo filtro.
    const indicadores = page.getByRole('region', { name: 'Indicadores rápidos' });
    await expect(indicadores.getByRole('button', { name: /^2 chats nuevos/ })).toBeVisible();
    await indicadores.getByRole('button', { name: /^1 intervenciones/ }).click();
    await expect(lista.getByRole('button', { name: 'Vos 1' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('la API no deja ver ni tocar el chat de otra cuenta', async ({ context, usuarioDev, browser }) => {
    expect(usuarioDev.email).toBeTruthy();
    const id = await sembrarChat(context.request, 'Ana', [{ de: 'cliente', texto: 'hola' }]);

    const otro = await browser.newContext();
    await loginDev(otro.request, emailUnico('otro'));
    expect((await otro.request.get(`${API_URL}/chats/${id}`)).status()).toBe(404);
    expect((await otro.request.post(`${API_URL}/chats/${id}/atencion`, { data: { humana: true } })).status()).toBe(404);
    const ajeno = await otro.request.post(`${API_URL}/chats/${id}/mensajes`, {
      data: { texto: 'hola', clave: crypto.randomUUID() },
    });
    expect(ajeno.status()).toBe(404);
    await otro.close();
  });
});

test.describe('chats en el celular', () => {
  test('@movil la lista y el chat se ven de a uno, y se toma el control desde el chat', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgentePorApi(context.request);
    await sembrarChat(context.request, 'Martina López', [{ de: 'cliente', texto: '¿Tenés lugar el jueves?' }]);

    await page.goto('/inicio');
    const lista = page.getByRole('region', { name: 'Lista de chats' });
    await expect(lista).toBeVisible();

    await abrirChat(page, 'Martina López');
    await expect(lista).toBeHidden();
    const chat = page.getByRole('region', { name: 'Chat con Martina López' });
    await chat.getByRole('button', { name: 'Tomar el control' }).click();
    await expect(chat.getByRole('button', { name: 'Devolver al bot' })).toBeVisible();
    await expect(chat.getByLabel('Tu mensaje para Martina López')).toBeVisible();

    await chat.getByRole('button', { name: 'Volver a los chats' }).click();
    await expect(lista.getByRole('button', { name: /Martina López/ })).toContainText('Te espera');
  });

  test('@movil el chat abierto ocupa toda la pantalla y los datos de la venta se abren en una hoja', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request);
    await sembrarChat(context.request, 'Tomás Acosta', [{ de: 'cliente', texto: '¿Me lo guardás?' }]);

    await page.goto('/inicio');
    const menu = page.getByRole('button', { name: 'Abrir menú' });
    await expect(menu).toBeVisible();
    await abrirChat(page, 'Tomás Acosta');
    await expect(menu).toBeHidden();

    const mostrar = page.getByRole('button', { name: 'Mostrar datos de la venta' });
    await mostrar.click();
    const hoja = page.getByRole('dialog', { name: 'Datos de la venta' });
    await expect(hoja.getByText('Todavía no pidió productos.')).toBeVisible();
    await hoja.getByRole('button', { name: 'Cerrar datos de la venta' }).click();
    await expect(hoja).toBeHidden();
    await expect(mostrar).toBeFocused();

    await page.getByRole('button', { name: 'Volver a los chats' }).click();
    await expect(menu).toBeVisible();
  });
});

test.describe('estado del trato (ventas)', () => {
  test('trato hecho arma el pedido con precios de la base, después pagado y la etiqueta lo sigue', async ({ page, context, usuarioDev }, info) => {
    test.skip(info.project.name !== 'escritorio', 'El panel de venta de escritorio; en el celular es el mismo, en una hoja.');
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request);
    await crearProductoPorApi(context.request, { codigo: 'MATE-TRATO', nombre: 'Mate imperial', precioCentavos: 1_280_000, stock: 3 });
    await sembrarChat(context.request, 'Tomás Acosta', [{ de: 'cliente', texto: 'Te lo pago el viernes, ¿me lo guardás?' }]);

    await page.goto('/inicio');
    await abrirChat(page, 'Tomás Acosta');
    // Tres columnas: lista, chat y datos de la venta; los datos se esconden y vuelven desde la tira del chat.
    const panel = page.getByRole('complementary', { name: 'Datos de la venta' });
    await expect(page.getByRole('region', { name: 'Lista de chats' })).toBeVisible();
    await panel.getByRole('button', { name: 'Contraer datos de la venta' }).click();
    await expect(panel).toHaveCount(0);
    await page.getByRole('button', { name: 'Mostrar datos de la venta' }).click();
    await expect(panel.getByText('Todavía no pidió productos.')).toBeVisible();

    await panel.getByRole('button', { name: 'Trato hecho' }).click();
    const ticket = panel.getByRole('form', { name: 'Registrar trato hecho' });
    await ticket.getByPlaceholder('Agregar otro producto').fill('Mate imperial');
    await ticket.getByRole('button', { name: 'Buscar' }).click();
    await ticket.getByRole('button', { name: /Mate imperial/ }).click();
    await ticket.getByLabel('Cantidad de Mate imperial').fill('2');
    await ticket.getByRole('button', { name: 'Guardar trato hecho' }).click();

    await expect(page.getByText('Listo: el trato quedó hecho y el pedido, pendiente de pago.')).toBeVisible();
    // Con el trato hecho sólo queda el cobro: desaparece Cancelado.
    await expect(panel.getByRole('button', { name: 'Marcar como pagado' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Cancelado' })).toHaveCount(0);
    // El total lo pone la API: 2 × $ 12.800.
    await expect(panel.getByText('$ 25.600')).toBeVisible();
    // Con el panel abierto la lista sigue a la vista y la etiqueta también se ve en el encabezado del chat.
    const chat = page.getByRole('region', { name: 'Chat con Tomás Acosta' });
    await expect(chat).toContainText('Trato hecho');

    await panel.getByRole('button', { name: 'Marcar como pagado' }).click();
    await expect(panel.getByRole('button', { name: 'Pagado' })).toHaveAttribute('aria-pressed', 'true');
    await expect(chat).toContainText('Pagado');
    // Un trato pagado no se cancela desde acá: el botón ya no está.
    await expect(panel.getByRole('button', { name: 'Cancelado' })).toHaveCount(0);

    // Los indicadores se ven sólo sin un chat abierto.
    await expect(page.getByRole('region', { name: 'Indicadores rápidos' })).toHaveCount(0);
    await chat.getByRole('button', { name: 'Cerrar el chat' }).click();
    await expect(page.getByRole('region', { name: 'Indicadores rápidos' }).getByRole('button', { name: /^100 % chat a venta/ })).toBeVisible();
  });

  test('cancelado sin pedido deja la marca y la API no deja tocar el trato de otra cuenta', async ({ page, context, usuarioDev, browser }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request);
    const id = await sembrarChat(context.request, 'Carla Méndez', [{ de: 'cliente', texto: '¿Cuánto sale el envío a Rosario?' }]);

    const res = await context.request.post(`${API_URL}/chats/${id}/trato`, { data: { estado: 'cancelado' } });
    expect(res.status(), await res.text()).toBe(200);
    await page.goto('/inicio');
    const lista = page.getByRole('region', { name: 'Lista de chats' });
    // La lista sólo muestra Todos, Vos, Bot y tus etiquetas: el estado del trato se ve al abrir el chat.
    await expect(lista.getByRole('button', { name: 'Cancelado 1' })).toHaveCount(0);
    await expect(lista.getByRole('button', { name: 'Necesitan acción 0' })).toHaveCount(0);
    await expect(lista.getByRole('button', { name: /Carla Méndez/ })).not.toContainText('Cancelado');
    await lista.getByRole('button', { name: /Carla Méndez/ }).click();
    await expect(page.getByRole('region', { name: 'Chat con Carla Méndez' })).toContainText('Cancelado');

    // Las etiquetas de Trato son opcionales: prendida la etapa, vuelven su filtro y su marca en la fila.
    await page.goto('/chats/etiquetas');
    await page.getByRole('switch', { name: 'Etapa de la venta' }).check();
    await expect(page.getByRole('switch', { name: 'Etapa de la venta' })).toBeChecked();
    await page.goto('/inicio');
    // Las etapas están plegadas: "Más" las muestra.
    await lista.getByRole('button', { name: 'Más filtros' }).click();
    await lista.getByRole('button', { name: 'Cancelado 1' }).click();
    await expect(lista.getByRole('button', { name: /Carla Méndez/ })).toContainText('Cancelado');

    const otro = await browser.newContext();
    await loginDev(otro.request, emailUnico('otro-trato'));
    expect((await otro.request.post(`${API_URL}/chats/${id}/trato`, { data: { estado: 'pagado' } })).status()).toBe(404);
    expect((await otro.request.get(`${API_URL}/chats/${id}/ficha`)).status()).toBe(404);
    await otro.close();
  });
});

test.describe('etiquetas manuales de chats', () => {
  test('etiquetas manuales: crearlas, ponerlas en un chat y filtrar', async ({ page, context, usuarioDev, browser }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgentePorApi(context.request);
    const id = await sembrarChat(context.request, 'Lucía Torres', [{ de: 'cliente', texto: 'Quiero 40 unidades' }]);
    await sembrarChat(context.request, 'Pedro Gómez', [{ de: 'cliente', texto: 'Hola' }]);

    // Sin etiquetas, el acceso para crearlas está al final de los filtros.
    await page.goto('/inicio');
    const lista = page.getByRole('region', { name: 'Lista de chats' });
    await lista.getByRole('link', { name: 'Crear etiquetas' }).click();
    await esperarRuta(page, '/chats/etiquetas');

    await page.getByRole('button', { name: 'Nueva etiqueta' }).click();
    const editor = page.getByRole('form', { name: 'Nueva etiqueta' });
    await editor.getByLabel('Título').fill('Mayorista');
    await editor.getByLabel('Descripción (opcional)').fill('Compra por cantidad');
    await editor.getByRole('radio', { name: 'Violeta' }).click();
    await editor.getByRole('button', { name: 'Crear etiqueta' }).click();
    await expect(page.getByRole('region', { name: 'Tus etiquetas' }).getByText('Compra por cantidad')).toBeVisible();

    // El mismo nombre, con otra mayúscula o tilde, no se repite.
    await page.getByRole('button', { name: 'Nueva etiqueta' }).click();
    await page.getByRole('form', { name: 'Nueva etiqueta' }).getByLabel('Título').fill('mayorista');
    await page.getByRole('form', { name: 'Nueva etiqueta' }).getByRole('button', { name: 'Crear etiqueta' }).click();
    await expect(page.getByText('Ya tenés una etiqueta con ese nombre.')).toBeVisible();

    await page.getByRole('link', { name: '← Volver a los chats' }).click();
    await esperarRuta(page, '/inicio');
    await abrirChat(page, 'Lucía Torres');
    const chat = page.getByRole('region', { name: 'Chat con Lucía Torres' });
    await chat.getByRole('button', { name: 'Etiquetar' }).click();
    await chat.getByRole('checkbox', { name: /Mayorista/ }).check();
    await expect(chat.getByRole('list', { name: 'Etiquetas del chat' })).toContainText('Mayorista');
    await page.keyboard.press('Escape');

    // El filtro de la etiqueta deja sólo los chats que la tienen (en el celular, volviendo a la lista).
    await chat.getByRole('button', { name: /Volver a los chats|Cerrar el chat/ }).filter({ visible: true }).click();
    await lista.getByRole('button', { name: 'Más filtros' }).click();
    await lista.getByRole('button', { name: 'Mayorista 1' }).click();
    // Al plegar, el elegido queda a la vista.
    await lista.getByRole('button', { name: 'Menos filtros' }).click();
    await expect(lista.getByRole('button', { name: 'Mayorista 1', pressed: true })).toBeVisible();
    await expect(lista.getByRole('button', { name: /Lucía Torres/ })).toContainText('Mayorista');
    await expect(lista.getByRole('button', { name: /Pedro Gómez/ })).toBeHidden();

    // La API no deja etiquetar un chat de otra cuenta ni con una etiqueta ajena.
    const etiquetas = (await (await context.request.get(`${API_URL}/etiquetas`)).json()) as Array<{ id: string }>;
    const otro = await browser.newContext();
    await loginDev(otro.request, emailUnico('otro-etiquetas'));
    const ajeno = await otro.request.put(`${API_URL}/chats/${id}/etiquetas`, { data: { etiquetaIds: [] } });
    expect(ajeno.status()).toBe(404);
    expect((await otro.request.patch(`${API_URL}/etiquetas/${etiquetas[0]!.id}`, { data: { color: 'rojo' } })).status()).toBe(404);
    expect(await (await otro.request.get(`${API_URL}/etiquetas`)).json()).toEqual([]);
    await otro.close();
  });
});
