import { expect, hablarConAgente, test } from './fixtures';
import { API_URL } from '../entorno';
import { conectarMercadoPago, crearAgenteVentasPorApi, crearProductoPorApi, nuevoProducto } from './ventas';

/** Las suscripciones son sólo de las cuentas de servicios. */
const SERVICIOS = { rubro: 'servicios' } as const;

test.describe('suscripciones en el catálogo', () => {
  test('una tienda de productos no puede crear suscripciones', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request);
    await conectarMercadoPago(page);

    await page.goto('/productos');
    await expect(page.getByRole('group', { name: 'Filtrar el catálogo' }).getByRole('button', { name: /Suscripciones/ })).toHaveCount(0);
    const formulario = await nuevoProducto(page);
    await expect(formulario.getByLabel('Código')).toBeVisible();
    await expect(formulario.getByRole('radio', { name: 'Suscripción' })).toHaveCount(0);

    const respuesta = await context.request.post(`${API_URL}/productos`, {
      data: { codigo: 'CLUB-TIENDA', nombre: 'Club del mate', precioCentavos: 900_000, suscripcion: { frecuencia: 'mensual' } },
    });
    expect(respuesta.status()).toBe(400);
  });

  test('sin Mercado Pago conectado no se puede crear una suscripción', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request, SERVICIOS);

    await page.goto('/productos');
    const formulario = await nuevoProducto(page, 'servicio');
    await expect(formulario.getByText('Falta conectar Mercado Pago.')).toBeVisible();
    await expect(formulario.getByRole('radio', { name: 'Suscripción' })).toBeDisabled();
    await expect(formulario.getByRole('radio', { name: 'Pago único' })).toBeChecked();
    await expect(formulario.getByRole('button', { name: 'Conectar', exact: true })).toBeVisible();

    const respuesta = await context.request.post(`${API_URL}/productos`, {
      data: { codigo: 'PILA-SIN', nombre: 'Clases de pilates', precioCentavos: 4_500_000, suscripcion: { frecuencia: 'mensual' } },
    });
    expect(respuesta.status()).toBe(422);
  });

  test('con sólo una suscripción, «Tu negocio» da los servicios por cargados', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request, SERVICIOS);
    await page.goto('/inicio');
    const tienda = page.getByRole('region', { name: 'Tu negocio' });
    await expect(tienda.getByText('Cargá tus servicios (pendiente)')).toBeVisible();

    await conectarMercadoPago(page);
    const res = await context.request.post(`${API_URL}/productos`, {
      data: { codigo: 'PLAN-100', nombre: 'Internet 100 GB', precioCentavos: 6_000_000, suscripcion: { frecuencia: 'mensual' } },
    });
    expect(res.status(), await res.text()).toBe(201);

    await page.goto('/inicio');
    await expect(tienda.getByText('Cargá tus servicios (hecho)')).toBeVisible();
    await expect(tienda.getByText('1 servicio cargado.')).toBeVisible();
    await expect(tienda.getByText(/pago en efectivo/)).toHaveCount(0);
  });

  test('se carga desde el formulario, se ve y se filtra en el catálogo, y el asistente la muestra con su precio', async ({
    page,
    context,
    usuarioDev,
  }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request, SERVICIOS);
    await crearProductoPorApi(context.request, { codigo: 'MATE-SUS', nombre: 'Mate de calabaza', precioCentavos: 800_000, stock: 4 });
    await conectarMercadoPago(page);

    await page.goto('/productos');
    const formulario = await nuevoProducto(page, 'servicio');
    await formulario.getByLabel('Código').fill('PILA-SUS');
    await formulario.getByLabel('Nombre').fill('Clases de pilates');
    await expect(formulario.getByRole('radio', { name: 'Pago único' })).toBeChecked();
    await formulario.getByRole('radio', { name: 'Suscripción' }).check();

    // Lo de pago único desaparece.
    await expect(formulario.getByLabel('Stock (unidades)')).toHaveCount(0);
    await expect(formulario.getByRole('switch', { name: 'Este producto tiene descuento' })).toHaveCount(0);
    await expect(formulario.getByRole('switch', { name: 'Ofrecer cuotas' })).toHaveCount(0);
    await expect(formulario.getByText('Falta conectar Mercado Pago.')).toHaveCount(0);

    await formulario.getByRole('radio', { name: 'Trimestral' }).check();
    await formulario.getByLabel('Precio de cada cobro').fill('45000');
    await expect(formulario.getByText('cada 3 meses')).toBeVisible();
    await formulario.getByRole('radio', { name: 'Cantidad fija' }).check();
    await formulario.getByLabel('Termina después de').fill('0');
    await formulario.getByRole('switch', { name: 'Prueba gratis' }).check();
    await formulario.getByLabel('días gratis').fill('10');
    await page.getByRole('button', { name: /^Guardar/ }).first().click();
    await expect(page.getByText('Poné después de cuántos cobros termina (de 1 a 99).')).toBeVisible();
    await formulario.getByLabel('Termina después de').fill('4');
    await page.getByRole('button', { name: /^Guardar/ }).first().click();
    await page.waitForURL('**/productos');

    const lista = page.getByRole('list', { name: 'Productos' });
    const tarjeta = lista.getByRole('listitem').filter({ hasText: 'Clases de pilates' });
    await expect(tarjeta).toContainText('Suscripción trimestral');
    await expect(tarjeta).toContainText('$ 45.000');
    await expect(tarjeta).toContainText('10 días gratis · 4 cobros');
    await expect(tarjeta.getByRole('button', { name: /^Precio y stock/ })).toHaveCount(0);

    await page.getByRole('group', { name: 'Filtrar el catálogo' }).getByRole('button', { name: /Suscripciones/ }).click();
    await expect(lista.getByRole('listitem')).toHaveCount(1);

    // Al volver a abrirla conserva lo guardado.
    await tarjeta.getByRole('button', { name: 'Editar suscripción de Clases de pilates' }).click();
    const edicion = page.getByRole('form', { name: 'Editar servicio' });
    await expect(edicion.getByRole('radio', { name: 'Trimestral' })).toBeChecked();
    await expect(edicion.getByLabel('Termina después de')).toHaveValue('4');
    await expect(edicion.getByLabel('días gratis')).toHaveValue('10');

    expect((await hablarConAgente(context.request, '¿tenés clases de pilates?')).reply).toContain('Tengo Clases de pilates a $ 45.000 cada 3 meses.');
  });

  test('el cliente la contrata por el chat, se cobra sola y el dueño la cancela', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request, SERVICIOS);
    await conectarMercadoPago(page);
    const res = await context.request.post(`${API_URL}/productos`, {
      data: { codigo: 'PLAN-100', nombre: 'Internet 100 GB', precioCentavos: 4_500_000, suscripcion: { frecuencia: 'mensual' } },
    });
    expect(res.status(), await res.text()).toBe(201);

    await hablarConAgente(context.request, '¿tenés internet 100 gb?');
    expect((await hablarConAgente(context.request, 'lo contrato')).reply).toContain('el email de tu cuenta de Mercado Pago');
    const { reply } = await hablarConAgente(context.request, 'lo contrato, soy Ana, ana@ejemplo.com');
    const link = reply.match(/https?:\/\/\S+\/autorizar/)?.[0];
    expect(link, reply).toBeTruthy();

    await page.goto('/ventas');
    const lista = page.getByRole('list', { name: 'Suscripciones' });
    const fila = lista.getByRole('listitem').filter({ hasText: 'Ana' });
    await expect(fila).toContainText('Falta que la autorice');

    await page.goto(link as string);
    await page.getByRole('button', { name: 'Autorizar' }).click();
    await page.waitForURL((url) => !url.pathname.startsWith('/preapproval'));

    await page.goto('/ventas');
    await expect(fila).toContainText('Activa');
    await expect(fila).toContainText('Internet 100 GB · $ 45.000 por mes');
    await expect(fila).toContainText('1 cobro');

    // El cobro del mes siguiente entra solo.
    const cobro = await context.request.post((link as string).replace(/autorizar$/, 'cobrar'));
    expect(cobro.status()).toBe(201);
    await page.reload();
    await expect(fila).toContainText('2 cobros');

    await fila.getByRole('button', { name: 'Cancelar la suscripción de Ana' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Sí, cancelar' }).click();
    await expect(fila).toContainText('Cancelada');
    await expect(fila.getByRole('button')).toHaveCount(0);
    expect((await context.request.post((link as string).replace(/autorizar$/, 'cobrar'))).status()).toBe(400);
  });

  test('el cliente la da de baja por el chat después de confirmar', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgenteVentasPorApi(context.request, SERVICIOS);
    await conectarMercadoPago(page);
    const res = await context.request.post(`${API_URL}/productos`, {
      data: { codigo: 'PLAN-300', nombre: 'Internet 300 GB', precioCentavos: 9_000_000, suscripcion: { frecuencia: 'mensual' } },
    });
    expect(res.status(), await res.text()).toBe(201);
    await hablarConAgente(context.request, '¿tenés internet 300 gb?');
    await hablarConAgente(context.request, 'lo contrato, soy Beto, beto@ejemplo.com');

    expect((await hablarConAgente(context.request, 'quiero darme de baja')).reply).toContain('¿Seguro');
    expect((await hablarConAgente(context.request, 'sí, dame de baja')).reply).toContain('quedó dada de baja');
  });
});
