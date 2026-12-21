import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  ALCANCES_RECOMENDACION,
  claveDeElemento,
  LARGOS_RECOMENDACION,
  MAX_CANDIDATOS,
  MAX_EJEMPLOS,
  MAX_EXCEPCIONES,
  MAX_PRODUCTOS_POR_RECOMENDACION,
  MAX_PROPIEDADES_POR_ELEMENTO,
  MAX_RECOMENDACIONES,
  SI_NO_CUMPLE,
  SIN_COINCIDENCIA,
  type Accion,
  type ConfiguracionRecomendaciones,
  type Disparador,
  type Elemento,
  type Recomendacion,
} from '../comercio/recomendaciones.rules.js';
import type { DependenciasHerramientas } from './herramientas.js';
import { capturar, error, ok } from './herramientas-comunes.js';

const idLocal = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Id inválido.');
const idProducto = z.string().min(1).max(64);
const ejemplos = z
  .array(z.string().max(LARGOS_RECOMENDACION.ejemplo))
  .max(MAX_EJEMPLOS)
  .optional()
  .describe('Frases de clientes que piden esto, para reconocerlo.');

function disparadorParaIA(d: Disparador) {
  if (d.tipo === 'consulta') return { tipo: d.tipo, necesidad: d.necesidad, ejemplos: d.ejemplos };
  if (d.tipo === 'paso') return { tipo: d.tipo, pregunta_id: d.preguntaId, opciones: d.opciones };
  return { tipo: d.tipo, pregunta_id: d.preguntaId, necesidad: d.necesidad, ejemplos: d.ejemplos };
}

function accionParaIA(a: Accion) {
  switch (a.tipo) {
    case 'responder':
      return { tipo: a.tipo, texto: a.texto };
    case 'preguntar':
      return { tipo: a.tipo, pregunta: a.pregunta };
    case 'continuar':
      return { tipo: a.tipo, pregunta_id: a.preguntaId };
    case 'recomendar':
      return {
        tipo: a.tipo,
        productos: a.productos,
        opciones: a.opciones && { pregunta_id: a.opciones.preguntaId, opcion_ids: a.opciones.opcionIds },
        criterio: a.criterio,
      };
  }
}

export function recomendacionParaIA(r: Recomendacion) {
  return {
    id: r.id,
    nombre: r.nombre,
    activa: r.activa,
    disparador: disparadorParaIA(r.disparador),
    alcance: r.alcance,
    productos: r.productos,
    accion: accionParaIA(r.accion),
    requisito: r.requisito && { dato: r.requisito.dato, pregunta: r.requisito.pregunta, si_no_cumple: r.requisito.siNoCumple },
    retomar_pedido: r.retomarPedido,
    excepciones: r.excepciones.map((e) => ({
      producto_id: e.productoId,
      excluir_productos: e.excluirProductos,
      excluir_opciones: e.excluirOpciones,
      nota: e.nota,
    })),
  };
}

function elementoParaIA(e: Elemento) {
  return e.tipo === 'producto'
    ? { tipo: e.tipo, producto_id: e.productoId }
    : { tipo: e.tipo, pregunta_id: e.preguntaId, opcion_id: e.opcionId };
}

function configuracionParaIA(c: ConfiguracionRecomendaciones) {
  return {
    recomendaciones: c.recomendaciones.map(recomendacionParaIA),
    propiedades: c.propiedades.map((p) => ({ elemento: elementoParaIA(p.elemento), propiedades: p.propiedades })),
    sin_coincidencia: c.sinCoincidencia,
  };
}

const disparador = z.discriminatedUnion('tipo', [
  z.object({
    tipo: z.literal('consulta'),
    necesidad: z.string().min(1).max(LARGOS_RECOMENDACION.necesidad).describe('Lo que necesita el cliente, en palabras del dueño.'),
    ejemplos,
  }),
  z.object({
    tipo: z.literal('paso'),
    pregunta_id: idLocal.describe('Una pregunta del pedido con opciones (de ver_preguntas).'),
    opciones: z.array(idLocal).max(MAX_CANDIDATOS).optional().describe('Ids de opciones que la activan. Vacío = cualquier respuesta.'),
  }),
  z.object({
    tipo: z.literal('pregunta'),
    pregunta_id: idLocal.describe('Mientras se le hace esta pregunta del pedido (de opciones)...'),
    necesidad: z.string().min(1).max(LARGOS_RECOMENDACION.necesidad).describe('...el cliente cuenta esta necesidad.'),
    ejemplos,
  }),
]);

const accion = z.discriminatedUnion('tipo', [
  z.object({ tipo: z.literal('responder'), texto: z.string().min(1).max(LARGOS_RECOMENDACION.texto) }),
  z.object({ tipo: z.literal('preguntar'), pregunta: z.string().min(1).max(LARGOS_RECOMENDACION.pregunta) }),
  z.object({
    tipo: z.literal('recomendar'),
    productos: z.array(idProducto).max(MAX_CANDIDATOS).optional().describe('Productos que puede recomendar.'),
    opciones: z
      .object({
        pregunta_id: idLocal,
        opcion_ids: z.array(idLocal).max(MAX_CANDIDATOS).optional().describe('Vacío = todas las opciones de la pregunta.'),
      })
      .nullable()
      .optional()
      .describe('Opciones de una pregunta del pedido que puede recomendar.'),
    criterio: z.string().max(LARGOS_RECOMENDACION.criterio).nullable().optional().describe('En qué caso conviene cada uno.'),
  }),
  z.object({ tipo: z.literal('continuar'), pregunta_id: idLocal.describe('La pregunta del pedido con la que sigue.') }),
]);

const camposRecomendacion = {
  nombre: z.string().min(1).max(LARGOS_RECOMENDACION.nombre).describe('Único en la cuenta.'),
  activa: z.boolean().optional().describe('true por defecto.'),
  disparador: disparador.describe('Cuándo se activa: una consulta, un paso del pedido o una duda en una pregunta del pedido.'),
  alcance: z.enum(ALCANCES_RECOMENDACION).describe('global: todo el catálogo. producto: sólo los productos de la lista.'),
  productos: z.array(idProducto).max(MAX_PRODUCTOS_POR_RECOMENDACION).optional(),
  accion: accion.describe('Qué hace el asistente: responder, preguntar, recomendar o continuar con una pregunta del pedido.'),
  requisito: z
    .object({
      dato: z.string().min(1).max(LARGOS_RECOMENDACION.dato).describe('El dato que cambia la recomendación.'),
      pregunta: z.string().min(1).max(LARGOS_RECOMENDACION.pregunta).describe('Cómo se lo pide al cliente.'),
      si_no_cumple: z.enum(SI_NO_CUMPLE).optional().describe('explicar (por defecto) o derivar al dueño.'),
    })
    .nullable()
    .optional(),
  retomar_pedido: z.boolean().optional().describe('true por defecto: después vuelve al paso pendiente del pedido.'),
  excepciones: z
    .array(
      z.object({
        producto_id: idProducto,
        excluir_productos: z.array(idProducto).max(MAX_CANDIDATOS).optional(),
        excluir_opciones: z.array(idLocal).max(MAX_CANDIDATOS).optional(),
        nota: z.string().max(LARGOS_RECOMENDACION.nota).nullable().optional(),
      }),
    )
    .max(MAX_EXCEPCIONES)
    .optional()
    .describe('Por producto: candidatos que no se recomiendan con él, o una nota.'),
};
const esquemaRecomendacion = z.object(camposRecomendacion);
type RecomendacionEntrada = z.infer<typeof esquemaRecomendacion>;

function aDisparador(d: RecomendacionEntrada['disparador']): Disparador {
  if (d.tipo === 'consulta') return { tipo: 'consulta', necesidad: d.necesidad, ejemplos: d.ejemplos ?? [] };
  if (d.tipo === 'paso') return { tipo: 'paso', preguntaId: d.pregunta_id, opciones: d.opciones ?? [] };
  return { tipo: 'pregunta', preguntaId: d.pregunta_id, necesidad: d.necesidad, ejemplos: d.ejemplos ?? [] };
}

function aAccion(a: RecomendacionEntrada['accion']): Accion {
  switch (a.tipo) {
    case 'responder':
      return { tipo: 'responder', texto: a.texto };
    case 'preguntar':
      return { tipo: 'preguntar', pregunta: a.pregunta };
    case 'continuar':
      return { tipo: 'continuar', preguntaId: a.pregunta_id };
    case 'recomendar':
      return {
        tipo: 'recomendar',
        productos: a.productos ?? [],
        opciones: a.opciones ? { preguntaId: a.opciones.pregunta_id, opcionIds: a.opciones.opcion_ids ?? [] } : null,
        criterio: a.criterio ?? null,
      };
  }
}

/** La regla cruda que se guarda; la valida normalizarConfiguracion en el servicio, como la de la web. */
function recomendacionGuardada(entrada: Partial<RecomendacionEntrada>, base?: Recomendacion): Recomendacion {
  const alcance = entrada.alcance ?? base?.alcance ?? 'global';
  return {
    id: base?.id ?? randomUUID(),
    nombre: entrada.nombre ?? base?.nombre ?? '',
    activa: entrada.activa ?? base?.activa ?? true,
    disparador: entrada.disparador ? aDisparador(entrada.disparador) : (base?.disparador as Disparador),
    alcance,
    productos: alcance === 'producto' ? (entrada.productos ?? base?.productos ?? []) : [],
    accion: entrada.accion ? aAccion(entrada.accion) : (base?.accion as Accion),
    requisito:
      entrada.requisito !== undefined
        ? entrada.requisito && {
            dato: entrada.requisito.dato,
            pregunta: entrada.requisito.pregunta,
            siNoCumple: entrada.requisito.si_no_cumple ?? 'explicar',
          }
        : (base?.requisito ?? null),
    retomarPedido: entrada.retomar_pedido ?? base?.retomarPedido ?? true,
    excepciones: entrada.excepciones
      ? entrada.excepciones.map((e) => ({
          productoId: e.producto_id,
          excluirProductos: e.excluir_productos ?? [],
          excluirOpciones: e.excluir_opciones ?? [],
          nota: e.nota ?? null,
        }))
      : (base?.excepciones ?? []),
  };
}

/** Recomendaciones y flujos (LAU-105): se guarda la configuración entera con las mismas reglas que la web. */
export function registrarRecomendaciones(servidor: McpServer, deps: DependenciasHerramientas, userId: string): void {
  const { recomendaciones } = deps;

  async function guardar(configuracion: ConfiguracionRecomendaciones): Promise<ConfiguracionRecomendaciones> {
    return recomendaciones.guardar(userId, configuracion);
  }

  servidor.registerTool(
    'ver_recomendaciones',
    {
      title: 'Ver recomendaciones',
      description:
        'Las reglas con las que el asistente recomienda productos u opciones, responde o sigue el pedido; las propiedades ' +
        'de productos y opciones que usa para explicar; y qué hace si nada coincide.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => capturar(async () => ok(configuracionParaIA(await recomendaciones.obtener(userId)))),
  );

  servidor.registerTool(
    'crear_recomendacion',
    {
      title: 'Crear una recomendación',
      description:
        `Agrega una regla (hasta ${MAX_RECOMENDACIONES} en la cuenta). Los precios nunca salen de acá: el asistente ` +
        'los toma del catálogo.',
      inputSchema: esquemaRecomendacion,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        const actual = await recomendaciones.obtener(userId);
        const nueva = recomendacionGuardada(entrada);
        const guardada = await guardar({ ...actual, recomendaciones: [...actual.recomendaciones, nueva] });
        const creada = guardada.recomendaciones.find((r) => r.id === nueva.id);
        return ok(creada ? recomendacionParaIA(creada) : { creada: true });
      }),
  );

  servidor.registerTool(
    'editar_recomendacion',
    {
      title: 'Editar una recomendación',
      description:
        'Cambia sólo los campos que se manden (los ids salen de ver_recomendaciones). disparador, accion y excepciones ' +
        'se reemplazan enteros. activa false la pausa.',
      inputSchema: esquemaRecomendacion.partial().extend({ id: idLocal }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        const { id: reglaId, ...cambios } = entrada;
        const actual = await recomendaciones.obtener(userId);
        const base = actual.recomendaciones.find((r) => r.id === reglaId);
        if (!base) return error('No existe esa recomendación.');
        const editada = recomendacionGuardada(cambios, base);
        const guardada = await guardar({
          ...actual,
          recomendaciones: actual.recomendaciones.map((r) => (r.id === reglaId ? editada : r)),
        });
        const final = guardada.recomendaciones.find((r) => r.id === reglaId);
        return ok(final ? recomendacionParaIA(final) : { editada: true });
      }),
  );

  servidor.registerTool(
    'eliminar_recomendacion',
    {
      title: 'Borrar una recomendación',
      description: 'Borra una regla. Para dejarla de usar sin perderla, usá editar_recomendacion con activa false.',
      inputSchema: z.object({ id: idLocal }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        const actual = await recomendaciones.obtener(userId);
        const base = actual.recomendaciones.find((r) => r.id === entrada.id);
        if (!base) return error('No existe esa recomendación.');
        await guardar({ ...actual, recomendaciones: actual.recomendaciones.filter((r) => r.id !== entrada.id) });
        return ok({ eliminada: true, id: entrada.id, nombre: base.nombre });
      }),
  );

  servidor.registerTool(
    'guardar_propiedades',
    {
      title: 'Propiedades de un producto u opción',
      description:
        `Reemplaza las propiedades (nombre y valor, hasta ${MAX_PROPIEDADES_POR_ELEMENTO}) de un producto o de una opción de ` +
        'una pregunta del pedido, con las que el asistente explica una recomendación. Una lista vacía las borra.',
      inputSchema: z.object({
        elemento: z.discriminatedUnion('tipo', [
          z.object({ tipo: z.literal('producto'), producto_id: idProducto }),
          z.object({ tipo: z.literal('opcion'), pregunta_id: idLocal, opcion_id: idLocal }),
        ]),
        propiedades: z
          .array(
            z.object({
              nombre: z.string().min(1).max(LARGOS_RECOMENDACION.propiedadNombre).describe('Por ejemplo "Resistencia".'),
              valor: z.string().min(1).max(LARGOS_RECOMENDACION.propiedadValor).describe('Por ejemplo "Apta para mascotas".'),
            }),
          )
          .max(MAX_PROPIEDADES_POR_ELEMENTO),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        const elemento: Elemento =
          entrada.elemento.tipo === 'producto'
            ? { tipo: 'producto', productoId: entrada.elemento.producto_id }
            : { tipo: 'opcion', preguntaId: entrada.elemento.pregunta_id, opcionId: entrada.elemento.opcion_id };
        const clave = claveDeElemento(elemento);
        const actual = await recomendaciones.obtener(userId);
        const otras = actual.propiedades.filter((p) => claveDeElemento(p.elemento) !== clave);
        const propiedades = entrada.propiedades.length > 0 ? [...otras, { elemento, propiedades: entrada.propiedades }] : otras;
        const guardada = await guardar({ ...actual, propiedades });
        const final = guardada.propiedades.find((p) => claveDeElemento(p.elemento) === clave);
        return ok({ elemento: elementoParaIA(elemento), propiedades: final?.propiedades ?? [] });
      }),
  );

  servidor.registerTool(
    'configurar_recomendaciones',
    {
      title: 'Qué hacer si ninguna recomendación coincide',
      description: 'catalogo: el asistente busca en el catálogo. derivar: le pasa la consulta al dueño.',
      inputSchema: z.object({ sin_coincidencia: z.enum(SIN_COINCIDENCIA) }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        const actual = await recomendaciones.obtener(userId);
        const guardada = await guardar({ ...actual, sinCoincidencia: entrada.sin_coincidencia });
        return ok({ sin_coincidencia: guardada.sinCoincidencia });
      }),
  );
}
