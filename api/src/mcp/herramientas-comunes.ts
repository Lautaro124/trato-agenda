import { HttpException } from '@nestjs/common';
import type { InputRequiredResult, ServerContext } from '@modelcontextprotocol/server';
import { plainToInstance, type ClassConstructor } from 'class-transformer';
import { validate } from 'class-validator';
import { CondicionesInvalidasError } from '../comercio/condiciones-pago.service.js';
import type { Aprobaciones } from './aprobaciones.service.js';
import { RECHAZADA, type Confirmaciones, type ModoConfirmacion } from './confirmacion.js';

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
  if (e instanceof ErrorParaIA || e instanceof CondicionesInvalidasError) return e.message;
  if (!(e instanceof HttpException)) return null;
  const respuesta = e.getResponse();
  if (typeof respuesta === 'string') return respuesta;
  const mensaje = (respuesta as { message?: unknown }).message;
  if (Array.isArray(mensaje)) return mensaje.join('. ');
  return typeof mensaje === 'string' ? mensaje : e.message;
}

export async function capturar<T extends Resultado | InputRequiredResult>(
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

/** Lo que necesita una herramienta que cambia algo para pedir permiso. */
export type Permiso = {
  confirmaciones: Confirmaciones;
  aprobaciones: Aprobaciones;
  userId: string;
  conexionId: string;
  ctx: Pick<ServerContext, 'mcpReq'>;
  /** Formulario de la app o link de Trato (`modoDeConfirmacion`). */
  modo: ModoConfirmacion;
};

/** Lo que vuelve a la IA mientras el dueño no confirma por el link. Nada se cambió todavía. */
export function pendienteDeEnlace(herramienta: string, url: string, expiraAt: Date): Resultado {
  return ok({
    estado: 'confirmacion_pendiente',
    cambio_hecho: false,
    link: url,
    vence: expiraAt.toISOString(),
    instrucciones:
      'Todavía no hice ningún cambio. Pasale este link al usuario para que lo confirme en Trato (vence en 10 minutos). ' +
      `Cuando te diga que lo confirmó, volvé a llamar a ${herramienta} con exactamente los mismos argumentos. ` +
      'No lo reintentes antes ni cambies los argumentos: sería otro pedido de confirmación.',
  });
}

/**
 * Corre `accion` sólo si el usuario lo confirmó: en el formulario de la app
 * (modo nativo) o en el link de Trato (modo enlace). `mensaje` (lo que va a
 * pasar, dicho para el dueño) se arma recién cuando hay que preguntar. Antes
 * de confirmar no se escribe nada ni se sale a la red.
 */
export async function conPermiso(
  permiso: Permiso,
  herramienta: string,
  args: unknown,
  mensaje: () => string | Promise<string>,
  accion: () => Promise<Resultado>,
): Promise<Resultado | InputRequiredResult> {
  const { confirmaciones, aprobaciones, userId, conexionId, ctx, modo } = permiso;
  if (modo === 'enlace') {
    const revision = await aprobaciones.revisar({ userId, conexionId, herramienta, args, mensaje });
    if (revision.estado === 'confirmada') return accion();
    if (revision.estado === 'rechazada') return error(RECHAZADA);
    return pendienteDeEnlace(herramienta, revision.url, revision.expiraAt);
  }
  switch (confirmaciones.revisar(ctx, userId, herramienta, args)) {
    case 'confirmada':
      return accion();
    case 'rechazada':
      return error(RECHAZADA);
    case 'sin_soporte':
    case 'preguntar':
      // En modo nativo la app declaró elicitation: se le pide el formulario.
      return confirmaciones.pedido(userId, herramienta, args, await mensaje());
  }
}

/** Un nombre del dueño entre comillas, recortado, para el mensaje de confirmación. */
export function citar(texto: string, largo = 80): string {
  const limpio = texto.replace(/\s+/g, ' ').trim();
  const recortado = limpio.length <= largo ? limpio : limpio.slice(0, largo - 1) + '…';
  return `“${recortado}”`;
}

/** Unidades de la moneda (lo que manda la IA) a centavos (lo que guarda la API). */
export function aCentavos(unidades: number): number {
  return Math.round(unidades * 100);
}
