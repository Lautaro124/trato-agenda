import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { tipoAsistenteDe, type TipoAsistente } from '../agents/agent-catalog.js';
import { LocalPresencialDto } from '../agents/agents.types.js';
import {
  DIAS_SEMANA,
  LARGO_MAX_COMO_LLEGAR,
  LARGO_MAX_DIRECCION,
  LARGO_MAX_EMAIL,
  LARGO_MAX_ENLACE,
  LARGO_MAX_WEB,
  LARGO_MIN_DIRECCION,
  leerLocal,
  MAX_FRANJAS,
  TIPOS_LUGAR,
  type LocalPresencial,
} from '../agents/local.js';
import { leerMensajes, MAX_CARACTERES_MENSAJE, MENSAJES_POR_TIPO } from '../agents/mensajes.rules.js';
import type { Agent } from '../generated/prisma/client.js';
import type { DependenciasHerramientas } from './herramientas.js';
import { capturar, dtoValido, error, ErrorParaIA, ok } from './herramientas-comunes.js';

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

const esquemaPerfil = z.object({
  nombre_negocio: z.string().trim().min(2).max(80).optional().describe('Nombre del negocio o de la persona que atiende.'),
  nombre_asistente: z.string().trim().min(2).max(40).optional().describe('Con qué nombre se presenta el asistente.'),
  tiene_local: z
    .boolean()
    .optional()
    .describe('Si tiene un lugar fijo donde atiende. false borra la dirección, los horarios y el retiro, pero no el contacto.'),
  lugar: z.enum(TIPOS_LUGAR).optional().describe('Sólo si el asistente principal es Calendario: local o consultorio, o su casa.'),
  direccion: z.string().trim().min(LARGO_MIN_DIRECCION).max(LARGO_MAX_DIRECCION).nullable().optional().describe('null la quita.'),
  enlace_ubicacion: z.string().max(LARGO_MAX_ENLACE).nullable().optional().describe('Link https del mapa. null lo quita.'),
  como_llegar: z.string().max(LARGO_MAX_COMO_LLEGAR).nullable().optional().describe('Sólo Ventas: referencias para llegar. null lo quita.'),
  horarios: z
    .array(z.object({ dia: z.enum(DIAS_SEMANA), desde: z.string().regex(HORA), hasta: z.string().regex(HORA) }))
    .max(MAX_FRANJAS)
    .optional()
    .describe('Sólo Ventas: cuándo abre el local, en HH:MM. Reemplaza la lista entera. No cambia cuándo contesta el asistente.'),
  retiro_en_local: z.boolean().optional().describe('Sólo Ventas: si se puede retirar el pedido en el local.'),
  web: z.string().max(LARGO_MAX_WEB).nullable().optional().describe('Sólo Ventas: página https. null la quita.'),
  instagram: z.string().max(31).nullable().optional().describe('Sólo Ventas: usuario, con o sin arroba. null lo quita.'),
  telefono: z.string().max(26).nullable().optional().describe('Sólo Ventas: teléfono que se le da a los clientes. null lo quita.'),
  email: z.string().max(LARGO_MAX_EMAIL).nullable().optional().describe('Sólo Ventas: email que se le da a los clientes. null lo quita.'),
});
type PerfilEntrada = z.infer<typeof esquemaPerfil>;

const DEL_LOCAL = ['lugar', 'direccion', 'enlace_ubicacion', 'como_llegar', 'horarios', 'retiro_en_local'] as const;
const DE_CONTACTO = ['web', 'instagram', 'telefono', 'email'] as const;
const SOLO_VENTAS = ['como_llegar', 'horarios', 'retiro_en_local', ...DE_CONTACTO] as const;

function asistenteParaIA(agent: Agent) {
  const principal = tipoAsistenteDe(agent);
  const local = leerLocal(agent, principal);
  const saludo = leerMensajes(agent).saludo;
  const contacto = local?.contacto;
  return {
    asistente_principal: principal === 'ventas' ? 'Ventas' : 'Calendario',
    nombre_negocio: agent.nombreTitular,
    nombre_asistente: agent.nombreBot,
    // null: nunca lo cargó, y el asistente le pasa esas consultas al dueño.
    tiene_local: local?.tieneLocal ?? null,
    direccion: local?.direccion ?? null,
    enlace_ubicacion: local?.enlaceUbicacion ?? null,
    ...(principal === 'ventas'
      ? {
          como_llegar: local?.comoLlegar ?? null,
          horarios: local?.horarios ?? [],
          retiro_en_local: local?.retiroEnLocal ?? false,
          web: contacto?.web ?? null,
          instagram: contacto?.instagram ?? null,
          telefono: contacto?.telefono ?? null,
          email: contacto?.email ?? null,
        }
      : { lugar: local?.lugar ?? null }),
    saludo: {
      modo: saludo?.modo === 'propio' ? 'propio' : 'automatico',
      texto: saludo?.modo === 'propio' ? saludo.texto : null,
      datos_disponibles: (MENSAJES_POR_TIPO[principal].saludo?.variables ?? []).map((variable) => `{${variable}}`),
    },
  };
}

/** El local entero que se guarda: lo de antes con los cambios encima. null = no se toca. */
function localDe(entrada: PerfilEntrada, actual: LocalPresencial | null, principal: TipoAsistente): Record<string, unknown> | null {
  const vino = (campo: keyof PerfilEntrada) => entrada[campo] !== undefined;
  const deOtro = principal === 'ventas' ? (vino('lugar') ? 'lugar' : undefined) : SOLO_VENTAS.find(vino);
  if (deOtro) throw new ErrorParaIA(`${deOtro} no se usa cuando el asistente principal es ${principal === 'ventas' ? 'Ventas' : 'Calendario'}.`);
  if (!vino('tiene_local') && ![...DEL_LOCAL, ...DE_CONTACTO].some(vino)) return null;

  const tieneLocal = entrada.tiene_local ?? actual?.tieneLocal;
  // Sin saberlo no se guarda: el asistente pasaría a decir que no hay local.
  if (tieneLocal === undefined) throw new ErrorParaIA('Preguntale al dueño si tiene un local o lugar fijo y mandá también tiene_local.');
  if (!tieneLocal && DEL_LOCAL.some(vino)) throw new ErrorParaIA('Para cargar los datos del lugar mandá también tiene_local en true.');

  const elegir = <T>(nuevo: T | null | undefined, previo: T | undefined) => (nuevo === undefined ? previo : (nuevo ?? undefined));
  const contacto = Object.fromEntries(
    DE_CONTACTO.flatMap((campo) => {
      const valor = elegir(entrada[campo], actual?.contacto?.[campo]);
      return valor ? [[campo, valor]] : [];
    }),
  );
  const local = {
    tieneLocal,
    lugar: elegir(entrada.lugar, actual?.lugar),
    direccion: elegir(entrada.direccion, actual?.direccion),
    enlaceUbicacion: elegir(entrada.enlace_ubicacion, actual?.enlaceUbicacion) || undefined,
    comoLlegar: elegir(entrada.como_llegar, actual?.comoLlegar),
    horarios: entrada.horarios ?? actual?.horarios,
    retiroEnLocal: entrada.retiro_en_local ?? actual?.retiroEnLocal,
    contacto: Object.keys(contacto).length > 0 ? contacto : undefined,
  };
  return Object.fromEntries(Object.entries(local).filter(([, valor]) => valor !== undefined));
}

/** El perfil comercial y el saludo del asistente. Los usan todos los asistentes de la cuenta. */
export function registrarAsistente(servidor: McpServer, { agentes }: DependenciasHerramientas, userId: string): void {
  const obtener = async (): Promise<Agent> => {
    const agent = await agentes.findByUserId(userId);
    if (!agent) throw new ErrorParaIA('La cuenta todavía no configuró su asistente.');
    return agent;
  };

  servidor.registerTool(
    'ver_perfil_comercial',
    {
      title: 'Ver el perfil comercial y el saludo',
      description:
        'El nombre del negocio y del asistente, si tiene local, dónde queda, los datos de contacto que se les dan a los clientes ' +
        'y el saludo.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => capturar(async () => ok(asistenteParaIA(await obtener()))),
  );

  servidor.registerTool(
    'editar_perfil_comercial',
    {
      title: 'Editar el perfil comercial',
      description:
        'Cambia sólo los campos que se manden: el nombre del negocio y del asistente, el local y los datos de contacto. ' +
        'El asistente se los dice a los clientes: usá los que dio el dueño, no los inventes.',
      inputSchema: esquemaPerfil,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        if (Object.values(entrada).every((valor) => valor === undefined)) return error('Decí qué cambiar.');
        const agent = await obtener();
        const principal = tipoAsistenteDe(agent);
        const crudo = localDe(entrada, leerLocal(agent, principal), principal);
        const local = crudo ? await dtoValido(LocalPresencialDto, crudo) : undefined;
        if (typeof local === 'string') return error(local || 'Los datos del local no son válidos.');
        const guardado = await agentes.actualizarPerfil(userId, {
          nombreTitular: entrada.nombre_negocio,
          nombreBot: entrada.nombre_asistente,
          local,
        });
        return ok(asistenteParaIA(guardado));
      }),
  );

  servidor.registerTool(
    'editar_saludo',
    {
      title: 'Editar el saludo',
      description:
        'El primer mensaje que manda el asistente en cada charla. Puede llevar los datos_disponibles que muestra ' +
        'ver_perfil_comercial, por ejemplo {asistente}, y se completan solos.',
      inputSchema: z.object({
        texto: z
          .string()
          .max(MAX_CARACTERES_MENSAJE)
          .nullable()
          .describe('El saludo tal cual se manda. null vuelve al automático: lo redacta el asistente.'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ texto }) =>
      capturar(async () => {
        // En automático se conserva el texto que había, como en la web, por si lo quiere volver a usar.
        const saludo =
          texto === null
            ? { modo: 'auto' as const, texto: leerMensajes(await obtener()).saludo?.texto ?? '' }
            : { modo: 'propio' as const, texto };
        return ok(asistenteParaIA(await agentes.actualizarMensajes(userId, { saludo })));
      }),
  );
}
