import type { APIRequestContext, Page } from '@playwright/test';
import { API_URL } from '../entorno';
import { crearAgentePorApi, esperarRuta, expect, sufijo, test, visible } from './fixtures';
import {
  botonContinuar,
  completarWizard,
  elegirAsistente,
  MANANA,
  perfilProduccion,
  preguntaHorarioAtencion,
  preguntaInicial,
} from './onboarding';

type HorarioAtencion = {
  activo: boolean;
  franjas: Array<{ dia: string; desde: string; hasta: string }>;
  zona: string;
  resumen: string;
};

async function horarioActual(request: APIRequestContext): Promise<HorarioAtencion> {
  const res = await request.get(`${API_URL}/horario-atencion`);
  expect(res.ok(), await res.text()).toBe(true);
  return res.json() as Promise<HorarioAtencion>;
}

const LABORABLES = ['lun', 'mar', 'mie', 'jue', 'vie'];

/** El estado del header sin WhatsApp vinculado de verdad: la respuesta de la API, fija. */
async function fijarEstado(page: Page, estado: Record<string, unknown>): Promise<void> {
  await page.route(`${API_URL}/asistente/estado`, (route) => route.fulfill({ json: estado }));
}

/** La respuesta del interruptor del header: pausar o reanudar las respuestas automáticas. */
function esperarPausa(page: Page) {
  return page.waitForResponse((res) => res.url() === `${API_URL}/whatsapp/automatizacion` && res.request().method() === 'POST');
}

/** Un comercio que vende sólo online, hasta el paso "Cuándo atiende". */
async function hastaCuandoAtiendeVentas(page: Page): Promise<void> {
  await page.goto('/contanos');
  await elegirAsistente(page, 'ventas');
  await visible(page.getByLabel('¿Cómo se llama tu negocio?')).fill(`Mates E2E ${sufijo()}`);
  // Local, datos del cliente y cobro sin link: los tres se pueden dejar como vienen.
  await botonContinuar(page).click();
  await botonContinuar(page).click();
  await botonContinuar(page).click();
  await botonContinuar(page).click();
  await expect(preguntaHorarioAtencion(page)).toBeVisible();
}

async function terminarVentas(page: Page): Promise<void> {
  await botonContinuar(page).click();
  await visible(page.getByLabel('Nombre del asistente')).fill('Sol');
  await page.getByRole('button', { name: 'Vincular WhatsApp' }).click();
  await esperarRuta(page, '/listo');
}

test.describe('horario de atención del asistente (LAU-29)', () => {
  test('el onboarding de un comercio lo carga con un horario típico y una sola franja para todos los días', async ({
    page,
    context,
    usuarioDev,
  }) => {
    expect(usuarioDev.email).toBeTruthy();
    await hastaCuandoAtiendeVentas(page);

    const tipico = visible(page.getByRole('button', { name: 'Lunes a sábado · 09:00–20:00' }));
    await tipico.click();
    await expect(tipico).toHaveAttribute('aria-pressed', 'true');
    await expect(visible(page.getByRole('button', { name: 'Sábado', exact: true }))).toHaveAttribute('aria-pressed', 'true');
    // La franja general cambia en todos los días a la vez.
    await visible(page.getByLabel('Hasta', { exact: true })).selectOption('19:00');
    await expect(tipico).toHaveAttribute('aria-pressed', 'false');
    await terminarVentas(page);

    expect(await horarioActual(context.request)).toMatchObject({
      activo: true,
      franjas: [...LABORABLES, 'sab'].map((dia) => ({ dia, desde: '09:00', hasta: '19:00' })),
    });
  });

  test('el onboarding acepta un horario nocturno que termina al día siguiente', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await hastaCuandoAtiendeVentas(page);

    await visible(page.getByRole('button', { name: 'Todos los días · 09:00–21:00' })).click();
    await visible(page.getByLabel('Desde', { exact: true })).selectOption('19:00');
    await page.getByLabel('Hasta', { exact: true }).selectOption('07:00');
    await expect(page.getByText('Termina a las 07:00 del día siguiente')).toBeVisible();
    // Una franja nocturna no tiene mediodía que cortar.
    await expect(page.getByRole('button', { name: 'Cierra al mediodía' })).toHaveCount(0);
    await terminarVentas(page);

    expect(await horarioActual(context.request)).toMatchObject({
      activo: true,
      franjas: ['lun', 'mar', 'mie', 'jue', 'vie', 'sab', 'dom'].map((dia) => ({ dia, desde: '19:00', hasta: '07:00' })),
      resumen: 'lunes a domingo de 19:00 a 07:00',
    });
  });

  test('con el switch prendido el comercio atiende siempre', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await hastaCuandoAtiendeVentas(page);

    await visible(page.getByRole('switch', { name: 'Atender todos los días, todo el día' })).check();
    await expect(page.getByLabel('Zona horaria')).toHaveCount(0);
    await terminarVentas(page);

    expect((await horarioActual(context.request)).activo).toBe(false);
  });


  test('el onboarding lo pide, precargado con la franja de turnos, y queda activo', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await page.goto('/contanos');
    await expect(preguntaInicial(page)).toBeVisible();
    await completarWizard(page, perfilProduccion(sufijo()));
    await page.getByRole('button', { name: 'Vincular WhatsApp' }).click();
    await esperarRuta(page, '/listo');

    expect(await horarioActual(context.request)).toEqual({
      activo: true,
      franjas: LABORABLES.map((dia) => ({ dia, desde: MANANA.desde, hasta: MANANA.hasta })),
      zona: 'America/Argentina/Buenos_Aires',
      resumen: 'lunes a viernes de 09:00 a 13:00',
    });
  });

  test('una cuenta sin el paso atiende siempre; en /cuenta lo limita, cambia la zona y lo vuelve a sacar', async ({
    page,
    context,
    usuarioDev,
  }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgentePorApi(context.request);
    expect((await horarioActual(context.request)).activo).toBe(false);

    await page.goto('/cuenta');
    const seccion = page.getByRole('region', { name: 'Horario de atención' });
    const siempre = seccion.getByRole('switch', { name: 'Atender siempre, sin límite de horario' });
    await expect(siempre).toBeChecked();

    // Sin límite no hay controles de horario; al sacarlo aparece la versión simple: días y una franja.
    await siempre.uncheck();
    await expect(seccion.getByRole('checkbox', { name: 'Atiende el lunes' })).toBeChecked();
    await expect(seccion.getByLabel('Empieza a atender')).toHaveValue('09:00');
    await expect(seccion.getByLabel('Deja de atender')).toHaveValue('18:00');
    await expect(seccion.getByLabel('Zona horaria')).toHaveCount(0);

    // Para un día distinto se pasa al editor día por día, que trae la zona horaria.
    await seccion.getByRole('button', { name: 'Poner horarios distintos según el día' }).click();
    await seccion.getByLabel('Zona horaria').selectOption({ label: 'Uruguay' });
    // Arranca de lunes a viernes de 9 a 18; el sábado atiende a la mañana.
    await seccion.getByRole('checkbox', { name: 'Atiende el sábado' }).check();
    await seccion.getByLabel('Sábado: deja de atender').selectOption('13:00');
    // Un día que empieza y termina a la misma hora no se puede guardar (09:00 a 08:00 sí: es nocturno).
    await seccion.getByLabel('Lunes: deja de atender').selectOption('09:00');
    await expect(seccion.getByText('Tiene que cerrar después de abrir.')).toBeVisible();
    await expect(seccion.getByRole('button', { name: 'Guardar horario' })).toBeDisabled();
    await seccion.getByLabel('Lunes: deja de atender').selectOption('18:00');

    await seccion.getByRole('button', { name: 'Guardar horario' }).click();
    await expect(seccion.getByRole('status')).toHaveText('Listo: el asistente ya usa este horario.');

    const guardado = await horarioActual(context.request);
    expect(guardado).toMatchObject({
      activo: true,
      zona: 'America/Montevideo',
      resumen: 'lunes a viernes de 09:00 a 18:00; sábado de 09:00 a 13:00',
    });
    expect(guardado.franjas).toContainEqual({ dia: 'sab', desde: '09:00', hasta: '13:00' });

    // Sin restricción, el horario queda guardado para cuando lo vuelva a activar.
    await siempre.check();
    await seccion.getByRole('button', { name: 'Guardar horario' }).click();
    await expect(seccion.getByRole('status')).toHaveText('Listo: el asistente ya usa este horario.');
    const sinLimite = await horarioActual(context.request);
    expect(sinLimite.activo).toBe(false);
    expect(sinLimite.franjas).toEqual(guardado.franjas);

    // Con un día distinto, al volver arranca en el editor día por día.
    await page.reload();
    await siempre.uncheck();
    await expect(seccion.getByLabel('Zona horaria')).toHaveValue('America/Montevideo');
    await expect(seccion.getByRole('checkbox', { name: 'Atiende el sábado' })).toBeChecked();
  });

  test('la versión simple cambia los días y el horario de todos juntos', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgentePorApi(context.request);
    await page.goto('/cuenta');
    const seccion = page.getByRole('region', { name: 'Horario de atención' });
    await seccion.getByRole('switch', { name: 'Atender siempre, sin límite de horario' }).uncheck();

    await seccion.getByRole('checkbox', { name: 'Atiende el viernes' }).uncheck();
    await seccion.getByRole('checkbox', { name: 'Atiende el sábado' }).check();
    await seccion.getByLabel('Empieza a atender').selectOption('10:00');
    await seccion.getByLabel('Deja de atender').selectOption('14:00');
    await seccion.getByRole('button', { name: 'Guardar horario' }).click();
    await expect(seccion.getByRole('status')).toHaveText('Listo: el asistente ya usa este horario.');

    expect(await horarioActual(context.request)).toMatchObject({
      activo: true,
      resumen: 'lunes a jueves de 10:00 a 14:00; sábado de 10:00 a 14:00',
    });
  });

  test('la API rechaza un horario activo sin días o con una zona fuera de la lista', async ({ context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    const sinDias = await context.request.put(`${API_URL}/horario-atencion`, {
      data: { activo: true, franjas: [], zona: 'America/Argentina/Buenos_Aires' },
    });
    expect(sinDias.status()).toBe(400);
    const otraZona = await context.request.put(`${API_URL}/horario-atencion`, {
      data: { activo: true, franjas: [{ dia: 'lun', desde: '09:00', hasta: '18:00' }], zona: 'Asia/Tokyo' },
    });
    expect(otraZona.status()).toBe(400);
  });

  test('sin WhatsApp vinculado el header invita a conectarlo y no muestra el estado del asistente', async ({
    page,
    context,
    usuarioDev,
  }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgentePorApi(context.request);
    const res = await context.request.get(`${API_URL}/asistente/estado`);
    expect(await res.json()).toMatchObject({ prendido: false, motivo: 'sin_whatsapp' });

    await page.goto('/cuenta');
    await expect(visible(page.getByRole('link', { name: 'Conectar WhatsApp' }))).toHaveAttribute('href', '/vincular');
    await expect(page.getByRole('status', { name: /^Asistente/ })).toHaveCount(0);
    await expect(page.getByRole('switch', { name: 'Asistente prendido' })).toHaveCount(0);
  });

  test('el header avisa si el asistente está prendido o fuera de horario', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgentePorApi(context.request);

    await fijarEstado(page, {
      prendido: true,
      motivo: null,
      pausado: false,
      hasta: '18:00',
      zona: 'America/Argentina/Buenos_Aires',
    });
    await page.goto('/cuenta');
    await expect(
      page.getByRole('status', { name: 'Asistente contestando, hasta las 18:00 (hora de Argentina)' }),
    ).toBeAttached();

    await page.unroute(`${API_URL}/asistente/estado`);
    await fijarEstado(page, {
      prendido: false,
      motivo: 'fuera_de_horario',
      pausado: false,
      vuelve: { dia: 'vie', desde: '09:00', enDias: 1 },
      zona: 'America/Montevideo',
    });
    await page.reload();
    await expect(
      page.getByRole('status', { name: 'Asistente fuera de horario, vuelve mañana a las 09:00 (hora de Uruguay)' }),
    ).toBeAttached();
    // Fuera de horario sigue prendido: el interruptor no se confunde con una pausa.
    await expect(visible(page.getByRole('switch', { name: 'Asistente prendido' }))).toBeChecked();
  });

  test('el interruptor del header pausa y vuelve a prender el asistente', async ({ page, context, usuarioDev }) => {
    expect(usuarioDev.email).toBeTruthy();
    await crearAgentePorApi(context.request);
    // Sin WhatsApp de verdad, el estado sale de lo que se pidió; la pausa sí va a la API.
    let pausado = false;
    await page.route(`${API_URL}/asistente/estado`, (route) =>
      route.fulfill({
        json: {
          prendido: !pausado,
          motivo: pausado ? 'pausado' : null,
          pausado,
          zona: 'America/Argentina/Buenos_Aires',
        },
      }),
    );
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url() === `${API_URL}/whatsapp/automatizacion`) {
        pausado = (req.postDataJSON() as { pausada: boolean }).pausada;
      }
    });

    await page.goto('/cuenta');
    const interruptor = visible(page.getByRole('switch', { name: 'Asistente prendido' }));
    await expect(interruptor).toBeChecked();

    const pausa = esperarPausa(page);
    await interruptor.click();
    expect((await pausa).status()).toBe(200);
    await expect(interruptor).not.toBeChecked();
    await expect(page.getByRole('status', { name: 'Asistente pausado (hora de Argentina)' })).toBeAttached();
    const status = await context.request.get(`${API_URL}/whatsapp/status`);
    expect(await status.json()).toMatchObject({ automatizacionPausada: true });

    const reanudar = esperarPausa(page);
    await interruptor.click();
    expect((await reanudar).status()).toBe(200);
    await expect(interruptor).toBeChecked();
    const despues = await context.request.get(`${API_URL}/whatsapp/status`);
    expect(await despues.json()).toMatchObject({ automatizacionPausada: false });
  });
});
