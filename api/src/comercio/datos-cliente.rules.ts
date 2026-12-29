/**
 * Los datos que el asistente de ventas le pide al cliente (para el envío o lo
 * que el comercio necesite), como funciones puras igual que ventas.rules.ts.
 *
 * La configuración vive en dos columnas del `Agent` (`haceEnvios` y
 * `datosCliente`, un Json) y lo que el cliente contestó queda como foto en
 * `Venta.datosCliente` (`[{ etiqueta, valor }]`), igual que `ItemVenta`: si el
 * dueño cambia o borra un campo después, el pedido viejo no se rompe.
 *
 * El nombre no está acá: se pide siempre y va en `Venta.nombreCliente`. Lo que
 * sí está es cómo se pide (`Agent.identificadorCliente`: nombre, nombre y
 * apellido o alias).
 *
 * "¿Envío o retiro?" sólo tiene sentido si se puede retirar: eso lo dice el
 * local del comercio (`Agent.local.retiroEnLocal`, agents/local.ts). Si hace
 * envíos y no hay retiro, todo pedido es con envío.
 */
import { leerLocal } from '../agents/local.js';
import { rubroDe } from '../agents/rubro.rules.js';
import type { Agent } from '../generated/prisma/client.js';


/**
 * El DNI no está (LAU-106): el asistente no pide documentos de identidad por
 * WhatsApp. Una configuración vieja con `dni` se lee sin ese campo (ver
 * `normalizarCampos`), así los pedidos se completan igual.
 */
export const TIPOS_CAMPO_ESTANDAR = ['codigoPostal', 'direccion', 'provincia', 'pais', 'email'] as const;
export type TipoCampoEstandar = (typeof TIPOS_CAMPO_ESTANDAR)[number];

export const TIPOS_CAMPO = [...TIPOS_CAMPO_ESTANDAR, 'personalizado'] as const;
export type TipoCampo = (typeof TIPOS_CAMPO)[number];

export const ETIQUETAS_CAMPO: Record<TipoCampoEstandar, string> = {
  codigoPostal: 'Código postal',
  direccion: 'Dirección',
  provincia: 'Provincia',
  pais: 'País',
  email: 'Email',
};

/**
 * ¿La etiqueta de un dato propio pide un documento de identidad ("DNI",
 * "Nro. de documento", "CUIL", "Pasaporte")? Se compara sin tildes, mayúsculas
 * ni separadores, para que "D.N.I." y "d n i" caigan igual. Los comercios no
 * pueden reintroducir por esta vía lo que se sacó de los campos estándar.
 */
export function esEtiquetaDeDocumento(etiqueta: string): boolean {
  return /dni|documento|cuil|pasaporte|cedula/.test(claveDeCampo(etiqueta));
}

/** Datos propios del comercio ("Entre calles", "Horario de entrega"). */
export const MAX_CAMPOS_PERSONALIZADOS = 5;
export const MAX_CAMPOS = TIPOS_CAMPO_ESTANDAR.length + MAX_CAMPOS_PERSONALIZADOS;
export const LARGO_MIN_ETIQUETA = 2;
export const LARGO_MAX_ETIQUETA = 40;
/** Lo que se guarda de cada respuesta del cliente: una dirección entra de sobra. */
export const LARGO_MAX_VALOR = 200;

export const ENTREGAS = ['envio', 'retiro'] as const;
export type Entrega = (typeof ENTREGAS)[number];

/** Un campo configurado, siempre con su etiqueta (la de los estándar es fija). */
export type CampoCliente = { tipo: TipoCampo; etiqueta: string; obligatorio: boolean };

/** Lo que se guarda en `Agent.datosCliente`: los estándar sin etiqueta. */
export type CampoGuardado =
  | { tipo: TipoCampoEstandar; obligatorio: boolean }
  | { tipo: 'personalizado'; etiqueta: string; obligatorio: boolean };

/**
 * Cómo identifica el asistente al cliente en el pedido (`Agent.identificadorCliente`).
 * Va en `Venta.nombreCliente` igual que siempre; lo que cambia es qué le pide.
 * Un valor que no se conoce se lee como `nombre`, el comportamiento de siempre.
 */
export const IDENTIFICADORES_CLIENTE = ['nombre', 'nombreCompleto', 'alias'] as const;
export type IdentificadorCliente = (typeof IDENTIFICADORES_CLIENTE)[number];

export function leerIdentificadorCliente(valor: unknown): IdentificadorCliente {
  return typeof valor === 'string' && (IDENTIFICADORES_CLIENTE as readonly string[]).includes(valor)
    ? (valor as IdentificadorCliente)
    : 'nombre';
}

export type ConfigDatosCliente = {
  /** Qué le pide para identificarlo. */
  identificador: IdentificadorCliente;
  haceEnvios: boolean;
  /** El cliente puede retirar en el local (`Agent.local.retiroEnLocal`). */
  puedeRetirar: boolean;
  campos: CampoCliente[];
};

/** Una respuesta del cliente tal como queda en la venta. */
export type DatoCliente = { etiqueta: string; valor: string };

function esTipoEstandar(tipo: unknown): tipo is TipoCampoEstandar {
  return typeof tipo === 'string' && (TIPOS_CAMPO_ESTANDAR as readonly string[]).includes(tipo);
}

/** "Código Postal", "codigo_postal" y "codigoPostal" son el mismo campo. */
export function claveDeCampo(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function limpiarEtiqueta(etiqueta: string): string {
  return etiqueta.replace(/\s+/g, ' ').trim().slice(0, LARGO_MAX_ETIQUETA);
}

/**
 * Lo que manda el dueño (DTO ya validado) a lo que se guarda: sin repetidos
 * (un estándar dos veces, o un personalizado que se llama como otro campo),
 * sin etiqueta en los estándar y con el tope de personalizados.
 */
export function normalizarCampos(
  entrada: ReadonlyArray<{ tipo: string; etiqueta?: string; obligatorio: boolean }>,
): CampoGuardado[] {
  const vistas = new Set<string>();
  const campos: CampoGuardado[] = [];
  let personalizados = 0;
  for (const campo of entrada) {
    const obligatorio = campo.obligatorio === true;
    if (esTipoEstandar(campo.tipo)) {
      const clave = claveDeCampo(ETIQUETAS_CAMPO[campo.tipo]);
      if (vistas.has(clave)) continue;
      vistas.add(clave);
      campos.push({ tipo: campo.tipo, obligatorio });
    } else if (campo.tipo === 'personalizado' && typeof campo.etiqueta === 'string') {
      const etiqueta = limpiarEtiqueta(campo.etiqueta);
      const clave = claveDeCampo(etiqueta);
      if (etiqueta.length < LARGO_MIN_ETIQUETA || !clave || vistas.has(clave) || esEtiquetaDeDocumento(etiqueta)) continue;
      if (personalizados >= MAX_CAMPOS_PERSONALIZADOS) continue;
      vistas.add(clave);
      personalizados++;
      campos.push({ tipo: 'personalizado', etiqueta, obligatorio });
    }
  }
  return campos;
}

/**
 * `Agent.datosCliente` es Json: se valida la forma al leer en vez de castear,
 * igual que `leerTiposEvento`. Lo que no cierra se descarta sin romper.
 */
export function leerCamposCliente(json: unknown): CampoCliente[] {
  if (!Array.isArray(json)) return [];
  const crudos = json.flatMap((item) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return [];
    const { tipo, etiqueta, obligatorio } = item as Record<string, unknown>;
    if (typeof tipo !== 'string' || typeof obligatorio !== 'boolean') return [];
    return [{ tipo, etiqueta: typeof etiqueta === 'string' ? etiqueta : undefined, obligatorio }];
  });
  return normalizarCampos(crudos).map((campo) =>
    campo.tipo === 'personalizado' ? campo : { ...campo, etiqueta: ETIQUETAS_CAMPO[campo.tipo] },
  );
}

export function leerConfigDatosCliente(
  agent: { haceEnvios: boolean; datosCliente: unknown; identificadorCliente?: unknown; rubro?: string | null } & Partial<Pick<Agent, 'local'>>,
): ConfigDatosCliente {
  // Un servicio no se envía ni se retira (rubro.rules.ts): el pedido no lleva entrega.
  const tienda = rubroDe(agent) === 'productos';
  return {
    identificador: leerIdentificadorCliente(agent.identificadorCliente),
    haceEnvios: tienda && agent.haceEnvios === true,
    puedeRetirar: tienda && leerLocal(agent)?.retiroEnLocal === true,
    campos: leerCamposCliente(agent.datosCliente),
  };
}

/** Hay que preguntar "¿envío o retiro?": hace envíos y también se puede retirar. */
export function eligeEntrega(config: ConfigDatosCliente): boolean {
  return config.haceEnvios && config.puedeRetirar;
}

/** `Venta.datosCliente`, leído con la misma tolerancia. */
export function leerDatosDeVenta(json: unknown): DatoCliente[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((item) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return [];
    const { etiqueta, valor } = item as Record<string, unknown>;
    if (typeof etiqueta !== 'string' || typeof valor !== 'string') return [];
    return [{ etiqueta, valor }];
  });
}

export function leerEntrega(valor: unknown): Entrega | null {
  return valor === 'envio' || valor === 'retiro' ? valor : null;
}

/** ¿El asistente tiene algo que preguntar además del nombre? */
export function pideDatos(config: ConfigDatosCliente): boolean {
  return config.haceEnvios || config.campos.length > 0;
}

/**
 * Qué campos corresponden a este pedido: si el cliente elige entre envío y
 * retiro, sólo cuando es con envío (el que retira no da su dirección); si no
 * elige (todo va con envío, o el comercio no hace envíos), siempre.
 */
export function camposAPedir(config: ConfigDatosCliente, entrega: Entrega | null): CampoCliente[] {
  if (eligeEntrega(config) && entrega !== 'envio') return [];
  return config.campos;
}

// Las etiquetas del dominio no llevan puntos: sin cuantificadores superpuestos, no hay backtracking (ReDoS).
const EMAIL = /^[^\s@]{1,64}@[^\s@.]+(?:\.[^\s@.]+)+$/;

/** Revisa lo que se puede revisar (hoy, el email) o devuelve el problema. */
function revisarValor(campo: CampoCliente, valor: string): { valor: string } | { problema: string } {
  if (campo.tipo === 'email') {
    return EMAIL.test(valor) ? { valor } : { problema: `el email ${JSON.stringify(valor)} no parece válido` };
  }
  return { valor };
}

export type ResultadoDatosPedido =
  | { ok: true; entrega: Entrega | null; datos: DatoCliente[] }
  | { ok: false; motivo: string };

/**
 * Lo que mandó el modelo al cerrar un pedido (`crear_pedido`) contra lo que el
 * comercio pide.
 * Los campos se emparejan por etiqueta (sin tildes ni mayúsculas); lo que no
 * está configurado se ignora, así el asistente no puede guardar datos que el
 * dueño no pidió.
 */
export function validarDatosPedido(
  config: ConfigDatosCliente,
  args: { entrega?: unknown; datosCliente?: unknown },
): ResultadoDatosPedido {
  if (!pideDatos(config)) return { ok: true, entrega: null, datos: [] };

  let entrega: Entrega | null = null;
  if (config.haceEnvios && !config.puedeRetirar) {
    // Sin retiro, todo pedido es con envío: no hay nada que elegir.
    entrega = 'envio';
  } else if (eligeEntrega(config)) {
    entrega = leerEntrega(args.entrega);
    if (!entrega) {
      return {
        ok: false,
        motivo:
          'Falta saber si lo quiere con envío o si lo retira: preguntáselo y mandá entrega "envio" o "retiro" ' +
          `en crear_pedido.`,
      };
    }
  }

  const campos = camposAPedir(config, entrega);
  const recibidos = new Map<string, string>();
  for (const dato of Array.isArray(args.datosCliente) ? args.datosCliente : []) {
    if (typeof dato !== 'object' || dato === null) continue;
    const { campo, valor } = dato as Record<string, unknown>;
    if (typeof campo !== 'string' || typeof valor !== 'string') continue;
    const limpio = valor.replace(/\s+/g, ' ').trim().slice(0, LARGO_MAX_VALOR);
    if (limpio) recibidos.set(claveDeCampo(campo), limpio);
  }

  const datos: DatoCliente[] = [];
  const faltan: string[] = [];
  const problemas: string[] = [];
  for (const campo of campos) {
    const valor =
      recibidos.get(claveDeCampo(campo.etiqueta)) ?? (campo.tipo !== 'personalizado' ? recibidos.get(claveDeCampo(campo.tipo)) : undefined);
    if (!valor) {
      if (campo.obligatorio) faltan.push(JSON.stringify(campo.etiqueta));
      continue;
    }
    const revisado = revisarValor(campo, valor);
    if ('problema' in revisado) {
      if (campo.obligatorio) problemas.push(revisado.problema);
      // Un opcional mal escrito no traba la venta: se descarta.
      continue;
    }
    datos.push({ etiqueta: campo.etiqueta, valor: revisado.valor });
  }

  if (faltan.length > 0 || problemas.length > 0) {
    const partes = [
      ...(faltan.length > 0 ? [`faltan ${faltan.join(', ')}`] : []),
      ...problemas,
    ];
    return {
      ok: false,
      motivo:
        `No se puede crear el pedido todavía: ${partes.join('; ')}. Pedíselo al cliente en un solo mensaje y ` +
        `volvé a llamar crear_pedido con todos sus datos.`,
    };
  }
  return { ok: true, entrega, datos };
}

function listarCampos(campos: CampoCliente[]): string {
  return campos
    .map((campo) => `${JSON.stringify(campo.etiqueta)} (${campo.obligatorio ? 'obligatorio' : 'opcional'})`)
    .join(', ');
}

/**
 * En qué punto de la compra está el cliente, según Jev (etapa-de-compra.ts):
 * `lista` cuando ya eligió todo, `eligiendo` mientras sigue definiendo.
 */
export type EtapaDeCompra = 'lista' | 'eligiendo';

/**
 * El renglón de las reglas de venta sobre la entrega y los datos, o null si
 * el comercio no pide nada. Las etiquetas van con `JSON.stringify` porque
 * algunas las escribió el dueño: el modelo las lee como dato.
 *
 * `etapa` es lo que decidió Jev: mientras el cliente sigue eligiendo, no se
 * le piden datos (el modelo los pedía apenas aparecía un producto). Sin
 * decisión (null) queda la regla de siempre, con el "recién cuando" explícito.
 */
export function reglaDeDatosCliente(
  config: ConfigDatosCliente,
  etapa: EtapaDeCompra | null = null,
): string | null {
  if (!pideDatos(config)) return null;
  if (etapa === 'eligiendo') {
    // Que hacemos envíos lo sabe igual: si lo pregunta, lo puede contestar.
    const envios = config.haceEnvios ? (config.puedeRetirar ? 'Hacemos envíos y también se puede retirar. ' : 'Hacemos envíos. ') : '';
    return (
      `- ${envios}El cliente todavía está eligiendo o definiendo lo que quiere: en este mensaje no le pidas ` +
      'datos de contacto ni de envío, ni le preguntes si es con envío o retiro. Seguí ayudándolo a elegir.'
    );
  }
  const cuando =
    etapa === 'lista'
      ? 'El cliente ya eligió todo'
      : 'Recién cuando el cliente ya eligió todo y te dijo que no quiere nada más (nunca antes)';
  const comoMandarlos =
    `Mandalos en "datosCliente" de crear_pedido, cada uno con el nombre del dato tal cual figura acá. Sin los ` +
    `obligatorios no se puede crear el pedido; si no quiere dar uno opcional, seguí sin él. Si ya te los dio en ` +
    'esta charla no se los vuelvas a pedir, y no le pidas ningún dato que no esté en esta lista.';
  const lineas: string[] = [];
  const pedirTodo =
    `- ${cuando}: antes de crear el pedido pedile en un solo mensaje (puede ser la única ` +
    `pregunta con varias cosas): ${listarCampos(config.campos)}. ${comoMandarlos}`;
  if (config.haceEnvios && !config.puedeRetirar) {
    lineas.push(
      '- Hacemos envíos y no hay retiro: todos los pedidos van con envío, así que no le preguntes si ' +
        `lo retira. Mandá entrega "envio" en crear_pedido.`,
    );
    if (config.campos.length > 0) lineas.push(pedirTodo);
  } else if (config.haceEnvios) {
    lineas.push(
      `- Hacemos envíos. ${cuando}: antes de crear el pedido preguntale si lo ` +
        `quiere con envío o si lo retira, y mandá la respuesta en "entrega" de crear_pedido ("envio" o "retiro").`,
    );
    if (config.campos.length > 0) {
      lineas.push(
        `- Si es con envío, pedile en un solo mensaje (puede ser la única pregunta con varias cosas): ` +
          `${listarCampos(config.campos)}. ${comoMandarlos} Si lo retira, no se los pidas.`,
      );
    }
  } else {
    lineas.push(pedirTodo);
  }
  return lineas.join('\n');
}

/**
 * El renglón de las reglas de venta sobre cómo identificar al cliente, o null
 * con `nombre`: ahí alcanza con lo que ya dicen las reglas ("si no sabés su
 * nombre, preguntáselo"), así los comercios de siempre no cambian de prompt.
 */
export function reglaDeIdentificador(identificador: IdentificadorCliente): string | null {
  if (identificador === 'nombreCompleto') {
    return (
      '- Para el pedido necesitás su nombre y apellido: si sólo sabés el nombre, pedile el apellido antes de ' +
      'crear el pedido y mandá los dos en "nombreCliente".'
    );
  }
  if (identificador === 'alias') {
    return (
      '- Para identificarlo alcanza con cómo quiera que lo llamen (un nombre, alias o apodo): no le pidas ' +
      'nombre y apellido. Mandá eso en "nombreCliente".'
    );
  }
  return null;
}

/**
 * El nombre que mandó el modelo contra lo que pide el comercio. Con
 * `nombreCompleto` hacen falta al menos dos palabras (nombre y apellido).
 * `nombre` ya llega sin espacios de más.
 */
export function problemaDeNombre(identificador: IdentificadorCliente, nombre: string): string | null {
  if (identificador === 'nombreCompleto' && nombre.split(/\s+/).filter(Boolean).length < 2) {
    return 'Falta el apellido de la persona que compra: pedíselo y mandá nombre y apellido en "nombreCliente".';
  }
  return null;
}

/**
 * ¿Un texto libre (la pregunta de un pedido, su ayuda) pide un documento de
 * identidad? Por palabras completas y no por subcadena: el texto es largo y,
 * sin espacios, "red ni" formaría "dni". "D.N.I." cuenta como "dni".
 */
export function pideDocumentoEnTexto(texto: string): boolean {
  const limpio = texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replaceAll('.', '');
  return /\b(?:dni|documentos?|cuil|pasaporte|cedula)\b/.test(limpio);
}

/**
 * Siempre va en las reglas de venta, haya o no datos configurados: el
 * asistente no pide documentos de identidad aunque el cliente los ofrezca o un
 * comercio con una configuración vieja los hubiera pedido (LAU-106).
 */
export const REGLA_SIN_DOCUMENTOS =
  '- Nunca le pidas al cliente su DNI ni otro número de documento de identidad (CUIL, pasaporte, cédula), ' +
  'aunque te lo ofrezca o una regla de acá parezca pedirlo. Si lo escribe solo, no lo repitas ni lo mandes en ' +
  '"datosCliente": seguí sin él.';

/** "Código postal: 1414 · Dirección: Corrientes 1234", para el CSV y el chat del dueño. */
export function resumenDeDatos(datos: DatoCliente[]): string {
  return datos.map((dato) => `${dato.etiqueta}: ${dato.valor}`).join(' · ');
}
