import type { APIRequestContext } from '@playwright/test';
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

  // Al prenderlo se abre la pregunta; se puede dejar para después.
  await page.getByRole('switch', { name: 'Soporte' }).click();
  const modal = page.getByRole('dialog', { name: '¿Cuándo atiende Soporte?' });
  await expect(modal.getByLabel('La pregunta')).toHaveValue('¿En qué te ayudamos?');
  await modal.getByRole('button', { name: 'Ahora no' }).click();
  await expect(modal).toHaveCount(0);
  await expect(page.getByText('Falta cargar los problemas comunes')).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Problemas comunes' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Tickets activos' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Ventas' })).toBeChecked();

  // La pregunta filtro, desde Preguntas.
  await page.goto('/preguntas');
  await page.getByRole('button', { name: 'Agregar acá: Al empezar' }).click();
  await page.getByLabel('Qué pregunta', { exact: true }).fill('¿En qué te ayudo?');
  await page.getByLabel('Opción', { exact: true }).fill('Tengo un problema');
  await page.getByLabel('Y después').selectOption({ label: 'Lo atiende otro asistente' });
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Elegí qué asistente atiende en «Tengo un problema».')).toBeVisible();
  await page.getByRole('group', { name: 'Qué asistente' }).getByText('Soporte').click();
  await expect(page.getByText('Lo atiende Soporte')).toBeVisible();
  await expect(page.getByText('Soporte todavía no puede atender')).toBeVisible();
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Preguntas', level: 1 })).toBeVisible();
  await expect(page.getByText('Soporte no puede atender: le falta cargar los problemas comunes')).toBeVisible();

  await page.goto('/asistentes');
  await expect(page.getByText('Atiende cuando el cliente responde «Tengo un problema»')).toBeVisible();

  // Arranca vacío y no atiende hasta cargar uno. El ticket: un caso común y un dato propio, sin repetidos.
  await page.getByRole('link', { name: 'Cargar problemas comunes' }).click();
  await expect(page.getByRole('heading', { name: 'Problemas comunes', level: 1 })).toBeVisible();
  await expect(page.getByText(/Hasta entonces, Soporte no atiende/)).toBeVisible();
  await page.getByRole('button', { name: '+ Nuevo problema común' }).click();
  await page.getByLabel('Cómo se llama').fill('Llegó dañado');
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
  expect(tipos).toHaveLength(1);
  expect(tipos[0]).toMatchObject({
    nombre: 'Llegó dañado',
    casos: [{ dice: 'No enciende', responde: 'Cargalo una hora y probá de nuevo.' }],
    otros: ['Número de serie'],
    alCompletar: 'avisar',
  });

  await page.getByRole('main').getByRole('link', { name: 'Tickets activos' }).click();
  await expect(page.getByRole('heading', { name: 'Tickets activos', level: 1 })).toBeVisible();
  await expect(page.getByText('No hay tickets abiertos.')).toBeVisible();

  await page.goto('/preguntas');
  await expect(page.getByRole('button', { name: /¿En qué te ayudo\?/ })).toBeVisible();
  await expect(page.getByText('Soporte no puede atender')).toHaveCount(0);

  await page.goto('/asistentes');
  await expect(page.getByRole('link', { name: 'Configurar problemas comunes' })).toBeVisible();
  await expect(page.getByText('Falta cargar los problemas comunes')).toHaveCount(0);
});

test('una cuenta de ventas suma el Calendario y carga su horario', async ({ page, context, usuarioDev }) => {
  expect(usuarioDev.email).toBeTruthy();
  await crearAgenteVentasPorApi(context.request);
  await page.goto('/asistentes');
  await page.getByRole('switch', { name: 'Calendario' }).click();
  await page.getByRole('dialog', { name: '¿Cuándo atiende Calendario?' }).getByRole('button', { name: 'Ahora no' }).click();
  await expect(page.getByText('Falta cargar las reuniones')).toBeVisible();
  await page.getByRole('link', { name: 'Cargar reuniones' }).click();
  await expect(page.getByRole('heading', { name: 'Tus reuniones' })).toBeVisible();
  await page.getByLabel('Desde').fill('10:00');
  await expect(page.getByLabel('Hasta')).toHaveValue('18:00');
});

type PreguntaGuardada = { id: string; texto: string; momento: string; opciones: Array<{ texto: string; reaccion: unknown }> };

async function preguntasGuardadas(request: APIRequestContext): Promise<PreguntaGuardada[]> {
  const res = await request.get(`${API_URL}/preguntas`);
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { preguntas: PreguntaGuardada[] }).preguntas;
}

const loAtiende = (asistente: string) => ({ respuesta: null, accion: { tipo: 'asistente', asistente } });

test('al prender un asistente guarda la pregunta sugerida, y el siguiente se suma a la misma', async ({ page, context, usuarioDev }) => {
  expect(usuarioDev.email).toBeTruthy();
  await crearAgenteVentasPorApi(context.request);
  await page.goto('/asistentes');

  await page.getByRole('switch', { name: 'Soporte' }).click();
  const soporte = page.getByRole('dialog', { name: '¿Cuándo atiende Soporte?' });
  // Sin una respuesta para Soporte no se guarda.
  const respuesta = soporte.getByRole('group', { name: 'Quién atiende la respuesta Tengo un problema con mi compra' });
  await respuesta.getByRole('button', { name: 'Ventas' }).click();
  await soporte.getByRole('button', { name: 'Guardar' }).click();
  await expect(soporte.getByText('Elegí con qué respuesta atiende Soporte.')).toBeVisible();
  await respuesta.getByRole('button', { name: 'Soporte' }).click();
  await soporte.getByRole('button', { name: 'Guardar' }).click();
  await expect(soporte).toHaveCount(0);
  await expect(page.getByText('Atiende cuando el cliente responde «Tengo un problema con mi compra»')).toBeVisible();

  await page.getByRole('switch', { name: 'Calendario' }).click();
  const calendario = page.getByRole('dialog', { name: '¿Cuándo atiende Calendario?' });
  await expect(calendario.getByLabel('La pregunta')).toHaveValue('¿En qué te ayudamos?');
  await expect(calendario.getByText('Agregamos esta respuesta para Calendario')).toBeVisible();
  await calendario.getByRole('button', { name: 'Guardar' }).click();
  await expect(calendario).toHaveCount(0);

  const preguntas = await preguntasGuardadas(context.request);
  expect(preguntas).toHaveLength(1);
  expect(preguntas[0]).toMatchObject({
    momento: 'inicio',
    opciones: [
      { texto: 'Quiero comprar', reaccion: loAtiende('ventas') },
      { texto: 'Tengo un problema con mi compra', reaccion: loAtiende('soporte') },
      { texto: 'Quiero un turno', reaccion: loAtiende('agenda') },
    ],
  });
});

test('@movil usa una pregunta que ya tenía y conserva lo que hacían sus respuestas', async ({ page, context, usuarioDev }) => {
  expect(usuarioDev.email).toBeTruthy();
  await crearAgenteVentasPorApi(context.request);
  const base = { tipo: 'opciones', obligatoria: false, productos: [], imagenId: null, ayuda: null, dependeDe: null, otra: null, reaccion: null };
  const opcion = (id: string, texto: string, reaccion: unknown = null) => ({ id, texto, imagenId: null, soloSi: [], reaccion });
  const derivar = { respuesta: { tipo: 'fija', texto: 'Ya te paso con alguien.', imagenId: null }, accion: { tipo: 'derivar' } };
  const res = await context.request.put(`${API_URL}/preguntas`, {
    data: {
      preguntas: [
        { ...base, id: 'pbusca0001', texto: '¿Qué estás buscando?', momento: 'inicio', alcance: 'global', opciones: [opcion('oalgo00001', 'Algo para mí'), opcion('omayor0001', 'Por mayor', derivar)] },
        { ...base, id: 'pnombre001', texto: '¿Cómo te llamás?', tipo: 'texto', momento: 'inicio', alcance: 'global', opciones: [] },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBe(true);

  await page.goto('/asistentes');
  await page.getByRole('switch', { name: 'Soporte' }).click();
  const modal = page.getByRole('dialog', { name: '¿Cuándo atiende Soporte?' });
  await modal.getByText('Usar una que ya tengo').click();
  // Una de texto libre no puede elegir asistente.
  await expect(modal.getByText('¿Cómo te llamás?')).toHaveCount(0);
  await modal.getByRole('button', { name: /¿Qué estás buscando\?/ }).click();
  await expect(modal.getByText('Agregamos esta respuesta para Soporte')).toBeVisible();

  // Se puede elegir otro y volver a lo que hacía.
  const mayor = modal.getByRole('group', { name: 'Quién atiende la respuesta Por mayor' });
  await mayor.getByRole('button', { name: 'Ventas' }).click();
  await mayor.getByRole('button', { name: 'Te pasa la charla' }).click();
  await modal.getByLabel('La pregunta').fill('¿Qué necesitás?');
  await modal.getByRole('button', { name: 'Guardar' }).click();
  await expect(modal).toHaveCount(0);

  const preguntas = await preguntasGuardadas(context.request);
  expect(preguntas.map(({ texto }) => texto)).toEqual(['¿Qué necesitás?', '¿Cómo te llamás?']);
  expect(preguntas[0].opciones).toMatchObject([
    { texto: 'Algo para mí', reaccion: null },
    { texto: 'Por mayor', reaccion: derivar },
    { texto: 'Tengo un problema con mi compra', reaccion: loAtiende('soporte') },
  ]);
});
