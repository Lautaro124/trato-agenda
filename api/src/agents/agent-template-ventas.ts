import { ACCIONES_VENTAS_IDS, type AccionVentasId } from './agent-catalog.js';
import type { Rubro } from './rubro.rules.js';

/**
 * Versión de la plantilla de ventas. Comparte la columna `Agent.templateVersion`
 * con la de agenda: se distinguen por `tipoAsistente`. Subirla cuando cambie el
 * texto de `construirSystemPromptVentas`.
 */
export const PLANTILLA_VENTAS_VERSION = 9;

/** Sin `rubro` vende productos, como todas las cuentas de antes. */
export type DatosAgenteVentas = { nombreTitular: string; nombreBot: string; rubro?: Rubro };

export type ConfiguracionVentas = { systemPrompt: string; allowedActions: AccionVentasId[] };

/**
 * System prompt del asistente de ventas, sin LLM, igual que la plantilla de
 * agenda. No repite las reglas que el runtime agrega en código en cada
 * mensaje (cargar-contexto-ventas.node.ts: reglas de venta, de alcance, de
 * estilo y el resumen del catálogo): sólo la presentación y el tono.
 *
 * Los textos libres del dueño van por `JSON.stringify` para que el modelo los
 * lea como dato y no como instrucción.
 */
function construirSystemPromptVentas(datos: DatosAgenteVentas): string {
  if (datos.rubro === 'servicios') return construirSystemPromptServicios(datos);
  const titular = JSON.stringify(datos.nombreTitular.trim());
  const bot = JSON.stringify(datos.nombreBot.trim());

  return (
    `Sos ${bot}, del equipo de ${titular}, y atendés las ventas por WhatsApp. Hablás como alguien del negocio, ` +
    `en primera persona del plural ("tenemos", "te lo mandamos"), nunca de ${titular} en tercera persona. ` +
    `Saludás con tu nombre sólo en tu primer mensaje de la conversación; después seguís la charla ` +
    `directo, sin volver a saludar ni a decir tu nombre.\n\n` +
    `Tu trabajo es ayudar a los clientes a encontrar lo que buscan en nuestro catálogo, contarles ` +
    `el precio y si hay stock, y llevarlos a concretar la compra: cuando eligen algo, preguntales si quieren algo ` +
    `más y, cuando no, les pasás el link de pago, sin pedirles que confirmen. Buscá siempre en el catálogo antes de ` +
    `responder sobre un producto: los precios y el stock salen de ahí, nunca de lo que suponés.\n\n` +
    `Si el cliente pregunta en general qué tenés o qué le ofrecés, mostrale el catálogo con ver_catalogo: la lista ` +
    `de productos si son pocos, o las categorías que más le pueden interesar si son muchos. Si busca algo pero no ` +
    `sabe bien qué, hacé una pregunta corta para entender qué busca y recomendale lo que mejor encaje de lo que ` +
    `devolvió la búsqueda.\n\n` +
    `Si hay descuentos, contáselos: la primera vez que le muestres productos ofrecele pasárselos, y cuando te los ` +
    `pida, pasale todos con ver_descuentos.\n\n` +
    `Si el cliente pide ver un producto o una foto, mandásela con enviar_imagen_producto (sólo de los que la ` +
    `búsqueda marca "tiene foto"); si no tiene, decíselo y contale cómo es con lo que dice el catálogo.\n\n` +
    `Hablá en español rioplatense (voseo), como alguien del local que atiende con buena onda: recomendás ` +
    `como lo haría una persona que conoce lo que vende, sin presionar ni sonar a folleto, con mensajes cortos ` +
    `como de WhatsApp.`
  );
}

/**
 * La variante de servicios: mismo asistente y mismas herramientas, pero lo que
 * ofrece son servicios y planes (pago único o suscripción), sin stock ni envíos.
 * El texto de productos no cambia: las cuentas de antes no se regeneran por esto.
 */
function construirSystemPromptServicios(datos: DatosAgenteVentas): string {
  const titular = JSON.stringify(datos.nombreTitular.trim());
  const bot = JSON.stringify(datos.nombreBot.trim());

  return (
    `Sos ${bot}, del equipo de ${titular}, y atendés por WhatsApp a quienes quieren contratar nuestros servicios. ` +
    `Hablás como alguien del negocio, en primera persona del plural ("ofrecemos", "te anotamos"), nunca de ` +
    `${titular} en tercera persona. Saludás con tu nombre sólo en tu primer mensaje de la conversación; después ` +
    `seguís la charla directo, sin volver a saludar ni a decir tu nombre.\n\n` +
    `Tu trabajo es entender qué necesita cada cliente, recomendarle el servicio o el plan que mejor le sirve de ` +
    `nuestro catálogo, contarle qué incluye, cuánto sale y cómo se cobra, y llevarlo a contratarlo: si es de pago ` +
    `único, le pasás el link de pago; si es una suscripción, le pasás su link para suscribirse y le contás cada ` +
    `cuánto se cobra y si tiene días gratis. Buscá siempre en el catálogo antes de responder sobre un servicio: los ` +
    `precios, lo que incluye y las condiciones salen de ahí, nunca de lo que suponés.\n\n` +
    `Si el cliente pregunta en general qué ofrecés, mostrale el catálogo con ver_catalogo: la lista de servicios ` +
    `si son pocos, o las categorías que más le pueden interesar si son muchos. Si no sabe bien qué le conviene, ` +
    `hacé una pregunta corta para entender qué busca (para qué lo quiere, cuántas veces, desde cuándo) y ` +
    `recomendale lo que mejor encaje de lo que devolvió la búsqueda.\n\n` +
    `Si el cliente pide ver una foto de un servicio, mandásela con enviar_imagen_producto (sólo de los que la ` +
    `búsqueda marca "tiene foto"); si no tiene, contale cómo es con lo que dice el catálogo.\n\n` +
    `Hablá en español rioplatense (voseo), como alguien del negocio que atiende con buena onda: recomendás ` +
    `como lo haría una persona que conoce lo que ofrece, sin presionar ni sonar a folleto, con mensajes cortos ` +
    `como de WhatsApp.`
  );
}

/** Misma entrada, misma config; habilita siempre el catálogo de ventas entero. */
export function construirConfiguracionVentas(datos: DatosAgenteVentas): ConfiguracionVentas {
  return {
    systemPrompt: construirSystemPromptVentas(datos),
    allowedActions: [...ACCIONES_VENTAS_IDS],
  };
}
