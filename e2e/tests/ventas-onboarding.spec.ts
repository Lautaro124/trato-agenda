import type { Page } from '@playwright/test';
import { API_URL } from '../entorno';
import { agenteActual, esperarRuta, expect, sufijo, test, visible } from './fixtures';
import { botonContinuar, elegirAsistente, pasarHorarioAtencion, preguntaInicial } from './onboarding';

async function armarAsistenteDeVentas(
  page: Page,
  opciones: { direccion?: string; cobro?: 'Otro canal' } = {},
): Promise<string> {
  const negocio = `Mates E2E ${sufijo()}`;
  await page.goto('/contanos');
  await elegirAsistente(page, 'ventas');
  // Ventas no pregunta turnos ni horarios ni cómo vende (eso lo dice cada producto), sí por el local y,
  // opcional, por los datos del cliente, por cómo cobra y cuándo atiende: siete pasos.
  await expect(visible(page.getByText('Paso 2 de 7'))).toBeVisible();
  await visible(page.getByLabel('¿Cómo se llama tu negocio?')).fill(negocio);
  await botonContinuar(page).click();
  // "Tu local": sin tocar nada queda "vendo sólo online".
  await expect(visible(page.getByRole('radio', { name: 'No, vendo sólo online' }))).toHaveAttribute('aria-checked', 'true');
  if (opciones.direccion) {
    await visible(page.getByRole('radio', { name: 'Sí, tengo local' })).click();
    await visible(page.getByLabel('Dirección')).fill(opciones.direccion);
    // Arranca de lunes a viernes; el sábado abre a la mañana.
    await visible(page.getByRole('checkbox', { name: 'Sábado' })).check();
    await visible(page.getByLabel('Sábado: cierra')).selectOption('13:00');
    await visible(page.getByRole('checkbox', { name: 'Se pueden retirar las compras en el local' })).check();
  }
  await botonContinuar(page).click();
  // Los datos del cliente se pueden saltear.
  await expect(visible(page.getByRole('heading', { name: '¿Le pedís datos a tus clientes?' }))).toBeVisible();
  await botonContinuar(page).click();
  // Cobra el asistente por defecto (con Mercado Pago, que se conecta después); cobrando
  // el dueño aparecen las formas de cobro sin link.
  await expect(visible(page.getByRole('heading', { name: '¿Cómo cobrás tus ventas?' }))).toBeVisible();
  await expect(visible(page.getByRole('radio', { name: /Que cobre tu asistente/ }))).toHaveAttribute('aria-checked', 'true');
  if (opciones.cobro) {
    await visible(page.getByRole('radio', { name: /Lo cobrás vos/ })).click();
    await visible(page.getByRole('radio', { name: new RegExp(opciones.cobro) })).check();
  }
  await botonContinuar(page).click();
  await pasarHorarioAtencion(page);
  await visible(page.getByLabel('Nombre del asistente')).fill('Sol');
  // La vista previa del saludo usa lo que se escribió.
  await expect(visible(page.getByText(`Hola, soy Sol, el asistente de ${negocio}.`, { exact: false }))).toBeVisible();
  await page.getByRole('button', { name: 'Vincular WhatsApp' }).click();
  await esperarRuta(page, '/listo');
  return negocio;
}

test.describe('onboarding de un comercio', () => {
  test('cambiar de tipo en el primer paso no pierde el nombre del negocio', async ({ page, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await page.goto('/contanos');
    await expect(preguntaInicial(page)).toBeVisible();
    await elegirAsistente(page, 'ventas');
    await visible(page.getByLabel('¿Cómo se llama tu negocio?')).fill('Mates del Sur');

    // "Atrás" en escritorio, la flecha en el celular.
    await visible(page.getByRole('button', { name: /^(Atrás|Volver al paso anterior)$/ })).first().click();
    await expect(page.getByRole('radio', { name: /Vender productos/ })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('radio', { name: /Agendar turnos/ }).click();
    // Turnos suma "¿Cómo atendés?" y "¿Dónde atendés?": uno a uno son 8 pasos.
    await expect(visible(page.getByText('Paso 1 de 8'))).toBeVisible();

    await botonContinuar(page).click();
    await expect(visible(page.getByLabel('¿Cómo se llama tu negocio?'))).toHaveValue('Mates del Sur');
  });

  test('elige vender, arma su asistente y ve el panel de ventas', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await armarAsistenteDeVentas(page);

    const agente = (await agenteActual(context.request)) as unknown as {
      tipoAsistente: string;
      allowedActions: string[];
      local: unknown;
    };
    expect(agente.tipoAsistente).toBe('ventas');
    expect(agente.local).toEqual({ tieneLocal: false, horarios: [], retiroEnLocal: false });
    expect(agente.allowedActions).toEqual(expect.arrayContaining(['buscar_productos', 'crear_pedido']));
    // Cobrando el asistente no se guarda cobro sin link: lo que no va por link se coordina por el chat.
    const condiciones = await context.request.get(`${API_URL}/condiciones-pago`);
    expect(((await condiciones.json()) as { cobroManual: unknown }).cobroManual).toBeNull();

    // La navegación de una cuenta de ventas: Tratos y Rendimiento juntos en Resultados, el catálogo
    // en Productos, la configuración en Tus asistentes y el plan aparte, sin calendario.
    await page.goto('/inicio');
    await expect(page.getByRole('region', { name: 'Tu tienda' })).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Navegación principal' });
    await expect(nav.getByRole('button', { name: 'Resultados' })).toHaveAttribute('aria-expanded', 'true');
    await expect(nav.getByRole('button', { name: 'Productos' })).toHaveAttribute('aria-expanded', 'true');
    await expect(nav.getByRole('button', { name: 'Tus asistentes' })).toHaveAttribute('aria-expanded', 'true');
    await expect(nav.getByRole('link', { name: 'Catálogo' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Envíos' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Tratos' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Rendimiento' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Cómo responde' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Plan y pago' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Probar asistente' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Calendario' })).toHaveCount(0);

    // Un grupo se cierra y la preferencia sobrevive a la navegación.
    await nav.getByRole('button', { name: 'Productos' }).click();
    await expect(nav.getByRole('link', { name: 'Catálogo' })).toHaveCount(0);
    await nav.getByRole('link', { name: 'Tratos' }).click();
    await esperarRuta(page, '/ventas');
    await expect(nav.getByRole('button', { name: 'Productos' })).toHaveAttribute('aria-expanded', 'false');

    // Contraída queda sólo con íconos; tocar un grupo la vuelve a desplegar con él abierto.
    await page.getByRole('button', { name: 'Contraer menú' }).click();
    await expect(nav.getByRole('link', { name: 'Envíos' })).toHaveCount(0);
    await nav.getByRole('button', { name: 'Productos' }).click();
    await expect(page.getByRole('button', { name: 'Contraer menú' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Catálogo' })).toBeVisible();

    // Lo propio de la agenda no aplica: /reuniones manda al catálogo.
    await page.goto('/reuniones');
    await esperarRuta(page, '/productos');

    // Y una cuenta no cambia de tipo después.
    const res = await context.request.post(`${API_URL}/agents/generate`, {
      data: {
        tipoTitular: 'negocio',
        nombreTitular: 'Otra cosa',
        tipoUso: 'consultorio',
        tiposEvento: [{ nombre: 'Control', duracionMin: 30 }],
        horaDesde: '09:00',
        horaHasta: '18:00',
        nombreBot: 'Tati',
      },
    });
    expect(res.status()).toBe(409);
  });

  test('carga su local en el alta y queda guardado con sus horarios', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await armarAsistenteDeVentas(page, { direccion: 'Av. Corrientes 1234' });

    const agente = (await agenteActual(context.request)) as unknown as { local: unknown };
    expect(agente.local).toEqual({
      tieneLocal: true,
      direccion: 'Av. Corrientes 1234',
      horarios: [
        ...['lun', 'mar', 'mie', 'jue', 'vie'].map((dia) => ({ dia, desde: '09:00', hasta: '18:00' })),
        { dia: 'sab', desde: '09:00', hasta: '13:00' },
      ],
      retiroEnLocal: true,
    });
  });

  test('elige cobrar por otro canal y edita el mensaje en la pestaña Asistente', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await armarAsistenteDeVentas(page, { cobro: 'Otro canal' });

    const guardadas = await context.request.get(`${API_URL}/condiciones-pago`);
    const { cobroManual } = (await guardadas.json()) as { cobroManual: { modo: string; mensaje: string } | null };
    expect(cobroManual?.modo).toBe('otro_canal');
    expect(cobroManual?.mensaje).toContain('{total}');

    await page.goto('/asistente');
    await visible(page.getByRole('button', { name: /Cobro por otro canal/ })).click();
    await visible(page.getByLabel('Texto del mensaje')).fill('Gracias {nombre}, te escribo por Instagram para cobrar {total}.');
    await visible(page.getByRole('button', { name: 'Guardar cambios' })).click();
    await expect(visible(page.getByRole('status'))).toContainText('Guardado');

    const nuevas = await context.request.get(`${API_URL}/condiciones-pago`);
    expect(((await nuevas.json()) as { cobroManual: { mensaje: string } }).cobroManual.mensaje).toBe(
      'Gracias {nombre}, te escribo por Instagram para cobrar {total}.',
    );
  });

  test('@movil el mismo formulario, en el teléfono', async ({ page, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await armarAsistenteDeVentas(page);

    await page.goto('/inicio');
    await page.getByRole('button', { name: 'Abrir menú' }).click();
    const menu = page.getByRole('dialog', { name: 'Menú' });
    await expect(menu.getByRole('link', { name: 'Catálogo' })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Tratos' })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Probar asistente' })).toHaveCount(0);
    await expect(menu.getByRole('link', { name: 'Calendario' })).toHaveCount(0);

    // Elegir una pantalla cierra el menú.
    await menu.getByRole('link', { name: 'Envíos' }).click();
    await esperarRuta(page, '/envios');
    await expect(page.getByRole('dialog', { name: 'Menú' })).toBeHidden();
  });
});
