import { formatearMonto } from '../../comercio/catalogo.rules.js';

/**
 * La plantilla de utilidad con la que se avisa un pago aprobado fuera de la
 * ventana de 24 h. Puro: sin base ni red.
 *
 * Nombre, idioma y texto tienen que coincidir con los de cada WABA. Si se
 * cambia el texto hay que cambiar también el nombre: las plantillas que ya
 * existen dejan de coincidir y no se usan.
 */
export const PLANTILLA_PAGO = {
  nombre: 'payment_received',
  idioma: 'es_AR',
  cuerpo: 'Hola, {{1}}. Tu pago de {{2}} fue aprobado.\nGracias por tu compra.',
} as const;

/** Lo que va en lugar del nombre cuando falta o no parece uno. */
export const NOMBRE_DE_REEMPLAZO = 'cliente';

/** Cuánto dura la ventana de atención desde el último mensaje del cliente. */
export const VENTANA_MS = 24 * 60 * 60 * 1000;

export function ventanaAbierta(ultimoEntrante: number | null, ahora: number): boolean {
  return ultimoEntrante !== null && ahora - ultimoEntrante < VENTANA_MS;
}

/** Una plantilla como la devuelve Meta, achicada a lo que se mira. */
export type PlantillaDeMeta = {
  estado: string;
  categoria: string;
  formato: string | null;
  componentes: unknown[];
};

export type EstadoPlantilla =
  | 'aprobada'
  | 'pendiente'
  | 'rechazada'
  | 'pausada'
  | 'deshabilitada'
  | 'no_existe'
  /** Meta la pasó a otra categoría (cambia el costo): no se usa. */
  | 'otra_categoria'
  /** Mismo nombre e idioma, pero otro texto: las variables podrían ser otra cosa. */
  | 'incompatible'
  /** Cualquier otro estado de Meta (archivada, en apelación…): no se puede mandar. */
  | 'no_disponible'
  /** No se pudo consultar a Meta. */
  | 'sin_verificar';

const ESTADOS = new Map<string, EstadoPlantilla>([
  ['APPROVED', 'aprobada'],
  ['PENDING', 'pendiente'],
  ['REJECTED', 'rechazada'],
  ['PAUSED', 'pausada'],
  ['DISABLED', 'deshabilitada'],
]);

function enUnaLinea(texto: string): string {
  return texto.replace(/\s+/g, ' ').trim();
}

/** Exactamente el cuerpo de Trato y nada más: otro componente podría pedir parámetros o sumar una promoción. */
function esLaNuestra({ formato, componentes }: PlantillaDeMeta): boolean {
  if (formato !== null && formato.toUpperCase() !== 'POSITIONAL') return false;
  if (componentes.length !== 1) return false;
  const { type, text } = (componentes[0] ?? {}) as { type?: unknown; text?: unknown };
  return (
    typeof type === 'string' &&
    type.toUpperCase() === 'BODY' &&
    typeof text === 'string' &&
    enUnaLinea(text) === enUnaLinea(PLANTILLA_PAGO.cuerpo)
  );
}

/** Si la plantilla de la WABA se puede usar. Sólo 'aprobada' habilita a mandarla. */
export function estadoDePlantilla(plantilla: PlantillaDeMeta | null): EstadoPlantilla {
  if (!plantilla) return 'no_existe';
  if (!esLaNuestra(plantilla)) return 'incompatible';
  if (plantilla.categoria.toUpperCase() !== 'UTILITY') return 'otra_categoria';
  return ESTADOS.get(plantilla.estado.toUpperCase()) ?? 'no_disponible';
}

/** Lo que se manda a Meta para crearla. Los ejemplos son inventados. */
export function definicionDePlantilla() {
  return {
    name: PLANTILLA_PAGO.nombre,
    language: PLANTILLA_PAGO.idioma,
    category: 'UTILITY',
    parameter_format: 'POSITIONAL',
    components: [{ type: 'BODY', text: PLANTILLA_PAGO.cuerpo, example: { body_text: [['Ana', '$ 16.000']] } }],
  };
}

/**
 * El primer nombre, si parece uno. Lo escribió un cliente y va a un mensaje
 * del negocio: sólo letras, apóstrofo y guion, sin links, saltos ni llaves.
 */
export function nombreParaPlantilla(nombre: string | null): string {
  const primero = nombre?.trim().split(/\s+/)[0] ?? '';
  return /^\p{L}[\p{L}\p{M}'’-]{0,39}$/u.test(primero) ? primero : NOMBRE_DE_REEMPLAZO;
}

export type PagoAvisable = { nombreCliente: string | null; totalCentavos: number | null; moneda: string };

/** El mensaje para la Cloud API y el texto que va a leer el cliente. null sin un importe válido en la base. */
export function mensajeDePlantilla(pago: PagoAvisable): { template: Record<string, unknown>; texto: string } | null {
  const { totalCentavos } = pago;
  if (totalCentavos === null || !Number.isSafeInteger(totalCentavos) || totalCentavos <= 0) return null;
  const valores = [nombreParaPlantilla(pago.nombreCliente), enUnaLinea(formatearMonto(totalCentavos, pago.moneda))];
  return {
    template: {
      name: PLANTILLA_PAGO.nombre,
      language: { code: PLANTILLA_PAGO.idioma },
      components: [{ type: 'body', parameters: valores.map((text) => ({ type: 'text', text })) }],
    },
    // Con función: un "$" en el reemplazo de `replace` tiene un significado especial.
    texto: PLANTILLA_PAGO.cuerpo.replace(/\{\{(\d)\}\}/g, (_todo, numero: string) => valores[Number(numero) - 1] ?? ''),
  };
}

/** Por qué no salió un aviso. Códigos fijos: van a la base y a los logs. */
export type MotivoAviso =
  | 'automatizacion_pausada'
  | 'sin_conexion'
  | 'canal_cambiado'
  | 'sin_numero'
  | 'sin_importe'
  | 'plantilla_sin_activar'
  | `plantilla_${Exclude<EstadoPlantilla, 'aprobada'>}`
  | 'ventana_cerrada'
  | 'pago_en_meta'
  | 'volver_a_vincular'
  | 'rechazado_por_meta'
  | 'sin_respuesta'
  | 'reinicio'
  | 'error_interno';

/** El código de error de Meta (en la respuesta o por webhook), como motivo propio. */
export function motivoDeCodigo(codigo: number | null): MotivoAviso {
  switch (codigo) {
    case 131047:
      return 'ventana_cerrada';
    case 131042:
      return 'pago_en_meta';
    case 190:
      return 'volver_a_vincular';
    case 132001:
      return 'plantilla_no_disponible';
    case 132015:
      return 'plantilla_pausada';
    case 132016:
      return 'plantilla_deshabilitada';
    case 132000:
    case 132005:
    case 132007:
    case 132012:
    case 132018:
      return 'plantilla_incompatible';
    default:
      return 'rechazado_por_meta';
  }
}
