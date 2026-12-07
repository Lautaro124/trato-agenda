import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { POLITICA_DE_PROVEEDOR, resumenDeError } from '../agents/openrouter.client.js';
import type { Env } from '../config/env.js';
import { MAX_OPCIONES_DECISION, ordenarPorProbabilidad } from './sugerencias.rules.js';

/**
 * Corto a propósito: Jev contesta en milisegundos, y mientras tanto el cliente
 * espera la respuesta del asistente. Si tarda, se usa el orden determinista.
 */
const TIMEOUT_MS = 5_000;

/** Id de la pregunta: hay una sola por pedido. */
const PREGUNTA = 'interes';

/** Se lanza cuando OpenRouter no está configurado o la llamada falla. */
export class DecisionesError extends Error {}

export type PedidoDeEleccion = {
  /** Lo que escribió el cliente (estadoParaDecidir). */
  estado: string;
  /** Qué tiene que decidir Jev, en inglés: es su idioma de entrenamiento. */
  instrucciones: string;
  /** id → descripción de cada opción. Los ids son internos (c0, p3…), no textos del dueño. */
  opciones: Record<string, string>;
  /** Qué significa "ninguna" (la API exige esa opción). */
  ninguna: string;
};

type RespuestaDecisiones = {
  answers?: Record<string, { choice?: unknown; noul?: unknown; probabilities?: Record<string, unknown> }>;
};

/**
 * Una pregunta de varias en un mismo pedido (`decidir`). `noul` es sí/no y
 * devuelve la probabilidad de "sí"; `choice` devuelve la de cada opción.
 */
export type PreguntaDecision =
  | { tipo: 'noul'; instrucciones: string; si: string; no: string }
  | { tipo: 'choice'; instrucciones: string; opciones: Record<string, string>; ninguna: string };

/** Lo que contestó Jev a cada pregunta: de 0 a 1 (noul) o una por opción (choice). Sin respuesta legible, no está. */
export type RespuestasDecision = Record<string, number | Record<string, number>>;

/** Tope de preguntas por pedido: Jev no lo documenta, y un pedido más grande sólo suma demora. */
export const MAX_PREGUNTAS_DECISION = 16;


/**
 * Wrapper delgado sobre la Decisions API de OpenRouter. El modelo por defecto
 * es Reflex (`morph/reflex`), que reemplazó a Jev (`typesafe/jev-1.13`) porque
 * OpenRouter no lo ofrece en EE. UU. Los comentarios y nombres que dicen "Jev"
 * hablan de este modelo: usan la misma API y el mismo formato. No es un modelo
 * de chat: recibe un `state` y preguntas tipadas y devuelve probabilidades por
 * opción, sin texto. Misma forma que EmbeddingsClient: `fetch` directo, sin SDK.
 *
 * Lleva `POLITICA_DE_PROVEEDOR` como el resto: el `state` puede ser lo que
 * escribió el cliente por WhatsApp. Cambiar de modelo obliga a repetir
 * `evals/modelos-eeuu.eval.ts` (ver docs/modelo-y-zdr.md).
 */
@Injectable()
export class DecisionesClient {
  constructor(private readonly config: ConfigService<Env, true>) {}

  /** false sin OPENROUTER_API_KEY: las sugerencias salen en el orden determinista. */
  get configurado(): boolean {
    return Boolean(this.config.get('OPENROUTER_API_KEY', { infer: true }));
  }

  /**
   * Los ids de `opciones` de la que más a la que menos le puede interesar al
   * cliente según Jev, sin la opción "ninguna". Una sola pregunta `choice`:
   * se ordena por `probabilities`, no sólo por la ganadora.
   */
  async ordenar(pedido: PedidoDeEleccion): Promise<string[]> {
    const ids = Object.keys(pedido.opciones);
    if (ids.length === 0) return [];
    return ordenDeLaRespuesta(await this.consultar(pedido), ids);
  }

  /**
   * La probabilidad que Jev le da a cada opción (`none` incluida), para quien
   * necesita saber cuánta confianza tiene y no sólo el orden.
   */
  async probabilidades(pedido: PedidoDeEleccion): Promise<Record<string, number>> {
    if (Object.keys(pedido.opciones).length === 0) return {};
    const respuesta = (await this.consultar(pedido)).answers?.[PREGUNTA];
    const probabilidades: Record<string, number> = {};
    for (const [id, valor] of Object.entries(respuesta?.probabilities ?? {})) {
      if (typeof valor === 'number' && Number.isFinite(valor) && (id === 'none' || Object.hasOwn(pedido.opciones, id))) {
        probabilidades[id] = valor;
      }
    }
    return probabilidades;
  }

  /**
   * Varias preguntas sobre el mismo `estado` en un solo pedido (Jev las
   * contesta en paralelo, sin depender una de otra). Devuelve sólo lo que vino
   * legible: una pregunta sin respuesta válida no aparece.
   */
  async decidir(estado: string, preguntas: Record<string, PreguntaDecision>): Promise<RespuestasDecision> {
    const ids = Object.keys(preguntas);
    if (ids.length === 0) return {};
    if (ids.length > MAX_PREGUNTAS_DECISION) {
      throw new DecisionesError(`Hasta ${MAX_PREGUNTAS_DECISION} preguntas por pedido.`);
    }
    const questions = Object.fromEntries(Object.entries(preguntas).map(([id, pregunta]) => [id, aQuestion(pregunta)]));
    const answers = (await this.pedir(estado, questions)).answers ?? {};
    const respuestas: RespuestasDecision = {};
    for (const [id, pregunta] of Object.entries(preguntas)) {
      const leida = leerRespuesta(pregunta, answers[id]);
      if (leida !== null) respuestas[id] = leida;
    }
    return respuestas;
  }

  private consultar(pedido: PedidoDeEleccion): Promise<RespuestaDecisiones> {
    validarOpciones(Object.keys(pedido.opciones));
    return this.pedir(pedido.estado, {
      [PREGUNTA]: {
        type: 'choice',
        instructions: pedido.instrucciones,
        criteria: { ...pedido.opciones, none: pedido.ninguna },
      },
    });
  }

  private async pedir(estado: string, questions: Record<string, unknown>): Promise<RespuestaDecisiones> {
    const apiKey = this.config.get('OPENROUTER_API_KEY', { infer: true });
    if (!apiKey) {
      throw new DecisionesError('OPENROUTER_API_KEY no está configurada. Definila en api/.env (ver README).');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(this.config.get('OPENROUTER_DECISIONS_URL', { infer: true }), {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://github.com/trato-agenda',
          'X-Title': 'Trato',
        },
        body: JSON.stringify({
          model: this.config.get('OPENROUTER_DECISIONS_MODEL', { infer: true }),
          state: estado,
          questions,
          provider: POLITICA_DE_PROVEEDOR,
        }),
      });

      if (!res.ok) {
        // Sin el cuerpo: puede repetir lo que escribió el cliente.
        throw new DecisionesError(`OpenRouter respondió ${res.status} al pedir una decisión.`);
      }
      return (await res.json()) as RespuestaDecisiones;
    } catch (error) {
      if (error instanceof DecisionesError) throw error;
      if (error instanceof Error && error.name === 'AbortError') {
        throw new DecisionesError(`OpenRouter no devolvió la decisión en ${TIMEOUT_MS}ms.`);
      }
      throw new DecisionesError(`No se pudo pedir la decisión: ${resumenDeError(error)}`);
    } finally {
      clearTimeout(timeout);
    }
  }
}

function validarOpciones(ids: string[]): void {
  if (ids.length > MAX_OPCIONES_DECISION) {
    throw new DecisionesError(`Jev admite hasta ${MAX_OPCIONES_DECISION} opciones por pregunta.`);
  }
  if (ids.includes('none')) throw new DecisionesError('"none" es una opción reservada.');
}

function esProbabilidad(valor: unknown): valor is number {
  return typeof valor === 'number' && Number.isFinite(valor) && valor >= 0 && valor <= 1;
}

/** Una pregunta de `decidir`, en el formato de la Decisions API. */
function aQuestion(pregunta: PreguntaDecision): Record<string, unknown> {
  if (pregunta.tipo === 'noul') {
    return { type: 'noul', instructions: pregunta.instrucciones, criteria: { true: pregunta.si, false: pregunta.no } };
  }
  validarOpciones(Object.keys(pregunta.opciones));
  return { type: 'choice', instructions: pregunta.instrucciones, criteria: { ...pregunta.opciones, none: pregunta.ninguna } };
}

type RespuestaCruda = NonNullable<RespuestaDecisiones['answers']>[string] | undefined;

/** Lo legible de una respuesta: la probabilidad de "sí" (noul) o la de cada opción enviada (choice). Null si no hay nada. */
function leerRespuesta(pregunta: PreguntaDecision, respuesta: RespuestaCruda): number | Record<string, number> | null {
  if (!respuesta || typeof respuesta !== 'object') return null;
  if (pregunta.tipo === 'noul') return esProbabilidad(respuesta.noul) ? respuesta.noul : null;
  const crudas = respuesta.probabilities && typeof respuesta.probabilities === 'object' ? respuesta.probabilities : {};
  const probabilidades = Object.fromEntries(
    Object.entries(crudas).filter(
      (entrada): entrada is [string, number] =>
        esProbabilidad(entrada[1]) && (entrada[0] === 'none' || Object.hasOwn(pregunta.opciones, entrada[0])),
    ),
  );
  return Object.keys(probabilidades).length > 0 ? probabilidades : null;
}

/**
 * Las opciones ordenadas por probabilidad. Si la respuesta trae sólo la
 * ganadora, esa va primero y el resto queda como estaba; si no trae nada
 * reconocible, es un error (mejor el orden determinista que uno inventado).
 */
export function ordenDeLaRespuesta(respuesta: RespuestaDecisiones, ids: string[]): string[] {
  const respuestaPregunta = respuesta.answers?.[PREGUNTA];
  const crudas = respuestaPregunta?.probabilities;
  const probabilidades: Record<string, number> = {};
  if (crudas && typeof crudas === 'object') {
    for (const id of ids) {
      const valor = crudas[id];
      if (typeof valor === 'number' && Number.isFinite(valor)) probabilidades[id] = valor;
    }
  }
  const elegida = respuestaPregunta?.choice;
  if (Object.keys(probabilidades).length === 0) {
    if (typeof elegida === 'string' && ids.includes(elegida)) probabilidades[elegida] = 1;
    else if (elegida !== 'none') throw new DecisionesError('La respuesta de Jev no trae probabilidades.');
  }
  return ordenarPorProbabilidad(ids, probabilidades);
}
