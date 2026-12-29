/**
 * La retención de una suscripción desde el chat, igual para Ventas y Soporte:
 * antes de darla de baja, el asistente pregunta el motivo y ofrece rebajas de
 * a un escalón. Qué se ofrece, con qué topes y cuánto paga el cliente lo decide
 * el código (comercio/retencion.service.ts): el modelo sólo transmite.
 */
import { z } from 'zod';
import { formatearMonto } from '../comercio/catalogo.rules.js';
import { CATALOGO_MOTIVOS, guiaDelMotivo, MOTIVOS_RETENCION } from '../comercio/retencion.rules.js';
import type { ResultadoAceptar, ResultadoOferta, RetencionService } from '../comercio/retencion.service.js';
import type { EsquemaHerramienta } from './conversation-tools.js';

export const HERRAMIENTA_OFRECER_RETENCION = 'ofrecer_retencion';
export const HERRAMIENTA_ACEPTAR_RETENCION = 'aplicar_retencion';

export const ESQUEMA_OFRECER_RETENCION = {
  name: HERRAMIENTA_OFRECER_RETENCION,
  description:
    'Devuelve la oferta que le podés hacer a un cliente que quiere dar de baja su suscripción. Llamala después de ' +
    'preguntarle por qué se va, con ese motivo. Si rechaza la oferta, volvé a llamarla: te da la siguiente, si hay.',
  schema: z.object({
    suscripcionId: z.string().describe('El id [suscripcion …] que figura en las suscripciones de este cliente.'),
    motivo: z
      .enum(MOTIVOS_RETENCION)
      .describe(
        `Por qué se quiere ir: ${MOTIVOS_RETENCION.map((clave) => `${clave} (${CATALOGO_MOTIVOS[clave].nombre.toLowerCase()})`).join(', ')}.`,
      ),
  }),
} satisfies EsquemaHerramienta;

export const ESQUEMA_ACEPTAR_RETENCION = {
  name: HERRAMIENTA_ACEPTAR_RETENCION,
  description:
    'Aplica la última oferta de ofrecer_retencion en Mercado Pago. Sólo si el cliente dijo que la acepta: le cambia lo que paga.',
  schema: z.object({
    suscripcionId: z.string().describe('El id [suscripcion …] de la suscripción a la que le aceptó la oferta.'),
  }),
} satisfies EsquemaHerramienta;

/** Las reglas para el prompt, junto a las suscripciones del cliente. */
export const BLOQUE_RETENCION =
  'Si quiere dar de baja una suscripción activa, antes de cancelarla:\n' +
  '1. Preguntale por qué se quiere ir, con una sola pregunta abierta.\n' +
  '2. Con lo que te dice, llamá ofrecer_retencion con el motivo y contale la oferta tal cual te la devuelve. Los ' +
  'descuentos y los precios salen de ahí: no inventes otros ni los redondees.\n' +
  '3. Si la acepta, llamá aplicar_retencion. Si la rechaza, volvé a llamar ofrecer_retencion: si hay otra, ofrecésela.\n' +
  '4. Cuando ya no haya más ofertas, o si te pide claramente que lo des de baja sin ofertas, confirmá y usá ' +
  'cancelar_suscripcion. Una oferta por mensaje, sin presionarlo ni hacerlo sentir culpable.';

type DepsRetencion = Pick<RetencionService, 'ofrecer' | 'aceptar'> | undefined;
type Datos = { userId: string; conversationId: string; suscripcionId: string };

const RAZONES: Record<string, string> = {
  apagada: 'La cuenta no ofrece rebajas para retener.',
  no_activa: 'Esa suscripción no está activa: no tiene rebaja.',
  rebaja_vigente: 'Ya tiene una rebaja vigente: no se le puede dar otra.',
  pocos_cobros: 'Todavía lleva pocos cobros para recibir una rebaja.',
  rebaja_reciente: 'Ya recibió una rebaja hace poco: no se le puede dar otra todavía.',
  sin_escalones: 'No hay ofertas cargadas para ese motivo.',
};

export function textoDeOferta(resultado: ResultadoOferta): string {
  switch (resultado.tipo) {
    case 'no_es_suya':
      return 'Este cliente no tiene esa suscripción: usá el id [suscripcion …] de las suyas.';
    case 'sin_oferta':
      return (
        `${RAZONES[resultado.razon] ?? 'No hay oferta para este cliente.'} No le ofrezcas descuentos ni le digas por qué: ` +
        'si confirma que se quiere ir, seguí con la baja.'
      );
    case 'sin_mas':
      return 'Ya le ofreciste todo lo que se puede. No le ofrezcas nada más: si confirma que se quiere ir, seguí con la baja.';
    case 'oferta': {
      const lista = formatearMonto(resultado.precioListaCentavos, resultado.moneda);
      const rebajado = formatearMonto(resultado.precioRebajadoCentavos, resultado.moneda);
      const cobros = resultado.cobros === 1 ? 'el próximo cobro' : `los próximos ${resultado.cobros} cobros`;
      const despues = resultado.ultimo
        ? 'Es la última oferta: si la rechaza, no hay otra.'
        : 'Si la rechaza, podés volver a llamar ofrecer_retencion.';
      return (
        `Oferta: ${resultado.porcentaje}% de descuento en ${cobros}. Pagaría ${rebajado} en vez de ${lista}; después ` +
        `vuelve a ${lista}. Contáselo así y preguntale si le sirve. ${despues} ${guiaDelMotivo(resultado.motivo)}`
      );
    }
  }
}

export function textoDeAceptar(resultado: ResultadoAceptar): string {
  switch (resultado.tipo) {
    case 'sin_oferta':
      return 'No hay una oferta pendiente para esa suscripción: llamá antes ofrecer_retencion.';
    case 'fallo':
      return (
        'Mercado Pago no aceptó el cambio de precio y le sigue cobrando lo de siempre: no le digas que quedó aplicada. ' +
        'Pasáselo al equipo con derivar_consulta.'
      );
    case 'aplicada': {
      const rebajado = formatearMonto(resultado.precioRebajadoCentavos, resultado.moneda);
      const lista = formatearMonto(resultado.precioListaCentavos, resultado.moneda);
      const cobros = resultado.cobros === 1 ? 'el próximo cobro' : `los próximos ${resultado.cobros} cobros`;
      return (
        `Listo, quedó aplicada: en ${cobros} paga ${rebajado} y después vuelve a ${lista}. La suscripción sigue activa. ` +
        'Contáselo y agradecele que se quede.'
      );
    }
  }
}

export async function ofrecerRetencion(retencion: DepsRetencion, datos: Datos, motivo: string): Promise<string> {
  if (!retencion) return textoDeOferta({ tipo: 'sin_oferta', razon: 'apagada' });
  return textoDeOferta(await retencion.ofrecer({ ...datos, motivo }));
}

export async function aceptarRetencion(retencion: DepsRetencion, datos: Datos): Promise<string> {
  if (!retencion) return textoDeAceptar({ tipo: 'sin_oferta' });
  return textoDeAceptar(await retencion.aceptar(datos));
}

/** Si el cliente tiene alguna suscripción a la que se le puede ofrecer una rebaja. */
export function puedeRetener(suscripciones: Array<{ estado: string }> | undefined, retencionActiva: boolean): boolean {
  return retencionActiva && (suscripciones ?? []).some((suscripcion) => suscripcion.estado === 'activa');
}
