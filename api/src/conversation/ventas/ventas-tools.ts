/**
 * Herramientas del asistente de ventas: sólo definiciones (nombre,
 * descripción y schema zod), igual que conversation-tools.ts para la agenda.
 * Las valida el nodo `validacion_ventas` y las ejecuta el nodo `catalogo`.
 * Un schema por cada id de ACCIONES_VENTAS (agent-catalog.ts).
 */
import { z } from 'zod';
import { esAccionDeVentas, type AccionVentasId } from '../../agents/agent-catalog.js';
import type { EsquemaHerramienta } from '../conversation-tools.js';
import { ESQUEMA_ACEPTAR_RETENCION, ESQUEMA_OFRECER_RETENCION } from '../retencion-de-suscripcion.js';
import { herramientaDelRubro } from '../../agents/rubro.rules.js';
import {
  ESTADOS_REQUISITO,
  LARGOS_RECOMENDACION,
  MAX_REGLAS_POR_CONSULTA,
} from '../../comercio/recomendaciones.rules.js';
import { LARGOS_PREGUNTA } from '../../comercio/preguntas-pedido.rules.js';
import { LARGO_MAX_MENSAJE } from '../../seguimientos/seguimiento.rules.js';
import { LARGO_MAX_DIRECCION } from '../../cobertura/geo/georef-direcciones.js';

export const esquemaBuscarProductos = z.object({
  consulta: z
    .string()
    .describe(
      'Qué busca el cliente, en sus palabras o resumido: "remera negra talle M", "algo para regalar a alguien ' +
        'que toma mate", un código. Una búsqueda por producto que te pidan.',
    ),
  categoria: z
    .string()
    .optional()
    .describe('Opcional: una categoría exacta de la lista del contexto, para acotar la búsqueda.'),
});

export const esquemaVerCatalogo = z.object({
  categoria: z
    .string()
    .optional()
    .describe(
      'Opcional: la categoría que eligió el cliente, tal como se la sugeriste. Sin categoría, devuelve el ' +
        'listado entero si son pocos productos o las categorías para sugerirle si son muchos.',
    ),
});

/** Lo que se pide al cerrar un pedido. */
const entregaDelPedido = z
  .enum(['envio', 'retiro'])
  .optional()
  .describe('Sólo si las reglas de venta dicen que el negocio hace envíos: lo que eligió el cliente.');

const datosClienteDelPedido = z
  .array(
    z.object({
      campo: z.string().describe('El nombre del dato tal cual figura en las reglas de venta.'),
      valor: z.string().describe('Lo que contestó el cliente, sin cambiarlo.'),
    }),
  )
  .optional()
  .describe('Sólo los datos que las reglas de venta te piden pedirle al cliente, con lo que te dio.');

const respuestasDelPedido = z
  .array(
    z.object({
      preguntaId: z.string().describe('El id [pregunta …] de la pregunta que contestó.'),
      productoId: z
        .string()
        .optional()
        .describe('En las "preguntas al pedirlo" de un producto: el id [producto …] al que responde. En las del pedido, no.'),
      respuesta: z
        .string()
        .describe(
          'Lo que contestó el cliente: en las de opciones, una de las opciones tal cual; en las de respuesta libre ' +
            'o si pidió otra cosa (cuando la pregunta lo acepta), lo que dijo, sin cambiarlo.',
        ),
    }),
  )
  .optional()
  .describe(
    'Sólo si hay "preguntas del pedido" o algún producto trae "preguntas al pedirlo": las respuestas del cliente, ' +
      'una por pregunta (las de un producto, una sola vez por producto aunque pida varias unidades).',
  );

export const esquemaCrearPedido = z.object({
  nombreCliente: z
    .string()
    .describe('Nombre de la persona que compra. Obligatorio: si no lo sabés, preguntáselo antes.'),
  items: z
    .array(
      z.object({
        productoId: z
          .string()
          .describe('El id [producto …] de una búsqueda de esta charla, nunca uno inventado.'),
        cantidad: z.number().int().describe('Unidades de ese producto.'),
      }),
    )
    .describe('Todo lo que el cliente eligió en esta charla.'),
  formaPago: z
    .enum(['efectivo', 'cuotas'])
    .optional()
    .describe(
      'Sólo si el cliente eligió una de las formas de pago que devolvió ver_formas_de_pago: "efectivo" (con su ' +
        'descuento, se coordina por chat) o "cuotas" (con el plan de `cuotas`). Si no eligió ninguna, no la mandes.',
    ),
  cuotas: z.number().int().optional().describe('Con formaPago "cuotas": la cantidad de un plan de ver_formas_de_pago.'),
  medioPago: z
    .enum(['mercadopago', 'manual'])
    .optional()
    .describe(
      '"mercadopago" manda un link de pago; "manual" deja el pedido anotado para que el negocio coordine el pago ' +
        '(transferencia, efectivo). Si no lo sabés, no lo mandes: se usa el que corresponde al negocio.',
    ),
  entrega: entregaDelPedido,
  datosCliente: datosClienteDelPedido,
  respuestas: respuestasDelPedido,
});

export const esquemaEnviarImagen = z.object({
  productoId: z
    .string()
    .describe('El id de producto entre corchetes de una búsqueda de esta charla, de uno que diga "tiene foto".'),
  detalles: z
    .boolean()
    .optional()
    .describe(
      'true sólo cuando el cliente pide más fotos o más detalles de un producto que la búsqueda marca con ' +
        '"fotos de detalle": le manda esas (no la principal). Sin esto se manda la foto principal.',
    ),
});

export const ESQUEMAS_VENTAS: Record<AccionVentasId, EsquemaHerramienta> = {
  buscar_productos: {
    name: 'buscar_productos',
    description:
      'Busca en el catálogo del negocio y devuelve los productos que coinciden, cada uno con su ' +
      'precio y stock reales. Usala SIEMPRE antes de hablar de un producto, de su precio o de si hay: sin ' +
      'buscar no sabés nada del catálogo.',
    schema: esquemaBuscarProductos,
  },
  ver_catalogo: {
    name: 'ver_catalogo',
    description:
      'Muestra lo que vende el negocio cuando el cliente pregunta en general qué tenés, qué le ofrecés o pide ' +
      'la lista de productos (sin un producto puntual: para eso está buscar_productos). Con pocos productos ' +
      'devuelve la lista entera con precios; con muchos, las categorías que más le pueden interesar. Cuando el ' +
      'cliente elige una categoría, llamala de nuevo con esa categoría. No la uses para un saludo solo ("hola", ' +
      '"buenas"): ahí no hay pedido de catálogo.',
    schema: esquemaVerCatalogo,
  },
  ver_descuentos: {
    name: 'ver_descuentos',
    description:
      'Devuelve todos los descuentos y promociones vigentes del negocio: las promos de todo el catálogo o de una ' +
      'categoría y los productos con descuento, con el precio final. Usala cuando el cliente pregunta por ' +
      'descuentos, promos u ofertas, o te dice que sí cuando le ofreciste pasárselos.',
    schema: z.object({}),
  },
  ver_formas_de_pago: {
    name: 'ver_formas_de_pago',
    description:
      'Devuelve las formas de pago del negocio (cuotas de los productos, descuento en efectivo). Con ' +
      '`items`, además el total del pedido en cada una y el valor de cada cuota. Usala cuando el cliente pregunta ' +
      'por cuotas, efectivo o cómo puede pagar: nunca calcules vos esos montos.',
    schema: z.object({
      items: esquemaCrearPedido.shape.items
        .optional()
        .describe('Opcional: lo que el cliente eligió en esta charla, para darle los totales.'),
    }),
  },
  crear_pedido: {
    name: 'crear_pedido',
    description:
      'Crea el pedido: reserva el stock y devuelve el link de pago (o lo deja anotado para coordinar). Usala cuando ' +
      'el cliente ya eligió y te dijo que no quiere nada más, con todo lo que eligió en esta charla. Los precios los ' +
      'pone el sistema: vos sólo mandás productos y cantidades.',
    schema: esquemaCrearPedido,
  },
  consultar_pedido: {
    name: 'consultar_pedido',
    description: 'Devuelve los pedidos de esta conversación con su estado (pendiente de pago, pagado, vencido, cancelado) y el link si sigue vigente.',
    schema: z.object({}),
  },
  derivar_consulta: {
    name: 'derivar_consulta',
    description:
      'Le pasa al equipo del negocio una consulta que vos no podés responder (un producto que no está en el ' +
      'catálogo, envíos, formas de pago, un reclamo) o la suscripción que quiere contratar, si no se la podés cobrar vos. Después decile al cliente que en un rato le escribimos por ' +
      'este chat. No la uses para cosas que no tienen que ver con el negocio: esas se rechazan.',
    schema: z.object({
      resumen: z.string().describe('Qué necesita el cliente, en una o dos frases, sin datos que no te dio.'),
      suscripcionId: z
        .string()
        .optional()
        .describe('Sólo si el cliente ya eligió contratar una suscripción: su id [producto …] de una búsqueda de esta charla.'),
    }),
  },
  cancelar_pedido: {
    name: 'cancelar_pedido',
    description: 'Cancela el pedido sin pagar más reciente de esta conversación. Usala sólo si el cliente lo pide explícitamente.',
    schema: z.object({}),
  },
  enviar_imagen_producto: {
    name: 'enviar_imagen_producto',
    description:
      'Le manda al cliente la foto principal de un producto, junto con tu ' +
      'respuesta. Usala cuando el cliente pide ver el producto o una foto, o cuando las reglas de venta dicen que ' +
      'la mandes sola, y sólo con lo que la búsqueda marcó "tiene foto". Una llamada por producto. Con ' +
      '`detalles: true` manda en cambio las fotos de detalle, cuando el cliente pide más fotos o más detalles.',
    schema: esquemaEnviarImagen,
  },
};

/**
 * Herramientas que sólo ve el dueño desde el banco de pruebas del Home, nunca
 * un cliente de WhatsApp. Igual que ESQUEMAS_PROPIETARIO de la agenda.
 */
const DIA = 'Día AAAA-MM-DD en la zona del negocio (opcional; sin fechas son los últimos 30 días).';

const esquemaRango = {
  desde: z.string().optional().describe(`Primer día. ${DIA}`),
  hasta: z.string().optional().describe(`Último día, inclusive. ${DIA}`),
};

export const ESQUEMAS_PROPIETARIO_VENTAS: Record<string, EsquemaHerramienta> = {
  listar_ventas: {
    name: 'listar_ventas',
    description:
      'Para el dueño: las ventas y pedidos de un período (los más recientes primero) con cliente, productos, ' +
      'total y estado, más los totales cobrados y pendientes. No incluye los pedidos de prueba.',
    schema: z.object({
      ...esquemaRango,
      estado: z
        .enum(['pendiente_pago', 'pagada', 'cancelada', 'vencida'])
        .optional()
        .describe('Opcional: sólo las de un estado.'),
    }),
  },
  resumen_ventas: {
    name: 'resumen_ventas',
    description: 'Para el dueño: cuánto cobró en un período, cuántas ventas, ticket promedio y los productos más vendidos.',
    schema: z.object(esquemaRango),
  },
  consultar_stock: {
    name: 'consultar_stock',
    description:
      'Para el dueño: busca productos del catálogo y devuelve el stock exacto de cada uno (unidades, ' +
      'reservadas y mínimo), no la versión resumida que ve un cliente.',
    schema: z.object({
      consulta: z.string().describe('Nombre, código o descripción del producto.'),
    }),
  },
};

/**
 * Módulo de envíos (LAU-102): no es una acción del catálogo del agente sino
 * del comercio. La ve el modelo sólo si el módulo está activo y el comercio
 * hace envíos (ContextoVentas.enviosActivo), así que apagado todo sigue igual.
 */
export const HERRAMIENTA_ENVIO = 'consultar_envio';

const LARGO_MAX_UBICACION = 80;

export const esquemaConsultarEnvio = z.object({
  provincia: z
    .string()
    .max(LARGO_MAX_UBICACION)
    .optional()
    .describe('La provincia que dijo el cliente, tal cual ("Córdoba", "Bs As"). Sólo si la dijo.'),
  localidad: z
    .string()
    .max(LARGO_MAX_UBICACION)
    .optional()
    .describe('La localidad o ciudad que dijo el cliente, tal cual ("Villa María", "Córdoba capital"). Sólo si la dijo.'),
  codigoPostal: z
    .string()
    .max(20)
    .optional()
    .describe('El código postal que dio el cliente, tal cual ("5000", "X5000ABC"). Sólo si lo dio.'),
  items: esquemaCrearPedido.shape.items
    .optional()
    .describe('Opcional: lo que el cliente eligió en esta charla, para saber si llega al envío gratis.'),
});

export const ESQUEMA_ENVIO: EsquemaHerramienta = {
  name: HERRAMIENTA_ENVIO,
  description:
    'Devuelve si hacemos envíos a un destino, cuánto cuesta y cuánto demora, con las reglas que cargó el negocio. ' +
    'Usala SIEMPRE que el cliente pregunte por envíos, costos o plazos de entrega, con lo que te dijo de la ' +
    'ubicación (provincia, localidad y/o código postal: no hace falta la dirección). Si dice que falta un dato, ' +
    'preguntáselo y volvé a llamarla. Nunca calcules ni recuerdes un costo de envío vos.',
  schema: esquemaConsultarEnvio,
};

/**
 * Cobertura de las cuentas de servicios: si el negocio presta servicios en
 * un lugar. La ve el modelo sólo si la cuenta marcó algún lugar
 * (ContextoVentas.coberturaActiva); la respuesta sale del resolvedor
 * (cobertura.rules.ts), nunca del modelo.
 */
export const HERRAMIENTA_COBERTURA = 'consultar_cobertura';

export const esquemaConsultarCobertura = z.object({
  provincia: esquemaConsultarEnvio.shape.provincia,
  localidad: z
    .string()
    .max(LARGO_MAX_UBICACION)
    .optional()
    .describe(
      'La localidad, ciudad, partido o barrio que dijo el cliente, tal cual, aunque sea un nombre informal o viejo ' +
        '("Palermo Soho", "Barrio Norte", "General Sarmiento", "Villa María"). Sólo si lo dijo.',
    ),
  codigoPostal: esquemaConsultarEnvio.shape.codigoPostal,
  direccion: z
    .string()
    .max(LARGO_MAX_DIRECCION)
    .optional()
    .describe(
      'Calle y altura, o una esquina, donde el cliente necesita el servicio, tal cual la dijo ("Av. Cabildo 2000", ' +
        '"Santa Fe y Scalabrini Ortiz"). Si la dijo, mandala siempre: con ella la respuesta es exacta. Sólo si la dijo ' +
        'o si consultar_cobertura te pidió la dirección.',
    ),
});

export const ESQUEMA_COBERTURA: EsquemaHerramienta = {
  name: HERRAMIENTA_COBERTURA,
  description:
    'Devuelve si el negocio presta sus servicios en un lugar, con la cobertura que cargó el dueño: atiende, ' +
    'próximamente o no llega. Usala SIEMPRE que el cliente pregunte si llegan, trabajan o atienden en su zona, o ' +
    'antes de agendar o vender un servicio a domicilio si dijo dónde, con lo que te dijo de la ubicación ' +
    '(provincia, localidad o barrio, código postal y, si la dijo, la dirección). Si dice que falta un dato, preguntáselo y volvé a ' +
    'llamarla. Nunca afirmes ni niegues la cobertura vos.',
  schema: esquemaConsultarCobertura,
};

/** Lo que el prompt le dice al modelo cuando la cuenta cargó su cobertura. */
export const BLOQUE_COBERTURA =
  'Cobertura: el negocio cargó dónde presta sus servicios. Si el cliente pregunta si llegan a su zona, o dice ' +
  'dónde necesita el servicio, respondé sólo con lo que devuelve consultar_cobertura en este mismo mensaje.';

/**
 * Preguntas del pedido con imágenes (LAU-100): como la de envíos, no es una
 * acción del catálogo del agente; la ve el modelo sólo si alguna pregunta de
 * la cuenta tiene imágenes (ContextoVentas.preguntasConImagenes).
 */
export const HERRAMIENTA_IMAGENES_PREGUNTA = 'enviar_imagenes_pregunta';

export const esquemaEnviarImagenesPregunta = z.object({
  preguntaId: z.string().describe('El id [pregunta …] que vas a hacer, de una que diga "tiene imágenes".'),
  segun: z
    .string()
    .optional()
    .describe('Si la pregunta depende de otra: la opción que eligió el cliente en esa, tal cual. Si no, no la mandes.'),
});

export const ESQUEMA_IMAGENES_PREGUNTA: EsquemaHerramienta = {
  name: HERRAMIENTA_IMAGENES_PREGUNTA,
  description:
    'Le manda al cliente, junto con tu respuesta, las imágenes de una pregunta del pedido y de las opciones que ' +
    'puede elegir (sólo las de lo que eligió antes, si depende de otra). Usala al hacer una pregunta que "tiene ' +
    'imágenes"; después hacé la pregunta con sus opciones en texto.',
  schema: esquemaEnviarImagenesPregunta,
};

/**
 * Lo que el comercio definió para cada respuesta de una pregunta (qué se
 * contesta y qué pasa después). La ve el modelo sólo si alguna lo tiene
 * (ContextoVentas.preguntasConReaccion); el modelo dice qué contestó el
 * cliente y el código resuelve el resto.
 */
export const HERRAMIENTA_RESPUESTA = 'registrar_respuesta';

export const esquemaRegistrarRespuesta = z.object({
  preguntaId: z.string().max(40).describe('El id [pregunta …] que contestó el cliente.'),
  respuesta: z
    .string()
    .min(1)
    .max(LARGOS_PREGUNTA.respuesta)
    .describe('La opción que eligió, tal cual figura en la pregunta. En una de respuesta libre, lo que dijo.'),
  segun: z
    .string()
    .max(LARGOS_PREGUNTA.opcion)
    .optional()
    .describe('Si la pregunta depende de otra: la opción que eligió el cliente en esa, tal cual. Si no, no la mandes.'),
});

export const ESQUEMA_RESPUESTA: EsquemaHerramienta = {
  name: HERRAMIENTA_RESPUESTA,
  description:
    'Avisa que el cliente contestó una pregunta que dice "llamá registrar_respuesta" y devuelve qué definió el comercio ' +
    'para esa respuesta: qué contestarle y qué hacer después. Usala apenas la conteste, antes de escribirle, y seguí lo ' +
    'que te devuelva. No la uses si el cliente todavía no contestó ni para adivinar una respuesta.',
  schema: esquemaRegistrarRespuesta,
};

/**
 * Recomendaciones del comercio (LAU-105): como la de envíos, no es una acción
 * del catálogo del agente; la ve el modelo sólo si la cuenta tiene alguna
 * activa (ContextoVentas.recomendacionesActivas).
 */
export const HERRAMIENTA_RECOMENDACION = 'consultar_recomendacion';

export const esquemaConsultarRecomendacion = z.object({
  reglaIds: z
    .array(z.string().max(40))
    .min(1)
    .max(MAX_REGLAS_POR_CONSULTA)
    .describe('Los ids [recomendacion …] de todas las situaciones que coinciden con lo que dice el cliente.'),
  productoId: z
    .string()
    .max(40)
    .optional()
    .describe('El id [producto …] del producto del que habla o que está pidiendo el cliente, si hay uno.'),
  respuesta: z
    .string()
    .max(LARGOS_RECOMENDACION.respuesta)
    .optional()
    .describe('Si la situación es una respuesta a una pregunta del pedido: la opción que eligió el cliente, tal cual. ' +
        'No la mandes si todavía no eligió.'),
  requisito: z
    .enum(ESTADOS_REQUISITO)
    .optional()
    .describe(
      'Sólo si antes te pidió un dato: "cumple" o "no_cumple" según lo que contestó el cliente; "no_se" si todavía no lo dijo.',
    ),
});

export const ESQUEMA_RECOMENDACION: EsquemaHerramienta = {
  name: HERRAMIENTA_RECOMENDACION,
  description:
    'Devuelve qué recomendación del comercio aplica a lo que dice el cliente, qué hacer y con qué propiedades ' +
    'explicarlo: los productos u opciones disponibles para recomendar, una respuesta o una pregunta. Usala antes de ' +
    'responder cuando el cliente cuenta una situación de la lista de recomendaciones (aunque lo diga con otras ' +
    'palabras), responde una pregunta del pedido que figura ahí o, mientras le hacés una de esas preguntas, te ' +
    'cuenta su situación en vez de elegir. Si dice que falta un dato, preguntáselo y volvé ' +
    'a llamarla.',
  schema: esquemaConsultarRecomendacion,
};

/**
 * Seguimiento de compras postergadas: como la de envíos, no es una acción del
 * catálogo del agente; la ve el modelo sólo si la cuenta activó una plantilla
 * de seguimiento (ContextoVentas.seguimientoActivo). El horario lo decide el
 * código (seguimientos/seguimiento.rules.ts), no el modelo.
 */
export const HERRAMIENTA_SEGUIMIENTO = 'programar_seguimiento';
export const HERRAMIENTA_CANCELAR_SEGUIMIENTO = 'cancelar_seguimiento';

export const esquemaProgramarSeguimiento = z.object({
  fecha: z
    .string()
    .max(10)
    .optional()
    .describe(
      'Sólo si el cliente dijo un día ("el jueves", "a fin de mes", "el 20"): ese día, AAAA-MM-DD, calculado con la ' +
        'fecha actual del contexto. Si no dijo cuándo, no la mandes.',
    ),
  hora: z
    .string()
    .max(5)
    .optional()
    .describe('Sólo si el cliente dijo una hora ("a las 18", "a la tarde a las 5"): HH:MM en 24 h. Si no la dijo, no la mandes.'),
  mensaje: z
    .string()
    .max(LARGO_MAX_MENSAJE * 2)
    .describe(
      `Una frase corta (hasta ${LARGO_MAX_MENSAJE} caracteres) para retomar la charla, que va dentro del mensaje que le ` +
        'llega: nombrá lo que estaba viendo, en el tono de la charla. Ej: "¿Pudiste pensar lo de la campera negra talle M?". ' +
        'Sin precios, descuentos, links ni promesas.',
    ),
});

export const ESQUEMA_SEGUIMIENTO: EsquemaHerramienta = {
  name: HERRAMIENTA_SEGUIMIENTO,
  description:
    'Programa un mensaje para retomar la charla más adelante, cuando el cliente dice que no compra ahora (lo va a ' +
    'pensar, cobra la semana que viene, te avisa el jueves). Si dijo cuándo, pasá el día y/o la hora; si no, no ' +
    'mandes ninguno y se le escribe en 2 días. Uno por chat: volver a llamarla lo reemplaza. No la uses si dijo ' +
    'que no le interesa o que no le escriban. Después decile cuándo le vas a escribir, con lo que te devuelve.',
  schema: esquemaProgramarSeguimiento,
};

export const ESQUEMA_CANCELAR_SEGUIMIENTO: EsquemaHerramienta = {
  name: HERRAMIENTA_CANCELAR_SEGUIMIENTO,
  description:
    'Cancela el mensaje programado para retomar la charla. Usala si el cliente ya decidió (compra ahora o dice que ' +
    'no le interesa) o pide que no le escriban.',
  schema: z.object({}),
};

/** Acciones que llegaron después de los primeros asistentes y vienen con `buscar_productos`. */
const ACCIONES_CON_LA_BUSQUEDA: AccionVentasId[] = [
  'ver_catalogo',
  'ver_descuentos',
  'ver_formas_de_pago',
  'enviar_imagen_producto',
];

/** Contratar y dar de baja una suscripción: dependen de Mercado Pago y de lo que tenga el cliente, no de `allowedActions`. */
export const HERRAMIENTA_CONTRATAR = 'contratar_suscripcion';
export const HERRAMIENTA_BAJA = 'cancelar_suscripcion';

export const ESQUEMA_CONTRATAR: EsquemaHerramienta = {
  name: HERRAMIENTA_CONTRATAR,
  description:
    'Arma el link de Mercado Pago para que el cliente contrate una suscripción. Usala cuando ya eligió cuál quiere y ' +
    'te dio su nombre y el email de su cuenta de Mercado Pago. No la uses para productos de pago único: esos van en crear_pedido.',
  schema: z.object({
    suscripcionId: z.string().describe('El id [producto …] de la suscripción, de una búsqueda de esta charla.'),
    nombreCliente: z.string().describe('El nombre de quien la contrata, como te lo dijo.'),
    email: z.string().describe('El email de su cuenta de Mercado Pago, tal cual lo escribió en el chat. Si no lo dio, pedíselo: no lo inventes.'),
  }),
};

export const ESQUEMA_BAJA = {
  name: HERRAMIENTA_BAJA,
  description:
    'Da de baja una suscripción de este cliente: Mercado Pago no le cobra más. No tiene vuelta atrás. Sólo si lo pide ' +
    'él, y después de que te confirme cuál.',
  schema: z.object({
    suscripcionId: z.string().describe('El id [suscripcion …] que figura en las suscripciones de este cliente.'),
    confirmada: z.boolean().describe('true sólo si le preguntaste si está seguro y te dijo que sí.'),
  }),
} satisfies EsquemaHerramienta;

/**
 * Las acciones de ventas que tiene un agente. `ver_catalogo`, `ver_descuentos`,
 * `ver_formas_de_pago` y `enviar_imagen_producto` llegaron después de que se crearan los primeros
 * asistentes, y su `allowedActions` está guardado sin ellas: las tiene todo
 * agente que puede buscar en el catálogo, sin migrar ni regenerar nada (lo
 * mismo que los bloques de reglas que viven en código).
 */
export function accionesDeVentas(allowedActions: string[]): AccionVentasId[] {
  const acciones = allowedActions.filter(esAccionDeVentas);
  if (acciones.includes('buscar_productos')) {
    for (const accion of ACCIONES_CON_LA_BUSQUEDA) if (!acciones.includes(accion)) acciones.push(accion);
  }
  return acciones;
}

/**
 * Herramientas visibles para un agente de ventas: las habilitadas, la de
 * envíos si el módulo está activo, la de imágenes de preguntas si hay, la de
 * respuestas si alguna tiene algo definido, la de
 * recomendaciones si hay alguna activa, las de seguimiento si la cuenta lo
 * activó, las de suscripciones si las puede cobrar o el cliente tiene alguna, y las
 * del dueño si corresponde.
 */
export function herramientasDeVentas(
  allowedActions: string[],
  esPropietario: boolean,
  contexto?: object,
): EsquemaHerramienta[] {
  // El contexto llega tipado como el común de los grafos; el de ventas trae `enviosActivo`.
  const enviosActivo = (contexto as { enviosActivo?: unknown } | undefined)?.enviosActivo === true;
  const coberturaActiva = (contexto as { coberturaActiva?: unknown } | undefined)?.coberturaActiva === true;
  const conImagenes = (contexto as { preguntasConImagenes?: unknown } | undefined)?.preguntasConImagenes === true;
  const conReacciones = (contexto as { preguntasConReaccion?: unknown } | undefined)?.preguntasConReaccion === true;
  const conRecomendaciones = (contexto as { recomendacionesActivas?: unknown } | undefined)?.recomendacionesActivas === true;
  const conSeguimiento = (contexto as { seguimientoActivo?: unknown } | undefined)?.seguimientoActivo === true;
  const { cobraSuscripciones, suscripcionesDelChat, retencionActiva } = (contexto ?? {}) as {
    cobraSuscripciones?: unknown;
    suscripcionesDelChat?: unknown;
    retencionActiva?: unknown;
  };
  const vende = accionesDeVentas(allowedActions).includes('crear_pedido');
  // Una cuenta de servicios no tiene descuentos, cuotas, envíos ni stock (rubro.rules.ts).
  const agent = (contexto as { agent?: { rubro?: string | null } } | undefined)?.agent;
  return [
    ...accionesDeVentas(allowedActions).map((id) => ESQUEMAS_VENTAS[id]),
    ...(enviosActivo ? [ESQUEMA_ENVIO] : []),
    ...(coberturaActiva ? [ESQUEMA_COBERTURA] : []),
    ...(conImagenes && vende ? [ESQUEMA_IMAGENES_PREGUNTA] : []),
    ...(conReacciones ? [ESQUEMA_RESPUESTA] : []),
    ...(conRecomendaciones ? [ESQUEMA_RECOMENDACION] : []),
    ...(conSeguimiento ? [ESQUEMA_SEGUIMIENTO, ESQUEMA_CANCELAR_SEGUIMIENTO] : []),
    ...(cobraSuscripciones === true ? [ESQUEMA_CONTRATAR] : []),
    ...(Array.isArray(suscripcionesDelChat) && suscripcionesDelChat.length > 0 ? [ESQUEMA_BAJA] : []),
    ...(retencionActiva === true ? [ESQUEMA_OFRECER_RETENCION, ESQUEMA_ACEPTAR_RETENCION] : []),
    ...(esPropietario ? Object.values(ESQUEMAS_PROPIETARIO_VENTAS) : []),
  ].filter((esquema) => herramientaDelRubro(agent, esquema.name));
}
