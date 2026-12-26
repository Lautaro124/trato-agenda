/**
 * El asistente de soporte: qué problemas atiende (los tipos de ticket) y qué
 * hace falta para abrir uno. Lo configura el dueño en Soporte → Tickets y se
 * guarda en ConfiguracionSoporte.tipos. Todo puro; la copia de la web vive en
 * web/src/lib/soporte.ts: mantenerlas sincronizadas.
 *
 * Primero se prueba con los casos comunes; si no alcanzan, se le piden al
 * cliente los datos marcados y recién con todos se abre el ticket. Eso lo
 * exige el código (`problemaDeDatos`), no el prompt.
 */
import { normalizarTexto } from '../comercio/catalogo.rules.js';
import { pideDocumentoEnTexto } from '../comercio/datos-cliente.rules.js';

export const MAX_TIPOS_TICKET = 20;
export const MAX_CASOS = 12;
export const MAX_DATOS_PROPIOS = 8;
export const LARGOS_SOPORTE = { nombre: 60, dice: 160, responde: 500, dato: 60, valor: 300, resumen: 300, producto: 160 } as const;

const PATRON_ID = /^[A-Za-z0-9_-]{1,40}$/;

/** Para qué clase de compra es el problema. */
export const AMBITOS_TICKET = ['productos', 'suscripciones', 'servicios'] as const;
export type AmbitoTicket = (typeof AMBITOS_TICKET)[number];

/** Los datos de siempre; aparte, el dueño escribe los suyos (`otros`). */
export const DATOS_TICKET = {
  pedido: 'Número de pedido',
  foto: 'Foto del problema',
  quePaso: 'Qué pasó',
  fechaCompra: 'Fecha de compra',
  nombre: 'Nombre y apellido',
  diaHorario: 'Día y horario',
} as const;
export type DatoTicket = keyof typeof DATOS_TICKET;
export const CLAVES_DATO = Object.keys(DATOS_TICKET) as DatoTicket[];

/** Qué pasa con el ticket completo: le pasa la charla al dueño, o le avisa y el asistente sigue. */
export const AL_COMPLETAR = ['pasar', 'avisar'] as const;
export type AlCompletar = (typeof AL_COMPLETAR)[number];

export type CasoComun = { dice: string; responde: string };

export type TipoTicket = {
  id: string;
  nombre: string;
  ambitos: AmbitoTicket[];
  casos: CasoComun[];
  datos: DatoTicket[];
  /** Los datos que escribió el dueño ("Número de serie"). */
  otros: string[];
  alCompletar: AlCompletar;
};

/** Un dato que contestó el cliente, con la etiqueta de cuando se abrió el ticket. */
export type DatoDado = { etiqueta: string; valor: string };

/** Con lo que arranca la cuenta al prender Soporte: sin casos ni plazos, que son de cada negocio. */
export const TIPOS_INICIALES: TipoTicket[] = [
  { id: 'fallas', nombre: 'Llegó dañado o con fallas', ambitos: ['productos'], casos: [], datos: ['pedido', 'foto', 'quePaso'], otros: [], alCompletar: 'pasar' },
  { id: 'no-llego', nombre: 'El pedido no llegó', ambitos: ['productos'], casos: [], datos: ['pedido', 'fechaCompra'], otros: [], alCompletar: 'pasar' },
  { id: 'cambio', nombre: 'Cambio o devolución', ambitos: ['productos'], casos: [], datos: ['pedido', 'quePaso'], otros: [], alCompletar: 'pasar' },
  { id: 'suscripcion', nombre: 'Problema con la suscripción', ambitos: ['suscripciones'], casos: [], datos: ['quePaso', 'nombre'], otros: [], alCompletar: 'pasar' },
  { id: 'reprogramar', nombre: 'Reprogramar un servicio', ambitos: ['servicios'], casos: [], datos: ['nombre', 'diaHorario'], otros: [], alCompletar: 'avisar' },
];

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function limpiar(valor: unknown): string {
  return typeof valor === 'string' ? valor.trim().replace(/\s+/g, ' ') : '';
}

function sinRepetir<T extends string>(crudos: unknown, validos: readonly T[]): T[] {
  return Array.isArray(crudos) ? validos.filter((valor) => crudos.includes(valor)) : [];
}

const SIN_DOCUMENTOS = 'el asistente no puede pedir el DNI ni otros documentos de identidad.';

function normalizarCasos(crudos: unknown, lugar: string): { casos: CasoComun[] } | { error: string } {
  if (crudos !== undefined && !Array.isArray(crudos)) return { error: `Los casos comunes de ${lugar} no son válidos.` };
  const casos: CasoComun[] = [];
  for (const crudo of crudos ?? []) {
    const dice = limpiar(esObjeto(crudo) ? crudo.dice : null);
    const responde = esObjeto(crudo) && typeof crudo.responde === 'string' ? crudo.responde.replace(/\r\n?/g, '\n').trim() : '';
    // Un caso agregado y sin escribir no se guarda; a medias, se avisa.
    if (!dice && !responde) continue;
    if (!dice || !responde) return { error: `A un caso común de ${lugar} le falta qué dice el cliente o qué se le responde.` };
    if (dice.length > LARGOS_SOPORTE.dice || responde.length > LARGOS_SOPORTE.responde) {
      return { error: `Un caso común de ${lugar} es demasiado largo.` };
    }
    if (pideDocumentoEnTexto(responde)) return { error: `Un caso común de ${lugar} pide un documento: ${SIN_DOCUMENTOS}` };
    casos.push({ dice, responde });
  }
  if (casos.length > MAX_CASOS) return { error: `Cada tipo de ticket puede tener hasta ${MAX_CASOS} casos comunes.` };
  return { casos };
}

function normalizarOtros(crudos: unknown, lugar: string): { otros: string[] } | { error: string } {
  if (crudos !== undefined && !Array.isArray(crudos)) return { error: `Lo que se le pide al cliente en ${lugar} no es válido.` };
  const vistos = new Set(CLAVES_DATO.map((clave) => normalizarTexto(DATOS_TICKET[clave])));
  const otros: string[] = [];
  for (const crudo of crudos ?? []) {
    const dato = limpiar(crudo);
    if (!dato) continue;
    if (dato.length > LARGOS_SOPORTE.dato) return { error: `Lo que se le pide al cliente puede tener hasta ${LARGOS_SOPORTE.dato} caracteres.` };
    if (pideDocumentoEnTexto(dato)) return { error: `No se puede pedir ${JSON.stringify(dato)}: ${SIN_DOCUMENTOS}` };
    if (vistos.has(normalizarTexto(dato))) return { error: `${JSON.stringify(dato)} está dos veces en ${lugar}.` };
    vistos.add(normalizarTexto(dato));
    otros.push(dato);
  }
  if (otros.length > MAX_DATOS_PROPIOS) return { error: `Podés agregar hasta ${MAX_DATOS_PROPIOS} datos propios por tipo de ticket.` };
  return { otros };
}

function normalizarTipo(crudo: unknown, indice: number): { tipo: TipoTicket } | { error: string } {
  if (!esObjeto(crudo) || typeof crudo.id !== 'string' || !PATRON_ID.test(crudo.id)) {
    return { error: `El tipo de ticket ${indice + 1} no es válido.` };
  }
  const nombre = limpiar(crudo.nombre);
  if (!nombre) return { error: `Ponele un nombre al tipo de ticket ${indice + 1}.` };
  if (nombre.length > LARGOS_SOPORTE.nombre) return { error: `El nombre de un ticket puede tener hasta ${LARGOS_SOPORTE.nombre} caracteres.` };
  const lugar = JSON.stringify(nombre);
  const ambitos = sinRepetir(crudo.ambitos, AMBITOS_TICKET);
  if (ambitos.length === 0) return { error: `Elegí para qué problemas es ${lugar}.` };
  const casos = normalizarCasos(crudo.casos, lugar);
  if ('error' in casos) return casos;
  const otros = normalizarOtros(crudo.otros, lugar);
  if ('error' in otros) return otros;
  const datos = sinRepetir(crudo.datos, CLAVES_DATO);
  if (datos.length + otros.otros.length === 0) return { error: `Marcá al menos un dato para pedirle al cliente en ${lugar}.` };
  const alCompletar = AL_COMPLETAR.find((opcion) => opcion === crudo.alCompletar);
  if (!alCompletar) return { error: `Elegí qué pasa cuando se completa ${lugar}.` };
  return { tipo: { id: crudo.id, nombre, ambitos, ...casos, datos, ...otros, alCompletar } };
}

/** Los tipos de ticket del formulario, validados y en el orden del dueño. */
export function normalizarTiposTicket(entrada: unknown): { tipos: TipoTicket[] } | { error: string } {
  if (!Array.isArray(entrada)) return { error: 'Los tipos de ticket no son válidos.' };
  if (entrada.length > MAX_TIPOS_TICKET) return { error: `Podés tener hasta ${MAX_TIPOS_TICKET} tipos de ticket.` };
  const tipos: TipoTicket[] = [];
  for (const [indice, crudo] of entrada.entries()) {
    const resultado = normalizarTipo(crudo, indice);
    if ('error' in resultado) return resultado;
    const { tipo } = resultado;
    if (tipos.some((otro) => otro.id === tipo.id)) return { error: `El tipo de ticket ${indice + 1} no es válido.` };
    if (tipos.some((otro) => normalizarTexto(otro.nombre) === normalizarTexto(tipo.nombre))) {
      return { error: `Ya hay un tipo de ticket que se llama ${JSON.stringify(tipo.nombre)}.` };
    }
    tipos.push(tipo);
  }
  return { tipos };
}

/** Lo guardado, sin confiar en su forma: un tipo dañado se descarta y los demás siguen. */
export function leerTiposTicket(guardado: unknown): TipoTicket[] {
  if (!Array.isArray(guardado)) return [];
  return guardado.flatMap((crudo, indice) => {
    const resultado = normalizarTipo(crudo, indice);
    return 'tipo' in resultado ? [resultado.tipo] : [];
  });
}

/** Las etiquetas de todo lo que pide un tipo, en el orden en que se muestran. */
export function etiquetasDe(tipo: Pick<TipoTicket, 'datos' | 'otros'>): string[] {
  return [...tipo.datos.map((dato) => DATOS_TICKET[dato]), ...tipo.otros];
}

/**
 * Los datos que mandó el asistente contra los que pide el tipo: completos y en
 * orden, o qué falta. La foto no se cree por el texto: tiene que haber llegado
 * una imagen por el chat (`foto` es su descripción, o null si no hay).
 */
export function datosDelTicket(
  tipo: TipoTicket,
  dados: ReadonlyArray<{ dato: string; valor: string }>,
  foto: string | null,
): { datos: DatoDado[] } | { faltan: string[] } {
  const porEtiqueta = new Map(dados.map(({ dato, valor }) => [normalizarTexto(dato), limpiar(valor)]));
  const datos: DatoDado[] = [];
  const faltan: string[] = [];
  for (const etiqueta of etiquetasDe(tipo)) {
    const valor = etiqueta === DATOS_TICKET.foto ? foto : porEtiqueta.get(normalizarTexto(etiqueta));
    if (valor) datos.push({ etiqueta, valor: valor.slice(0, LARGOS_SOPORTE.valor) });
    else faltan.push(etiqueta);
  }
  return faltan.length > 0 ? { faltan } : { datos };
}

/** Con menos letras, casi cualquier producto coincide. */
const LARGO_MINIMO_PRODUCTO = 3;

/**
 * Cuál de los productos es el que nombró el cliente: el que se llama igual o,
 * si no, el único que contiene lo que dijo o que está nombrado adentro. Con
 * dos posibles no se adivina: null.
 */
export function reconocerProducto(dicho: string, productos: ReadonlyArray<{ id: string; nombre: string }>): string | null {
  const buscado = normalizarTexto(dicho);
  if (buscado.length < LARGO_MINIMO_PRODUCTO) return null;
  const unico = (coincide: (nombre: string) => boolean) => {
    const ids = new Set(productos.filter(({ nombre }) => coincide(normalizarTexto(nombre))).map(({ id }) => id));
    return ids.size === 1 ? [...ids][0] : null;
  };
  return (
    unico((nombre) => nombre === buscado) ??
    unico((nombre) => nombre.length >= LARGO_MINIMO_PRODUCTO && (nombre.includes(buscado) || buscado.includes(nombre)))
  );
}

/** Los datos guardados en un ticket, sin confiar en su forma. */
export function leerDatosTicket(guardado: unknown): DatoDado[] {
  if (!Array.isArray(guardado)) return [];
  return guardado.flatMap((dato) =>
    esObjeto(dato) && typeof dato.etiqueta === 'string' && typeof dato.valor === 'string'
      ? [{ etiqueta: dato.etiqueta, valor: dato.valor }]
      : [],
  );
}
