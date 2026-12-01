/**
 * Compara reemplazos para Jev y para los embeddings de OpenAI, que no tienen
 * endpoint en EE. UU. en OpenRouter. Cuesta plata: sólo corre con
 * EVAL_MODELOS_EEUU=1 y la clave, y `fetchConTope` corta en TOPE_USD sumando
 * todas las corridas. Los datos son inventados (modelos-eeuu.casos.ts).
 *
 * Las decisiones pasan por el DecisionesClient y los textos de producción. No
 * hay referencia de Jev ni de OpenAI: la cuenta ya no los puede usar. Lo que se
 * mide es cuánto acierta cada candidato, no si es mejor que el modelo anterior.
 */
import { AIMessage, HumanMessage } from '@langchain/core/messages';
import type { ConfigService } from '@nestjs/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { POLITICA_DE_PROVEEDOR } from '../src/agents/openrouter.client.js';
import {
  estadoParaAnalisis,
  leerAnalisisJev,
  preguntasDeAnalisis,
  UMBRAL_SENAL,
} from '../src/chats/analisis-jev.rules.js';
import { ganadorPromedio } from '../src/comercio/anuncios.rules.js';
import { INSTRUCCIONES_ANUNCIO, NINGUNO } from '../src/comercio/anuncios.service.js';
import { normalizarTexto, textoBusquedaDe } from '../src/comercio/catalogo.rules.js';
import { DecisionesClient } from '../src/comercio/decisiones.client.js';
import { EmbeddingsClient, textoDeConsulta } from '../src/comercio/embeddings.client.js';
import { estadoParaDecidir, MAX_OPCIONES_DECISION } from '../src/comercio/sugerencias.rules.js';
import { INSTRUCCIONES_CATEGORIAS, NINGUNA } from '../src/comercio/sugerencias.service.js';
import { validateEnv, type Env } from '../src/config/env.js';
import { estadoDeLaCharla, etapaDesdeOrden, pedidoDeEtapa } from '../src/conversation/ventas/etapa-de-compra.js';
import { HAY_CLAVE } from './modelos.js';
import {
  CASOS_ANALISIS,
  CASOS_ANUNCIO,
  CASOS_ETAPA,
  CASOS_SUGERENCIA,
  CATEGORIAS,
  COMERCIO_AJUSTE,
  COMERCIO_CONTROL,
  PRODUCTOS_ANUNCIO,
} from './modelos-eeuu.casos.js';
import { fetchConTope, gastoAcumulado } from './presupuesto.js';
import { percentil } from './reporte.js';

const TOPE_USD = 1;
const BASE = 'https://us.openrouter.ai/api';

const MODELOS_DECISION = ['morph/reflex', 'nace-ai/drex-v2.0'];

const CANDIDATOS_EMBEDDING: Array<{ nombre: string; modelo: string; dimensiones?: number; consulta: (texto: string) => string }> = [
  { nombre: 'qwen3-8b@1536', modelo: 'qwen/qwen3-embedding-8b', dimensiones: 1536, consulta: (texto) => texto },
  { nombre: 'qwen3-8b@1536+instrucción', modelo: 'qwen/qwen3-embedding-8b', dimensiones: 1536, consulta: textoDeConsulta },
  { nombre: 'bge-m3@1024', modelo: 'baai/bge-m3', consulta: (texto) => texto },
];

const informe: { decisiones: unknown[]; embeddings: unknown[]; gastoUsd?: number } = { decisiones: [], embeddings: [] };

function clienteDeDecisiones(modelo: string): DecisionesClient {
  const valores: Partial<Env> = {
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY ?? '',
    OPENROUTER_DECISIONS_MODEL: modelo,
    OPENROUTER_DECISIONS_URL: `${BASE}/alpha/decisions`,
  };
  return new DecisionesClient({ get: (clave: keyof Env) => valores[clave] } as unknown as ConfigService<Env, true>);
}

/** Cliente y negocio alternados, empieza el cliente. */
const mensajesDe = (charla: string[]) => charla.map((texto, i) => (i % 2 === 0 ? new HumanMessage(texto) : new AIMessage(texto)));

async function embeber(modelo: string, textos: string[], dimensiones?: number): Promise<number[][]> {
  const res = await fetch(`${BASE}/v1/embeddings`, {
    method: 'POST',
    signal: AbortSignal.timeout(20_000),
    headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY ?? ''}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: modelo,
      input: textos,
      encoding_format: 'float',
      ...(dimensiones ? { dimensions: dimensiones } : {}),
      provider: POLITICA_DE_PROVEEDOR,
    }),
  });
  if (!res.ok) throw new Error(`OpenRouter respondió ${res.status} al pedir embeddings.`);
  const { data } = (await res.json()) as { data: Array<{ index: number; embedding: number[] }> };
  if (data.length !== textos.length) throw new Error(`Llegaron ${data.length} vectores y se esperaban ${textos.length}.`);
  return [...data].sort((a, b) => a.index - b.index).map((dato) => dato.embedding);
}

/** La misma distancia que `<=>` de pgvector. */
function distanciaCoseno(a: number[], b: number[]): number {
  let punto = 0;
  let normaA = 0;
  let normaB = 0;
  for (let i = 0; i < a.length; i++) {
    punto += a[i] * b[i];
    normaA += a[i] ** 2;
    normaB += b[i] ** 2;
  }
  return 1 - punto / Math.sqrt(normaA * normaB);
}

const redondear = (valor: number, decimales = 3) => Number(valor.toFixed(decimales));

describe.runIf(HAY_CLAVE && process.env.EVAL_MODELOS_EEUU === '1')('modelos en EE. UU.', () => {
  const fetchOriginal = globalThis.fetch;

  beforeAll(() => {
    globalThis.fetch = fetchConTope(TOPE_USD, fetchOriginal);
  });

  afterAll(() => {
    globalThis.fetch = fetchOriginal;
    informe.gastoUsd = gastoAcumulado();
    const carpeta = join(dirname(fileURLToPath(import.meta.url)), 'resultados');
    mkdirSync(carpeta, { recursive: true });
    writeFileSync(join(carpeta, `modelos-eeuu-${Date.now()}.json`), JSON.stringify(informe, null, 2));
    console.log(JSON.stringify(informe, null, 1));
  });

  it.each(MODELOS_DECISION)('decisiones: %s', async (modelo) => {
    const cliente = clienteDeDecisiones(modelo);
    const latencias: number[] = [];
    const fallos: string[] = [];
    const puntajes: Record<string, { bien: number; total: number }> = {};

    const anotar = (grupo: string, bien: boolean, detalle: string) => {
      puntajes[grupo] ??= { bien: 0, total: 0 };
      puntajes[grupo].total++;
      if (bien) puntajes[grupo].bien++;
      else fallos.push(`${grupo}: ${detalle}`);
    };
    /** null si la llamada falló: cuenta como error, pero la corrida sigue con los demás casos. */
    const medir = async <T>(grupo: string, llamada: () => Promise<T>): Promise<T | null> => {
      const inicio = performance.now();
      try {
        const respuesta = await llamada();
        latencias.push(performance.now() - inicio);
        return respuesta;
      } catch (error) {
        anotar(grupo, false, (error as Error).message);
        return null;
      }
    };

    const categorias = Object.fromEntries(CATEGORIAS.map((nombre, i) => [`c${i}`, `Category ${JSON.stringify(nombre)}`]));
    for (const caso of CASOS_SUGERENCIA) {
      const orden = await medir('sugerencias', () =>
        cliente.ordenar({
          estado: estadoParaDecidir(caso.mensajes, 'Ana'),
          instrucciones: INSTRUCCIONES_CATEGORIAS,
          opciones: categorias,
          ninguna: NINGUNA,
        }),
      );
      if (!orden) continue;
      const primera = CATEGORIAS[Number(orden[0].slice(1))];
      anotar('sugerencias', primera === caso.espera, `${caso.mensajes.at(-1)} → ${primera}`);
    }

    for (const caso of CASOS_ETAPA) {
      const orden = await medir('etapa', () => cliente.ordenar(pedidoDeEtapa(estadoDeLaCharla(mensajesDe(caso.charla)))));
      if (!orden) continue;
      const etapa = etapaDesdeOrden(orden);
      anotar('etapa', etapa === caso.espera, `${caso.charla.at(-1)} → ${etapa}`);
    }

    // Los valores crudos dicen si UMBRAL_SENAL sigue sirviendo.
    const presentes: number[] = [];
    const ausentes: number[] = [];
    for (const caso of CASOS_ANALISIS) {
      const estado = estadoParaAnalisis(
        caso.charla.map((texto, i) => ({ de: i % 2 === 0 ? 'cliente' : 'negocio', texto }) as never),
        null,
      );
      const respuestas = await medir('señales', () => cliente.decidir(estado, preguntasDeAnalisis()));
      if (!respuestas) continue;
      const analisis = leerAnalisisJev(respuestas);
      const ultimo = caso.charla.at(-1);
      for (const [ids, esperada] of [[caso.estan, true], [caso.noEstan, false]] as const) {
        for (const id of ids) {
          const valor = respuestas[`senal_${id}`];
          if (typeof valor !== 'number') {
            anotar('señales', false, `${id} sin respuesta`);
            continue;
          }
          (esperada ? presentes : ausentes).push(valor);
          anotar('señales', valor >= UMBRAL_SENAL === esperada, `${id}=${redondear(valor)} (esperada: ${esperada}) en "${ultimo}"`);
        }
      }
      if (caso.compra) {
        const valor = analisis?.probabilidad ?? -1;
        anotar('compra', valor >= 0 && (caso.compra === 'alta' ? valor >= 60 : valor <= 40), `${valor}% en "${ultimo}"`);
      }
      if (caso.sentimiento) {
        anotar('ánimo', analisis?.sentimiento === caso.sentimiento, `${analisis?.sentimiento} en "${ultimo}"`);
      }
    }

    const productos = Object.fromEntries(PRODUCTOS_ANUNCIO.map((nombre, i) => [`p${i}`, `Product ${JSON.stringify(nombre)}`]));
    for (const caso of CASOS_ANUNCIO) {
      // Las dos revisiones de producción: todo el anuncio y la imagen sola.
      const estados = [`${caso.texto} ${caso.imagen ?? ''}`.trim(), ...(caso.imagen ? [caso.imagen] : [])];
      const revisiones: Array<Record<string, number>> = [];
      for (const estado of estados) {
        const revision = await medir('anuncios', () =>
          cliente.probabilidades({ estado, instrucciones: INSTRUCCIONES_ANUNCIO, opciones: productos, ninguna: NINGUNO }),
        );
        if (revision) revisiones.push(revision);
      }
      if (revisiones.length < estados.length) continue;
      const ganador = ganadorPromedio(Object.keys(productos), revisiones);
      const elegido = ganador ? PRODUCTOS_ANUNCIO[Number(ganador.id.slice(1))] : null;
      anotar('anuncios', elegido === caso.espera, `${caso.texto} → ${elegido}`);
    }

    // El máximo que manda producción, con la respuesta al final de la lista.
    const muchas = Object.fromEntries(
      Array.from({ length: MAX_OPCIONES_DECISION }, (_, i) => [`p${i}`, `Product "Repuesto industrial modelo ${i}"`]),
    );
    const ultima = `p${MAX_OPCIONES_DECISION - 1}`;
    muchas[ultima] = 'Product "Guitarra criolla para principiantes"';
    const ordenLargo = await medir('254 opciones', () =>
      cliente.ordenar({
        estado: 'quiero aprender a tocar la guitarra',
        instrucciones: INSTRUCCIONES_CATEGORIAS,
        opciones: muchas,
        ninguna: NINGUNA,
      }),
    );
    if (ordenLargo) anotar('254 opciones', ordenLargo[0] === ultima, `primera: ${ordenLargo[0]}`);

    informe.decisiones.push({
      modelo,
      puntajes: Object.fromEntries(Object.entries(puntajes).map(([grupo, { bien, total }]) => [grupo, `${bien}/${total}`])),
      senales: {
        presentesMin: presentes.length ? redondear(Math.min(...presentes)) : null,
        ausentesMax: ausentes.length ? redondear(Math.max(...ausentes)) : null,
      },
      latenciaMs: { p50: Math.round(percentil(latencias, 50)), p90: Math.round(percentil(latencias, 90)), max: Math.round(Math.max(0, ...latencias)) },
      fallos,
    });
  });

  it('producción: los clientes reales andan con los modelos por defecto', async () => {
    // Los defaults de verdad: si alguien los cambia, esto prueba los nuevos.
    const env = validateEnv({
      DATABASE_URL: 'postgresql://eval',
      GOOGLE_CLIENT_ID: 'eval',
      GOOGLE_CLIENT_SECRET: 'eval',
      GOOGLE_CALLBACK_URL: 'http://localhost:4000/auth/google/callback',
      JWT_SECRET: 'x'.repeat(64),
      TOKEN_ENCRYPTION_KEY: '0'.repeat(64),
      OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
      OPENROUTER_BASE_URL: `${BASE}/v1`,
      OPENROUTER_DECISIONS_URL: `${BASE}/alpha/decisions`,
    });
    const config = { get: (clave: keyof Env) => env[clave] } as unknown as ConfigService<Env, true>;

    const embeddings = new EmbeddingsClient(config);
    const [abrigo, ojotas] = await embeddings.embeber(['campera inflable | ropa', 'ojotas | calzado']);
    const consulta = await embeddings.embeberConsulta('tengo frio');
    const distancias = { abrigo: distanciaCoseno(consulta, abrigo), ojotas: distanciaCoseno(consulta, ojotas) };

    const orden = await new DecisionesClient(config).ordenar({
      estado: estadoParaDecidir(['busco algo para el frío'], null),
      instrucciones: INSTRUCCIONES_CATEGORIAS,
      opciones: { c0: 'Category "Calzado"', c1: 'Category "Ropa de abrigo"' },
      ninguna: NINGUNA,
    });

    console.log(
      JSON.stringify({
        embeddings: env.OPENROUTER_EMBEDDINGS_MODEL,
        decisiones: env.OPENROUTER_DECISIONS_MODEL,
        dimensiones: consulta.length,
        distancias,
        orden,
      }),
    );
    expect(distancias.abrigo).toBeLessThan(distancias.ojotas);
    expect(orden[0]).toBe('c1');
  });

  it.each(CANDIDATOS_EMBEDDING)('embeddings: $nombre', async ({ nombre, modelo, dimensiones, consulta }) => {
    try {
      const latencias: number[] = [];
      let largo = 0;

      const medirComercio = async (comercio: typeof COMERCIO_AJUSTE) => {
        const vectores = await embeber(modelo, comercio.productos.map(textoBusquedaDe), dimensiones);
        largo = vectores[0].length;
        const filas = [];
        for (const { texto, espera } of comercio.consultas) {
          // De a una y normalizada, como la manda la búsqueda.
          const inicio = performance.now();
          const [vector] = await embeber(modelo, [consulta(normalizarTexto(texto))], dimensiones);
          latencias.push(performance.now() - inicio);
          const orden = comercio.productos
            .map((producto, i) => ({ codigo: producto.codigo, distancia: distanciaCoseno(vector, vectores[i]) }))
            .sort((a, b) => a.distancia - b.distancia);
          filas.push({ texto, espera, orden });
        }
        return filas;
      };

      type Filas = Awaited<ReturnType<typeof medirComercio>>;
      const pertinentes = (filas: Filas) => filas.filter((fila) => fila.espera.length > 0);
      const ajenas = (filas: Filas) => filas.filter((fila) => fila.espera.length === 0);
      /** Con ese tope: consultas pertinentes que traen algo correcto, y ajenas que no traen nada. */
      const conTope = (filas: Filas, tope: number) => ({
        encuentra: pertinentes(filas).filter((fila) => fila.orden.some((o) => o.distancia <= tope && fila.espera.includes(o.codigo))).length,
        descarta: ajenas(filas).filter((fila) => fila.orden[0].distancia > tope).length,
      });

      const ajuste = await medirComercio(COMERCIO_AJUSTE);
      const control = await medirComercio(COMERCIO_CONTROL);

      // El tope se elige sólo con el primer comercio. A igual acierto, el del medio del rango.
      const topes = Array.from({ length: 101 }, (_, i) => i / 100);
      const acierto = (tope: number) => {
        const { encuentra, descarta } = conTope(ajuste, tope);
        return encuentra + descarta;
      };
      const mejor = Math.max(...topes.map(acierto));
      const empatados = topes.filter((tope) => acierto(tope) === mejor);
      const tope = empatados[Math.floor(empatados.length / 2)];

      const resumen = (filas: Filas) => {
        const buenas = pertinentes(filas);
        const { encuentra, descarta } = conTope(filas, tope);
        const correctas = buenas.map((fila) => fila.orden.find((o) => fila.espera.includes(o.codigo))!.distancia);
        const ajenasCerca = ajenas(filas).map((fila) => fila.orden[0].distancia);
        return {
          primero: `${buenas.filter((fila) => fila.espera.includes(fila.orden[0].codigo)).length}/${buenas.length}`,
          entreLos3: `${buenas.filter((fila) => fila.orden.slice(0, 3).some((o) => fila.espera.includes(o.codigo))).length}/${buenas.length}`,
          encuentraConTope: `${encuentra}/${buenas.length}`,
          descartaAjenasConTope: `${descarta}/${ajenasCerca.length}`,
          distanciaCorrecta: [redondear(Math.min(...correctas)), redondear(Math.max(...correctas))],
          distanciaAjena: [redondear(Math.min(...ajenasCerca)), redondear(Math.max(...ajenasCerca))],
          noQuedaronPrimero: buenas
            .filter((fila) => !fila.espera.includes(fila.orden[0].codigo))
            .map((fila) => `${fila.texto} → ${fila.orden[0].codigo}`),
        };
      };

      informe.embeddings.push({
        nombre,
        dimensiones: largo,
        topeElegido: tope,
        ajuste: resumen(ajuste),
        control: resumen(control),
        latenciaMs: { p50: Math.round(percentil(latencias, 50)), p90: Math.round(percentil(latencias, 90)) },
      });
    } catch (error) {
      informe.embeddings.push({ nombre, error: (error as Error).message });
      throw error;
    }
  });
});
