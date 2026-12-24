import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  ALCANCES_PREGUNTA,
  LARGOS_PREGUNTA,
  MOMENTO_POR_DEFECTO,
  MOMENTOS_PREGUNTA,
  MAX_OPCIONES_TOTAL,
  MAX_PREGUNTAS,
  MAX_PRODUCTOS_POR_PREGUNTA,
  TIPOS_PREGUNTA,
  type OpcionPregunta,
  type PreguntaPedido,
  type ReaccionPregunta,
} from '../comercio/preguntas-pedido.rules.js';
import { ASISTENTES } from '../agents/asistentes.rules.js';
import type { DependenciasHerramientas } from './herramientas.js';
import { capturar, error, ok } from './herramientas-comunes.js';

/** Ids de preguntas y opciones: los mismos que acepta preguntas-pedido.rules.ts. */
const idLocal = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Id inválido.');
const idProducto = z.string().min(1).max(64);

function reaccionParaIA(reaccion: ReaccionPregunta | null) {
  if (!reaccion) return null;
  const { respuesta, accion } = reaccion;
  return {
    texto_fijo: respuesta?.tipo === 'fija' ? respuesta.texto : null,
    intencion: respuesta?.tipo === 'asistente' ? respuesta.intencion : null,
    tiene_imagen: Boolean(respuesta?.imagenId),
    despues: {
      tipo: accion.tipo,
      ...(accion.tipo === 'pregunta' ? { pregunta_id: accion.preguntaId } : {}),
      ...(accion.tipo === 'productos' ? { categoria: accion.categoria } : {}),
      ...(accion.tipo === 'asistente' ? { asistente: accion.asistente } : {}),
      ...(accion.tipo === 'etiqueta' ? { etiqueta_id: accion.etiquetaId } : {}),
    },
  };
}

export function preguntaParaIA(p: PreguntaPedido) {
  return {
    id: p.id,
    texto: p.texto,
    tipo: p.tipo,
    momento: p.momento,
    obligatoria: p.obligatoria,
    alcance: p.alcance,
    productos: p.productos,
    ayuda: p.ayuda,
    depende_de: p.dependeDe ? { pregunta_id: p.dependeDe.preguntaId, si_respuestas: p.dependeDe.siRespuestas } : null,
    opciones: p.opciones.map((o) => ({ id: o.id, texto: o.texto, solo_si: o.soloSi, tiene_imagen: o.imagenId !== null, al_contestar: reaccionParaIA(o.reaccion) })),
    otra: p.otra,
    al_contestar: reaccionParaIA(p.reaccion),
    tiene_imagen: p.imagenId !== null,
  };
}

const alContestar = z
  .object({
    texto_fijo: z.string().max(LARGOS_PREGUNTA.fija).nullable().optional().describe('Se le manda al cliente tal cual.'),
    intencion: z
      .string()
      .max(LARGOS_PREGUNTA.intencion)
      .nullable()
      .optional()
      .describe('En vez del texto fijo, contesta el asistente con esta intención, por ejemplo "Ayudarlo a elegir según lo que contó".'),
    despues: z
      .object({
        tipo: z
          .enum(['seguir', 'pregunta', 'productos', 'derivar', 'asistente', 'etiqueta'])
          .describe(
            'seguir: sigue la charla. pregunta: hace otra. productos: muestra una categoría. derivar: le pasa la charla al ' +
              'dueño y el asistente deja de contestar en ese chat. asistente: sigue la charla otro de los asistentes de la ' +
              'cuenta (se prenden en la web, en Tus asistentes). etiqueta: le pone una etiqueta al chat (los ids se ven ' +
              'en ver_preguntas; una nueva se elige desde la web).',
          ),
        pregunta_id: idLocal.optional().describe('Con pregunta: cuál.'),
        categoria: z.string().max(LARGOS_PREGUNTA.categoria).optional().describe('Con productos: una de listar_categorias.'),
        asistente: z.enum(ASISTENTES).optional().describe('Con asistente: cuál. agenda es el de Calendario.'),
        etiqueta_id: idLocal.optional().describe('Con etiqueta: cuál.'),
      })
      .optional(),
  })
  .nullable()
  .optional();
type AlContestar = z.infer<typeof alContestar>;

const opcion = z.object({
  id: idLocal.optional().describe('Para editar una opción que ya existe (conserva su imagen). Sin id, es nueva.'),
  texto: z.string().min(1).max(LARGOS_PREGUNTA.opcion),
  solo_si: z
    .array(idLocal)
    .max(MAX_OPCIONES_TOTAL)
    .optional()
    .describe('Sólo en preguntas que dependen de otra: ids de opciones de la anterior para las que vale. Vacío = siempre.'),
  al_contestar: alContestar.describe('Qué pasa si elige esta opción. Sin esto, una opción con id conserva lo que tenía; null lo quita.'),
});

const camposPregunta = {
  texto: z.string().min(1).max(LARGOS_PREGUNTA.texto).describe('Lo que se le pregunta al cliente, por ejemplo "¿Qué color querés?".'),
  tipo: z.enum(TIPOS_PREGUNTA).describe('opciones: elige de una lista. texto: respuesta libre (queda como nota del pedido).'),
  momento: z
    .enum(MOMENTOS_PREGUNTA)
    .optional()
    .describe(
      'Cuándo se hace. inicio: en los primeros mensajes (sólo con alcance global). producto: cuando pregunta por un ' +
        'producto. pedido: al armar el pedido (por defecto). cierre: justo antes de confirmarlo.',
    ),
  obligatoria: z.boolean().optional().describe('false por defecto.'),
  alcance: z
    .enum(ALCANCES_PREGUNTA)
    .optional()
    .describe('global: una vez por pedido. producto: por cada producto de la lista. Una que depende de otra hereda el de la anterior.'),
  productos: z.array(idProducto).max(MAX_PRODUCTOS_POR_PREGUNTA).optional().describe('Ids de productos, sólo con alcance producto.'),
  ayuda: z.string().max(LARGOS_PREGUNTA.ayuda).nullable().optional().describe('Sólo en las de texto: una pista para el cliente.'),
  depende_de: z
    .object({
      pregunta_id: idLocal.describe('Una pregunta de opciones que esté antes en la lista.'),
      si_respuestas: z.array(idLocal).max(MAX_OPCIONES_TOTAL).optional().describe('Ids de opciones que la activan. Vacío = cualquiera.'),
    })
    .nullable()
    .optional()
    .describe('Se hace sólo si en esa pregunta eligió una opción. null la vuelve independiente.'),
  opciones: z.array(opcion).max(MAX_OPCIONES_TOTAL).optional().describe('Necesarias en las de tipo opciones. Reemplaza la lista entera.'),
  otra: z
    .object({ etiqueta: z.string().max(LARGOS_PREGUNTA.etiqueta).optional().describe('Cómo se ofrece, por ejemplo "Personalizar".') })
    .nullable()
    .optional()
    .describe('Acepta un pedido especial fuera de las opciones. null lo quita.'),
  al_contestar: alContestar.describe('Sólo en las de texto: qué pasa cuando contesta. null lo quita.'),
  posicion: z
    .number()
    .int()
    .min(1)
    .max(MAX_PREGUNTAS)
    .optional()
    .describe('Lugar en el orden de las preguntas (1 = primera); entre momentos distintos manda el momento. Sin esto, una nueva va al final y una editada no se mueve.'),
};
const esquemaPregunta = z.object(camposPregunta);
type PreguntaEntrada = z.infer<typeof esquemaPregunta>;

/** Lo que manda la app de IA, crudo: lo valida normalizarPreguntas al guardar, igual que lo de la web. */
function reaccionGuardada(entrada: AlContestar, base: ReaccionPregunta | null): ReaccionPregunta | null {
  if (entrada === undefined) return base;
  if (entrada === null) return null;
  const { tipo = 'seguir', pregunta_id = '', categoria = '', etiqueta_id = '', asistente } = entrada.despues ?? {};
  // La imagen se carga en la web: cambiar el texto o la intención no la saca.
  const imagenId = base?.respuesta?.imagenId ?? null;
  let respuesta: ReaccionPregunta['respuesta'] = null;
  if (entrada.texto_fijo) respuesta = { tipo: 'fija', texto: entrada.texto_fijo, imagenId };
  else if (entrada.intencion) respuesta = { tipo: 'asistente', intencion: entrada.intencion, imagenId };
  switch (tipo) {
    case 'pregunta':
      return { respuesta, accion: { tipo, preguntaId: pregunta_id } };
    case 'productos':
      return { respuesta, accion: { tipo, categoria } };
    case 'asistente':
      // Sin decir cuál no hay a quién pasarla: sigue la charla.
      return { respuesta, accion: asistente ? { tipo, asistente } : { tipo: 'seguir' } };
    case 'etiqueta':
      return { respuesta, accion: { tipo, etiquetaId: etiqueta_id } };
    default:
      return { respuesta, accion: { tipo } };
  }
}

/** Las opciones como las guarda la API: las que traen id conservan su imagen y lo que pasa al elegirlas; las nuevas reciben un id. */
function opcionesGuardadas(entrada: NonNullable<PreguntaEntrada['opciones']>, base: OpcionPregunta[]): OpcionPregunta[] {
  return entrada.map((o) => {
    const previa = o.id ? base.find((b) => b.id === o.id) : undefined;
    return {
      id: o.id ?? randomUUID(),
      texto: o.texto,
      imagenId: previa?.imagenId ?? null,
      soloSi: o.solo_si ?? [],
      reaccion: reaccionGuardada(o.al_contestar, previa?.reaccion ?? null),
    };
  });
}

/** La pregunta cruda que se guarda; la valida normalizarPreguntas en el servicio, como la de la web. */
function preguntaGuardada(entrada: Partial<PreguntaEntrada>, base?: PreguntaPedido): PreguntaPedido {
  const tipo = entrada.tipo ?? base?.tipo ?? 'opciones';
  const dependeDe =
    entrada.depende_de !== undefined
      ? entrada.depende_de && { preguntaId: entrada.depende_de.pregunta_id, siRespuestas: entrada.depende_de.si_respuestas ?? [] }
      : (base?.dependeDe ?? null);
  const alcance = entrada.alcance ?? base?.alcance ?? (entrada.productos?.length ? 'producto' : 'global');

  // Las de texto libre no tienen opciones ni "otra"; las de opciones no tienen ayuda.
  let ayuda: string | null = null;
  let opciones: OpcionPregunta[] = [];
  let otra: PreguntaPedido['otra'] = null;
  if (tipo === 'texto') {
    ayuda = entrada.ayuda === undefined ? (base?.ayuda ?? null) : entrada.ayuda;
  } else {
    opciones = entrada.opciones ? opcionesGuardadas(entrada.opciones, base?.opciones ?? []) : (base?.opciones ?? []);
    otra = entrada.otra === undefined ? (base?.otra ?? null) : entrada.otra && { etiqueta: entrada.otra.etiqueta ?? '' };
  }

  return {
    id: base?.id ?? randomUUID(),
    texto: entrada.texto ?? base?.texto ?? '',
    tipo,
    momento: entrada.momento ?? base?.momento ?? MOMENTO_POR_DEFECTO,
    obligatoria: entrada.obligatoria ?? base?.obligatoria ?? false,
    alcance,
    productos: alcance === 'producto' ? (entrada.productos ?? base?.productos ?? []) : [],
    imagenId: base?.imagenId ?? null,
    ayuda,
    dependeDe,
    opciones,
    otra,
    reaccion: tipo === 'texto' ? reaccionGuardada(entrada.al_contestar, base?.reaccion ?? null) : null,
  };
}

function enPosicion(lista: PreguntaPedido[], pregunta: PreguntaPedido, posicion: number | undefined, actual: number): PreguntaPedido[] {
  const sin = lista.filter((p) => p.id !== pregunta.id);
  // Con posición, ahí; sin posición, una nueva (actual -1) va al final y una editada queda donde estaba.
  let lugar = actual < 0 ? sin.length : actual;
  if (posicion !== undefined) lugar = Math.min(posicion - 1, sin.length);
  return [...sin.slice(0, lugar), pregunta, ...sin.slice(lugar)];
}

/** Preguntas del pedido (LAU-100): se guarda la lista entera con las mismas reglas que la web. */
export function registrarPreguntas(servidor: McpServer, deps: DependenciasHerramientas, userId: string): void {
  const { preguntas } = deps;

  servidor.registerTool(
    'ver_preguntas',
    {
      title: 'Ver las preguntas del pedido',
      description:
        'Lo que el asistente le pregunta al cliente (talle, color, zona…), en el orden de la charla, con el momento en que ' +
        'lo hace y qué pasa según lo que conteste. ' +
        'Las respuestas no cambian el precio.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => capturar(async () => ok((await preguntas.obtener(userId)).map(preguntaParaIA))),
  );

  servidor.registerTool(
    'crear_pregunta',
    {
      title: 'Crear una pregunta del pedido',
      description:
        `Agrega una pregunta (hasta ${MAX_PREGUNTAS} en la cuenta). No puede pedir el DNI ni otros documentos. ` +
        'Las imágenes de preguntas y opciones se cargan desde la web.',
      inputSchema: esquemaPregunta,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        const { posicion, ...campos } = entrada;
        const lista = await preguntas.obtener(userId);
        const nueva = preguntaGuardada(campos);
        const guardadas = await preguntas.guardar(userId, enPosicion(lista, nueva, posicion, -1));
        const creada = guardadas.find((p) => p.id === nueva.id);
        return ok(creada ? preguntaParaIA(creada) : { creada: true });
      }),
  );

  servidor.registerTool(
    'editar_pregunta',
    {
      title: 'Editar una pregunta del pedido',
      description:
        'Cambia sólo los campos que se manden (los ids salen de ver_preguntas). opciones reemplaza la lista: mandá el id ' +
        'de las que se quedan para no perder su imagen ni lo que dependa de ellas.',
      inputSchema: esquemaPregunta.partial().extend({ id: idLocal }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        const { id: preguntaId, posicion, ...cambios } = entrada;
        const lista = await preguntas.obtener(userId);
        const indice = lista.findIndex((p) => p.id === preguntaId);
        if (indice < 0) return error('No existe esa pregunta.');
        const editada = preguntaGuardada(cambios, lista[indice]);
        const guardadas = await preguntas.guardar(userId, enPosicion(lista, editada, posicion, indice));
        const final = guardadas.find((p) => p.id === preguntaId);
        return ok(final ? preguntaParaIA(final) : { editada: true });
      }),
  );

  servidor.registerTool(
    'eliminar_pregunta',
    {
      title: 'Borrar una pregunta del pedido',
      description:
        'Borra una pregunta. Si otra depende de ella, primero hay que borrar o editar esa. Una recomendación que la usa ' +
        'queda pausada hasta que se arregle.',
      inputSchema: z.object({ id: idLocal }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        const lista = await preguntas.obtener(userId);
        const actual = lista.find((p) => p.id === entrada.id);
        if (!actual) return error('No existe esa pregunta.');
        const dependientes = lista.filter((p) => p.dependeDe?.preguntaId === entrada.id);
        if (dependientes.length > 0) {
          return error(
            `No se puede borrar: ${dependientes.map((p) => JSON.stringify(p.texto)).join(', ')} depende de esta pregunta. ` +
              'Borrala o quitale la dependencia primero.',
          );
        }
        await preguntas.guardar(userId, lista.filter((p) => p.id !== entrada.id));
        return ok({ eliminada: true, id: entrada.id, texto: actual.texto });
      }),
  );
}
