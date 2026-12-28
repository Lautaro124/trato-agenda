import { z } from 'zod';
import { LARGO_MAX_CONSULTA } from '../../notificaciones/avisos.js';
import { LARGOS_SOPORTE } from '../../soporte/soporte.rules.js';
import type { EsquemaHerramienta } from '../conversation-tools.js';
import { ESQUEMA_ACEPTAR_RETENCION, ESQUEMA_OFRECER_RETENCION } from '../retencion-de-suscripcion.js';
import { ESQUEMA_BAJA } from '../ventas/ventas-tools.js';

export const HERRAMIENTA_TICKET = 'abrir_ticket';
export const HERRAMIENTA_DERIVAR = 'derivar_consulta';

export const esquemaAbrirTicket = z.object({
  tipoId: z.string().max(40).describe('El id [ticket …] del tipo que corresponde al problema.'),
  resumen: z.string().min(1).max(LARGOS_SOPORTE.resumen).describe('Qué le pasa al cliente, en una oración, para el equipo.'),
  datos: z
    .array(
      z.object({
        dato: z.string().max(LARGOS_SOPORTE.dato).describe('El nombre del dato, tal cual figura en el tipo de ticket.'),
        valor: z.string().max(LARGOS_SOPORTE.valor).describe('Lo que dijo el cliente. Nunca lo inventes ni lo completes vos.'),
      }),
    )
    .max(20)
    .describe('Los datos que pide el tipo de ticket. La foto no va acá: el sistema ve si la mandó.'),
  producto: z
    .string()
    .max(LARGOS_SOPORTE.producto)
    .optional()
    .describe(
      'El nombre del producto con el problema: tal cual figura en sus pedidos o, si no está ahí, como lo dijo el cliente. ' +
        'Si el problema no es de un producto o no sabés cuál es, no lo mandes ni se lo preguntes sólo por esto.',
    ),
  otroProblema: z
    .boolean()
    .optional()
    .describe('true sólo si ya hay un ticket abierto de ese tipo y el cliente habla de un problema distinto.'),
});

export const esquemaDerivar = z.object({
  resumen: z.string().min(1).max(LARGO_MAX_CONSULTA).describe('Qué necesita el cliente, en una oración, para el equipo.'),
});

export const ESQUEMAS_SOPORTE = {
  [HERRAMIENTA_TICKET]: {
    name: HERRAMIENTA_TICKET,
    description:
      'Abre un ticket con el problema del cliente para que lo siga el equipo. Usala cuando los casos comunes no lo ' +
      'resolvieron y ya tenés todos los datos que pide ese tipo de ticket. Si falta alguno, te dice cuál.',
    schema: esquemaAbrirTicket,
  },
  [HERRAMIENTA_DERIVAR]: {
    name: HERRAMIENTA_DERIVAR,
    description:
      'Le avisa al equipo una consulta que no entra en ningún tipo de ticket, o que el cliente quiere hablar con una ' +
      'persona. El equipo le contesta por este chat.',
    schema: esquemaDerivar,
  },
} as const satisfies Record<string, EsquemaHerramienta>;

/** Sin tipos de ticket cargados sólo queda avisarle al equipo; con una suscripción, también darla de baja. */
export function herramientasDeSoporte(hayTipos: boolean, haySuscripciones: boolean, retencionActiva = false): EsquemaHerramienta[] {
  return [
    ...(hayTipos ? Object.values(ESQUEMAS_SOPORTE) : [ESQUEMAS_SOPORTE[HERRAMIENTA_DERIVAR]]),
    ...(haySuscripciones ? [ESQUEMA_BAJA] : []),
    ...(haySuscripciones && retencionActiva ? [ESQUEMA_OFRECER_RETENCION, ESQUEMA_ACEPTAR_RETENCION] : []),
  ];
}
