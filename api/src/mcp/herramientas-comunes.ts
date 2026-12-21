import { HttpException } from '@nestjs/common';
import { plainToInstance, type ClassConstructor } from 'class-transformer';
import { validate } from 'class-validator';
import { CondicionesInvalidasError } from '../comercio/condiciones-pago.service.js';
import { ZonaInvalidaError } from '../envios/envios.service.js';

export type Resultado = {
  content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }>;
  isError?: boolean;
};

export function ok(datos: unknown): Resultado {
  return { content: [{ type: 'text', text: JSON.stringify(datos) }] };
}

export function error(mensaje: string): Resultado {
  return { content: [{ type: 'text', text: mensaje }], isError: true };
}

/** Un error de negocio que se le explica a la IA tal cual (lo que no se pudo y por qué). */
export class ErrorParaIA extends Error {}

/**
 * Los errores de negocio de los servicios (HttpException con mensajes en
 * español, pensados para el dueño) vuelven a la IA como resultado con error:
 * así se los puede explicar. Cualquier otro error sube y lo maneja el SDK.
 */
export function mensajeDeError(e: unknown): string | null {
  if (e instanceof ErrorParaIA || e instanceof CondicionesInvalidasError || e instanceof ZonaInvalidaError) return e.message;
  if (!(e instanceof HttpException)) return null;
  const respuesta = e.getResponse();
  if (typeof respuesta === 'string') return respuesta;
  const mensaje = (respuesta as { message?: unknown }).message;
  if (Array.isArray(mensaje)) return mensaje.join('. ');
  return typeof mensaje === 'string' ? mensaje : e.message;
}

export async function capturar<T extends Resultado>(
  accion: () => Promise<T>,
): Promise<T | Resultado> {
  try {
    return await accion();
  } catch (e) {
    const mensaje = mensajeDeError(e);
    if (mensaje === null) throw e;
    return error(mensaje);
  }
}

/** Valida contra el mismo DTO que usa la web: mismas reglas por los dos caminos. */
export async function dtoValido<T extends object>(clase: ClassConstructor<T>, datos: Record<string, unknown>): Promise<T | string> {
  const dto = plainToInstance(clase, datos);
  const errores = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
  if (errores.length === 0) return dto;
  return errores
    .flatMap((e) => [...Object.values(e.constraints ?? {}), ...(e.children ?? []).flatMap((h) => Object.values(h.constraints ?? {}))])
    .join('. ');
}

/** Unidades de la moneda (lo que manda la IA) a centavos (lo que guarda la API). */
export function aCentavos(unidades: number): number {
  return Math.round(unidades * 100);
}
