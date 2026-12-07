import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Único host permitido: si una URL global se cuela, la llamada no sale. */
const HOST_PERMITIDO = 'us.openrouter.ai';

/**
 * Precio para reservar antes de cada llamada, en USD por millón de tokens. Es
 * más alto que el de cualquier modelo comparado (el mayor sale 0,06).
 */
const PRECIO_DE_RESERVA = 0.25;

const ARCHIVO = join(dirname(fileURLToPath(import.meta.url)), 'resultados', 'gasto-modelos-eeuu.json');

/** Lo gastado en todas las corridas. Si el archivo no se puede leer, es un error: no se asume cero. */
export function gastoAcumulado(): number {
  let crudo: string;
  try {
    crudo = readFileSync(ARCHIVO, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
    throw error;
  }
  const gasto = (JSON.parse(crudo) as { usd?: unknown }).usd;
  if (typeof gasto !== 'number' || !Number.isFinite(gasto) || gasto < 0) {
    throw new Error(`${ARCHIVO} no tiene un gasto válido.`);
  }
  return gasto;
}

function guardarGasto(usd: number): void {
  mkdirSync(dirname(ARCHIVO), { recursive: true });
  writeFileSync(ARCHIVO, JSON.stringify({ usd }));
}

/**
 * Envuelve `fetch` con un tope de gasto que se acumula entre corridas. Antes
 * de cada llamada anota una reserva que supone un token por byte y que el
 * texto se cobra una vez por pregunta; recién después sale el pedido. Si la
 * respuesta trae el costo, la reserva se reemplaza por ese número. Si no lo
 * trae o la llamada falla, queda la reserva: nunca se cuenta de menos.
 *
 * Es para llamadas en serie: dos a la vez pisarían la cuenta.
 */
export function fetchConTope(topeUsd: number, original: typeof fetch = globalThis.fetch): typeof fetch {
  let enCurso: Promise<unknown> = Promise.resolve();

  async function llamar(entrada: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    if (url.protocol !== 'https:' || url.host !== HOST_PERMITIDO) {
      throw new Error(`Llamada bloqueada: sólo se permite https://${HOST_PERMITIDO}.`);
    }
    if (typeof init?.body !== 'string') throw new Error('Llamada bloqueada: el cuerpo tiene que ser texto.');
    const cuerpo = JSON.parse(init.body) as {
      questions?: Record<string, unknown>;
      provider?: { zdr?: unknown; data_collection?: unknown };
    };
    if (cuerpo.provider?.zdr !== true || cuerpo.provider.data_collection !== 'deny') {
      throw new Error('Llamada bloqueada: falta la política de no retención.');
    }

    const preguntas = Math.max(1, Object.keys(cuerpo.questions ?? {}).length);
    const reserva = (Buffer.byteLength(init.body) * preguntas * PRECIO_DE_RESERVA) / 1_000_000;
    const antes = gastoAcumulado();
    if (antes + reserva > topeUsd) {
      throw new Error(`Tope de USD ${topeUsd} alcanzado (gastado: ${antes.toFixed(6)}).`);
    }
    guardarGasto(antes + reserva);

    // Sin redirecciones: la clave y el texto no pueden terminar en otro host.
    const res = await original(entrada, { ...init, redirect: 'error' });
    const datos = (await res
      .clone()
      .json()
      .catch(() => null)) as { usage?: { cost?: unknown } } | null;
    const costo = datos?.usage?.cost;
    if (res.ok && typeof costo === 'number' && Number.isFinite(costo) && costo >= 0) guardarGasto(antes + costo);
    return res;
  }

  // En serie aunque el código que se prueba llame en paralelo.
  return (entrada, init) => {
    const turno = enCurso.then(() => llamar(entrada, init));
    enCurso = turno.catch(() => undefined);
    return turno;
  };
}
