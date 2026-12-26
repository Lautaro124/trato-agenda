import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { PanelAsistentes } from '../agents/asistentes.service.js';
import { ASISTENTES, NOMBRE_ASISTENTE } from '../agents/asistentes.rules.js';
import {
  AL_COMPLETAR,
  AMBITOS_TICKET,
  CLAVES_DATO,
  DATOS_TICKET,
  LARGOS_SOPORTE,
  MAX_CASOS,
  MAX_DATOS_PROPIOS,
  MAX_TIPOS_TICKET,
  type TipoTicket,
} from '../soporte/soporte.rules.js';
import type { DependenciasHerramientas } from './herramientas.js';
import { capturar, error, ok } from './herramientas-comunes.js';

/** Los mismos ids que acepta soporte.rules.ts. */
const idTipo = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Id inválido.');

export function tipoTicketParaIA(tipo: TipoTicket) {
  return {
    id: tipo.id,
    nombre: tipo.nombre,
    ambitos: tipo.ambitos,
    casos: tipo.casos,
    datos: tipo.datos,
    otros_datos: tipo.otros,
    al_completar: tipo.alCompletar,
  };
}

const camposTipo = {
  nombre: z.string().min(1).max(LARGOS_SOPORTE.nombre).describe('El problema, por ejemplo "Llegó dañado". Único en la cuenta.'),
  ambitos: z.array(z.enum(AMBITOS_TICKET)).min(1).max(AMBITOS_TICKET.length).describe('Para qué clase de compra es el problema.'),
  casos: z
    .array(
      z.object({
        dice: z.string().min(1).max(LARGOS_SOPORTE.dice).describe('Lo que cuenta el cliente.'),
        responde: z.string().min(1).max(LARGOS_SOPORTE.responde).describe('Lo que se le responde para resolverlo.'),
      }),
    )
    .max(MAX_CASOS)
    .optional()
    .describe('Casos comunes: el asistente prueba con esto antes de abrir un ticket. Reemplaza la lista entera.'),
  datos: z
    .array(z.enum(CLAVES_DATO))
    .max(CLAVES_DATO.length)
    .optional()
    .describe(
      `Qué se le pide al cliente para abrir el ticket: ${CLAVES_DATO.map((clave) => `${clave} = ${DATOS_TICKET[clave]}`).join(', ')}. ` +
        'Entre datos y otros_datos tiene que haber al menos uno. Reemplaza la lista entera.',
    ),
  otros_datos: z
    .array(z.string().min(1).max(LARGOS_SOPORTE.dato))
    .max(MAX_DATOS_PROPIOS)
    .optional()
    .describe('Datos propios del negocio, por ejemplo "Número de serie". Nunca el DNI ni otros documentos. Reemplaza la lista entera.'),
  al_completar: z
    .enum(AL_COMPLETAR)
    .optional()
    .describe('pasar (por defecto): le pasa la charla al dueño y el asistente deja de contestar en ese chat. avisar: le avisa y el asistente sigue.'),
};
const esquemaTipo = z.object(camposTipo);
type TipoEntrada = z.infer<typeof esquemaTipo>;

/** El tipo crudo que se guarda; lo valida normalizarTiposTicket en el servicio, como el de la web. */
function tipoGuardado(entrada: Partial<TipoEntrada>, base?: TipoTicket): TipoTicket {
  return {
    id: base?.id ?? randomUUID(),
    nombre: entrada.nombre ?? base?.nombre ?? '',
    ambitos: entrada.ambitos ?? base?.ambitos ?? [],
    casos: entrada.casos ?? base?.casos ?? [],
    datos: entrada.datos ?? base?.datos ?? [],
    otros: entrada.otros_datos ?? base?.otros ?? [],
    alCompletar: entrada.al_completar ?? base?.alCompletar ?? 'pasar',
  };
}

function estaPrendido(panel: PanelAsistentes): boolean {
  return panel.asistentes.some(({ id, activo }) => id === 'soporte' && activo);
}

function avisosDe(panel: PanelAsistentes): string[] {
  const prendidos = panel.asistentes.filter(({ activo }) => activo);
  const soporte = prendidos.find(({ id }) => id === 'soporte');
  if (!soporte) {
    return prendidos.some(({ id }) => id === 'ventas')
      ? []
      : ['Sin Ventas ni Soporte prendidos, las apps de IA dejan de tener acceso a la cuenta.'];
  }
  if (prendidos.length === 1 || panel.porDefecto === 'soporte' || soporte.respuestas.length > 0) return [];
  return [
    'Ninguna respuesta de las preguntas elige a Soporte, así que todavía no le llegan chats: creá o editá una pregunta de ' +
      'opciones, con alcance global, con una respuesta cuyo al_contestar.despues sea {"tipo":"asistente","asistente":"soporte"}.',
  ];
}

function panelParaIA(panel: PanelAsistentes) {
  return {
    prendido: estaPrendido(panel),
    atiende_por_defecto: panel.porDefecto,
    asistentes: panel.asistentes.map(({ id, activo, falta, respuestas }) => ({
      id,
      nombre: NOMBRE_ASISTENTE[id],
      prendido: activo,
      le_falta: falta,
      respuestas_que_lo_eligen: respuestas,
    })),
    avisos: avisosDe(panel),
  };
}

/**
 * El asistente de Soporte: prenderlo y sus tipos de ticket. Los tickets que ya
 * abrieron los clientes no se exponen: tienen datos de los chats.
 */
export function registrarSoporte(servidor: McpServer, deps: DependenciasHerramientas, userId: string): void {
  const { soporte, asistentes } = deps;

  servidor.registerTool(
    'ver_soporte',
    {
      title: 'Ver la configuración de Soporte',
      description:
        'Si el asistente de Soporte está prendido, qué otros asistentes tiene la cuenta, cuál atiende cuando no queda claro, ' +
        'con qué respuestas de las preguntas se elige a cada uno, y los tipos de ticket. No muestra los tickets de los clientes.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      capturar(async () => {
        const [panel, tipos] = await Promise.all([asistentes.panel(userId), soporte.tipos(userId)]);
        return ok({ ...panelParaIA(panel), tipos_de_ticket: tipos.map(tipoTicketParaIA) });
      }),
  );

  servidor.registerTool(
    'configurar_soporte',
    {
      title: 'Prender o apagar Soporte',
      description:
        'Prende o apaga el asistente de Soporte en el WhatsApp de la cuenta y elige si atiende cuando no queda claro qué ' +
        'necesita el cliente. La primera vez arranca con tipos de ticket de ejemplo; apagarlo no los borra. Con varios ' +
        'asistentes, los chats le llegan por las preguntas que lo eligen (crear_pregunta).',
      inputSchema: z.object({
        prendido: z.boolean().optional(),
        por_defecto: z.boolean().optional().describe('true: atiende Soporte cuando no queda claro. false: vuelve al asistente principal.'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ prendido, por_defecto }) =>
      capturar(async () => {
        if (prendido === undefined && por_defecto === undefined) return error('Decí qué cambiar: prendido o por_defecto.');
        const panel = await asistentes.panel(userId);
        const queda = prendido ?? estaPrendido(panel);
        if (por_defecto && !queda) return error('Para que Soporte atienda por defecto tiene que estar prendido.');
        const lista = ASISTENTES.filter((id) =>
          id === 'soporte' ? queda : panel.asistentes.some((asistente) => asistente.id === id && asistente.activo),
        );
        let porDefecto: string | null = panel.porDefecto;
        if (por_defecto) porDefecto = 'soporte';
        else if (por_defecto === false && porDefecto === 'soporte') porDefecto = null;
        return ok(panelParaIA(await asistentes.guardar(userId, lista, porDefecto)));
      }),
  );

  servidor.registerTool(
    'crear_tipo_ticket',
    {
      title: 'Crear un tipo de ticket',
      description:
        `Agrega un problema que atiende Soporte (hasta ${MAX_TIPOS_TICKET}): qué se responde en los casos comunes, qué datos se ` +
        'le piden al cliente y qué pasa al completarlos.',
      inputSchema: esquemaTipo,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        const tipos = await soporte.tipos(userId);
        // Guardar uno antes de prenderlo por primera vez dejaría a la cuenta sin los de ejemplo.
        if (tipos.length === 0 && !estaPrendido(await asistentes.panel(userId))) {
          return error('Primero prendé Soporte con configurar_soporte: arranca con tipos de ticket de ejemplo.');
        }
        const nuevo = tipoGuardado(entrada);
        const guardados = await soporte.guardarTipos(userId, [...tipos, nuevo]);
        const creado = guardados.find(({ id }) => id === nuevo.id);
        return ok(creado ? tipoTicketParaIA(creado) : { creado: true });
      }),
  );

  servidor.registerTool(
    'editar_tipo_ticket',
    {
      title: 'Editar un tipo de ticket',
      description: 'Cambia sólo los campos que se manden (los ids salen de ver_soporte). Los tickets ya abiertos no cambian.',
      inputSchema: esquemaTipo.partial().extend({ id: idTipo }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ id, ...cambios }) =>
      capturar(async () => {
        const tipos = await soporte.tipos(userId);
        const actual = tipos.find((tipo) => tipo.id === id);
        if (!actual) return error('No existe ese tipo de ticket.');
        const editado = tipoGuardado(cambios, actual);
        const guardados = await soporte.guardarTipos(userId, tipos.map((tipo) => (tipo.id === id ? editado : tipo)));
        const final = guardados.find((tipo) => tipo.id === id);
        return ok(final ? tipoTicketParaIA(final) : { editado: true });
      }),
  );

  servidor.registerTool(
    'eliminar_tipo_ticket',
    {
      title: 'Borrar un tipo de ticket',
      description: 'Soporte deja de abrir tickets de ese problema. Los que ya abrió quedan como están.',
      inputSchema: z.object({ id: idTipo }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ id }) =>
      capturar(async () => {
        const tipos = await soporte.tipos(userId);
        const actual = tipos.find((tipo) => tipo.id === id);
        if (!actual) return error('No existe ese tipo de ticket.');
        await soporte.guardarTipos(userId, tipos.filter((tipo) => tipo.id !== id));
        return ok({ eliminado: true, id, nombre: actual.nombre });
      }),
  );
}
