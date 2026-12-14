/**
 * Las plantillas de WhatsApp de la cuenta: las de Trato, las propias del dueño
 * y sus variables. Puro: sin base ni red. Copia a mano en la web:
 * web/src/lib/plantillas.ts (la API es la que decide).
 *
 * En Trato las variables van por nombre (`{nombre}`) y a Meta, numeradas
 * (`{{1}}`). Lo que escribe el dueño es siempre un dato: un valor nunca se
 * vuelve a leer como texto con variables.
 */
import { enUnaLinea, IDIOMA_PLANTILLAS, PLANTILLA_PAGO, type EstadoPlantilla, type PlantillaEnviable } from './plantilla-pago.js';

/**
 * "manual": el dueño la manda desde un chat. "pago": sale sola cuando se
 * aprueba un pago. "seguimiento": sale sola cuando un cliente postergó la
 * compra (api/src/seguimientos/).
 */
export const ENVIOS = ['manual', 'pago', 'seguimiento'] as const;
export type Envio = (typeof ENVIOS)[number];

/** "fija": siempre el mismo valor. "enviar": el dueño la escribe en cada envío. */
export const TIPOS_VARIABLE = ['fija', 'enviar'] as const;
export type TipoVariable = (typeof TIPOS_VARIABLE)[number];

export type VariablePropia = { clave: string; etiqueta: string; tipo: TipoVariable; valor: string };
export type VariablesPropias = ReadonlyMap<string, VariablePropia>;

export const MAX_PLANTILLAS = 30;
export const MAX_VARIABLES = 30;
export const LARGO_MAX_NOMBRE = 60;
/** El tope de Meta para el cuerpo. */
export const LARGO_MAX_TEXTO = 1024;
export const LARGO_MAX_ETIQUETA = 30;
export const LARGO_MAX_VALOR = 120;
/** El detalle del pedido puede ser largo: se corta para que el mensaje siga siendo legible. */
const LARGO_MAX_DATO = 300;

/** Las que completa Trato: en qué envíos hay con qué completarlas y el ejemplo (inventado) para Meta. */
const VARIABLES_TRATO = new Map<string, { etiqueta: string; envios: readonly Envio[]; ejemplo: string }>([
  ['nombre', { etiqueta: 'Nombre del cliente', envios: ['manual', 'pago', 'seguimiento'], ejemplo: 'Ana' }],
  ['negocio', { etiqueta: 'Tu negocio', envios: ['manual', 'pago', 'seguimiento'], ejemplo: 'Almacén Norte' }],
  ['total', { etiqueta: 'Total del pedido', envios: ['pago'], ejemplo: '$ 16.000' }],
  ['detalle', { etiqueta: 'Qué pidió', envios: ['pago'], ejemplo: '2 × Yerba 1 kg ($ 16.000)' }],
  [
    'seguimiento',
    {
      etiqueta: 'Mensaje para retomar',
      envios: ['seguimiento'],
      ejemplo: '¿Pudiste pensar lo de la yerba que consultaste?',
    },
  ],
]);

export function esVariableDeTrato(clave: string): boolean {
  return VARIABLES_TRATO.has(clave);
}

/** El id de la de Trato para el aviso de pago. También está en la migración 20261130210000. */
export const ID_PLANTILLA_PAGO = 'trato-pago';
export const ID_PLANTILLA_SEGUIMIENTO = 'trato-seguimiento';

export type PlantillaDeTrato = { id: string; nombre: string; envio: Envio; texto: string; nombreMeta: string };

/**
 * Las de Trato. Si se cambia un texto hay que cambiar también su nombre en
 * Meta: la que ya existe en cada WABA deja de coincidir y no se usa.
 */
export const PLANTILLAS_DE_TRATO: readonly PlantillaDeTrato[] = [
  {
    id: ID_PLANTILLA_PAGO,
    nombre: 'Pago aprobado',
    envio: 'pago',
    texto: 'Hola, {nombre}. Tu pago de {total} fue aprobado.\nGracias por tu compra.',
    nombreMeta: PLANTILLA_PAGO.nombre,
  },
  {
    id: 'trato-retomar',
    nombre: 'Retomar la charla',
    envio: 'manual',
    texto: 'Hola, {nombre}. Te escribimos de {negocio} por tu consulta.\nSi querés seguir, respondé este mensaje.',
    nombreMeta: 'trato_follow_up_v1',
  },
  {
    id: ID_PLANTILLA_SEGUIMIENTO,
    nombre: 'Seguimiento de compra',
    envio: 'seguimiento',
    texto: 'Hola, {nombre}. Te escribimos de {negocio} por tu consulta. {seguimiento}\nSi querés seguir, respondé este mensaje.',
    nombreMeta: 'trato_seguimiento_compra_v1',
  },
];

/** Las formas de envío que salen solas y se activan de a una plantilla por cuenta. */
export const ENVIOS_AUTOMATICOS = ['pago', 'seguimiento'] as const;
export type EnvioAutomatico = (typeof ENVIOS_AUTOMATICOS)[number];

export function esAutomatico(envio: Envio): envio is EnvioAutomatico {
  return (ENVIOS_AUTOMATICOS as readonly string[]).includes(envio);
}

const VARIABLE = /\{(\w+)\}/g;

/** Las variables del texto en orden, con repetidas: cada aparición es un parámetro. */
export function clavesDe(texto: string): string[] {
  return [...texto.matchAll(VARIABLE)].map((coincidencia) => coincidencia[1]!);
}

export function normalizarTexto(texto: string): string {
  return texto
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** El texto con las variables numeradas, como lo pide Meta. */
export function cuerpoParaMeta(texto: string): string {
  let numero = 0;
  return texto.replace(VARIABLE, () => `{{${++numero}}}`);
}

/** La clave de una variable a partir de su nombre: "Punto de retiro" → "punto_de_retiro". */
export function claveDeEtiqueta(etiqueta: string): string {
  return etiqueta
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, ''); // Los guiones bajos ya vienen de a uno: alcanza con uno por punta.
}

/** Un valor en una línea y sin caracteres de control: Meta rechaza saltos y tabulaciones. */
export function limpiarValor(valor: string, maximo = LARGO_MAX_VALOR): string {
  const limpio = enUnaLinea(valor.replace(/\p{Cc}/gu, ' '));
  return limpio.length > maximo ? `${limpio.slice(0, maximo - 1).trimEnd()}…` : limpio;
}

/** Por qué no se puede mandar a revisión, para mostrarle al dueño. null si está lista. */
export function problemaDe(
  plantilla: { nombre: string; envio: Envio; texto: string },
  variables: VariablesPropias,
): string | null {
  const texto = normalizarTexto(plantilla.texto);
  if (!plantilla.nombre.trim()) return 'Ponele un nombre a la plantilla.';
  if (!texto) return 'Escribí el texto del mensaje.';
  if (Math.max(texto.length, cuerpoParaMeta(texto).length) > LARGO_MAX_TEXTO) {
    return 'El texto puede tener hasta 1.024 caracteres.';
  }
  for (const clave of clavesDe(texto)) {
    const problema = problemaDeVariable(clave, plantilla.envio, variables);
    if (problema) return problema;
  }
  return problemaDeLlaves(texto);
}

function problemaDeVariable(clave: string, envio: Envio, variables: VariablesPropias): string | null {
  const deTrato = VARIABLES_TRATO.get(clave);
  if (deTrato) {
    return deTrato.envios.includes(envio)
      ? null
      : `«${deTrato.etiqueta}» no está disponible para esta forma de envío. Sacala del texto.`;
  }
  const propia = variables.get(clave);
  if (!propia) return `La variable {${clave}} no existe. Creala o sacala del texto.`;
  if (propia.tipo === 'enviar' && envio !== 'manual') {
    return `«${propia.etiqueta}» se escribe al enviar, pero esta plantilla sale sola. Usá una variable con valor fijo o elegí «La mandás vos».`;
  }
  return null;
}

function problemaDeLlaves(texto: string): string | null {
  // Una llave suelta podría formar una variable de Meta que no conocemos.
  if (/[{}]/.test(texto.replace(VARIABLE, ''))) return 'Sacá las llaves sueltas: sólo se usan para las variables.';
  if (/^[\s\p{P}]*\{/u.test(texto)) return 'El texto no puede empezar con una variable.';
  if (terminaConVariable(texto)) return 'El texto no puede terminar con una variable. Agregá unas palabras después.';
  if (/\}\s*\{/.test(texto)) return 'Poné alguna palabra entre las dos variables que están juntas.';
  return null;
}

/** Si después de la última variable sólo quedan espacios, signos o símbolos. Sin regex: evita el backtracking. */
function terminaConVariable(texto: string): boolean {
  for (const caracter of [...texto].reverse()) {
    if (caracter === '}') return true;
    if (!/[\s\p{P}\p{S}]/u.test(caracter)) return false;
  }
  return false;
}

/** El nombre con el que va a Meta: uno nuevo por revisión, porque el texto ya mandado no se edita. */
export function nombreEnMeta(nombre: string, sufijo: string): string {
  return ['trato', claveDeEtiqueta(nombre).slice(0, 40), sufijo].filter(Boolean).join('_');
}

export function paraMeta(
  { nombreMeta, texto }: { nombreMeta: string; texto: string },
  variables: VariablesPropias,
): PlantillaEnviable {
  return {
    nombre: nombreMeta,
    cuerpo: cuerpoParaMeta(texto),
    ejemplos: clavesDe(texto).map(
      (clave) => VARIABLES_TRATO.get(clave)?.ejemplo ?? limpiarValor(variables.get(clave)?.valor ?? ''),
    ),
  };
}

/** El mensaje para la Cloud API y el texto que va a leer el cliente. null si falta algún valor. */
export function armarMensaje(
  { nombreMeta, texto }: { nombreMeta: string; texto: string },
  valores: ReadonlyMap<string, string>,
): { template: Record<string, unknown>; texto: string } | null {
  const parametros = clavesDe(texto).map((clave) => limpiarValor(valores.get(clave) ?? '', LARGO_MAX_DATO));
  if (parametros.some((valor) => !valor)) return null;
  let indice = 0;
  return {
    template: {
      name: nombreMeta,
      language: { code: IDIOMA_PLANTILLAS },
      ...(parametros.length > 0
        ? { components: [{ type: 'body', parameters: parametros.map((text) => ({ type: 'text', text })) }] }
        : {}),
    },
    // Con función: un "$" en el reemplazo de `replace` tiene un significado especial.
    texto: texto.replace(VARIABLE, () => parametros[indice++]!),
  };
}

/** El estado de una plantilla para el dueño. "borrador": todavía no se mandó a revisión. */
export type EstadoDeLaPlantilla = EstadoPlantilla | 'borrador';

/** Las que se pueden cambiar y mandar (otra vez) a revisión, con un nombre nuevo en Meta. */
const EDITABLES: ReadonlySet<EstadoDeLaPlantilla> = new Set(['borrador', 'rechazada', 'no_existe', 'otra_categoria']);

export function esEditable(estado: EstadoDeLaPlantilla): boolean {
  return EDITABLES.has(estado);
}

/** Por qué la rechazó Meta, en pocos grupos que le sirvan al dueño. */
export type MotivoRechazo = 'promocion' | 'formato' | 'contenido' | 'otro';

export function motivoDeRechazo(codigo: string | null | undefined): MotivoRechazo {
  switch (codigo) {
    case 'PROMOTIONAL':
    case 'INCORRECT_CATEGORY':
    case 'TAG_CONTENT_MISMATCH':
      return 'promocion';
    case 'INVALID_FORMAT':
      return 'formato';
    case 'ABUSIVE_CONTENT':
    case 'SCAM':
      return 'contenido';
    default:
      return 'otro';
  }
}
