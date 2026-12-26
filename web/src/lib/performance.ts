/**
 * Rendimiento de productos y chats (LAU-30): la forma de `GET /performance`
 * (copia a mano de api/src/performance/performance.types.ts) y cómo se
 * muestra. Las definiciones de cada métrica vienen de la API, tal cual.
 */
import { apiFetch } from "@/lib/api";
import { ErrorDeApi, type Moneda } from "@/lib/productos";

export const ETAPAS = ["consulta", "vio_productos", "eligiendo", "lista", "pedido", "pagado"] as const;
export type Etapa = (typeof ETAPAS)[number];

export const ETIQUETA_ETAPA: Record<Etapa, string> = {
  consulta: "Consultó",
  vio_productos: "Vio productos",
  eligiendo: "Eligiendo",
  lista: "Listo para comprar",
  pedido: "Hizo el pedido",
  pagado: "Pagó",
};

/** Copia a mano de ZONAS en api/src/performance/zona.rules.ts. */
const PARES_ZONA = [
  ["caba", "Ciudad de Buenos Aires"],
  ["amba", "CABA o Gran Buenos Aires"],
  ["buenos_aires", "Buenos Aires"],
  ["catamarca", "Catamarca"],
  ["chaco", "Chaco"],
  ["chubut", "Chubut"],
  ["cordoba", "Córdoba"],
  ["corrientes", "Corrientes"],
  ["entre_rios", "Entre Ríos"],
  ["formosa", "Formosa"],
  ["jujuy", "Jujuy"],
  ["la_pampa", "La Pampa"],
  ["la_rioja", "La Rioja"],
  ["mendoza", "Mendoza"],
  ["misiones", "Misiones"],
  ["neuquen", "Neuquén"],
  ["rio_negro", "Río Negro"],
  ["salta", "Salta"],
  ["san_juan", "San Juan"],
  ["san_luis", "San Luis"],
  ["santa_cruz", "Santa Cruz"],
  ["santa_fe", "Santa Fe"],
  ["santiago_del_estero", "Santiago del Estero"],
  ["tierra_del_fuego", "Tierra del Fuego"],
  ["tucuman", "Tucumán"],
] as const;
export type ClaveZona = (typeof PARES_ZONA)[number][0];
export const ZONAS = Object.fromEntries(PARES_ZONA) as Record<ClaveZona, string>;
export type FiltroZona = ClaveZona | "sin_zona";

/** Copia a mano de TEMAS en api/src/performance/preguntas.rules.ts. */
export const TEMAS = {
  precio: "Precio",
  envio: "Envío",
  stock: "Stock",
  medidas: "Medidas y materiales",
  pago: "Formas de pago",
  plazos: "Plazos de entrega",
  local: "Local y retiro",
  otro: "Otro",
} as const;
export type Tema = keyof typeof TEMAS;

export type PreguntasPerformance = {
  analizados: number;
  chats: number;
  porTema: Array<{ tema: Tema; nombre: string; total: number; sinResolver: number; ejemplos: string[] }>;
  porProducto: Array<{ productoId: string; nombre: string; total: number; sinResolver: number; temaPrincipal: Tema }>;
  dondeSeQuedan: Array<{ etapa: Etapa; tema: Tema; total: number }>;
};

/** `valor` null es "sin datos" (no hubo base), que no es lo mismo que 0 %. */
export type Tasa = { valor: number | null };

export type ConteosConversion = {
  chats: number;
  conPedido: number;
  pedidos: number;
  pagados: number;
  conPago: number;
  cobradoCentavos: number;
};

export type ConversionPerformance = ConteosConversion & {
  chatAPedido: Tasa;
  pedidoAPago: Tasa;
  chatAPago: Tasa;
};

/** Los chats que escribieron por primera vez ese día, con sus pedidos y pagos. */
export type DiaPerformance = ConteosConversion & { dia: string };

/** Lo mismo, por la hora del día (0 a 23) en que escribieron. */
export type HoraPerformance = ConteosConversion & { hora: number };

export type Cobertura = "completos" | "parciales" | "sin_datos";

export type Rango = { primerDia: string; ultimoDia: string };

type Conteo<K extends string> = Record<K, number>;
type Tasas<K extends string> = Record<K, Tasa>;

export type EtapaPerformance = Conteo<"total" | "activos" | "estancados" | "abandonados" | "derivados" | "consultaronEnvio"> & {
  etapa: Etapa;
};

/**
 * Los chats nuevos del período a los que el asistente les cotizó el envío.
 * `cotizando`: siguen activos y todavía no hicieron un pedido.
 */
export type EnvioPerformance = Conteo<"consultaron" | "cotizando" | "conPedido" | "conPago"> &
  Tasas<"consultaAPedido" | "consultaAPago"> & { moduloActivo: boolean };

export type ProductoPerformance = Conteo<"vieron" | "pidieron" | "pagaron" | "unidades" | "cobradoCentavos"> &
  Tasas<"vioAPidio" | "pidioAPago"> & {
    productoId: string;
    codigo: string;
    nombre: string;
    cortanEn: Etapa | null;
  };

/** `inferidas`: cuántos chats tienen la zona inferida por la característica del celular. */
export type ZonaPerformance = Conteo<"chats" | "inferidas" | "conPedido" | "conPago"> &
  Tasas<"chatAPedido" | "chatAPago"> & { zona: FiltroZona; nombre: string };

export type ConteosTickets = Conteo<"tickets" | "resueltos" | "segundosResolucion">;

/** Los tickets que abrió Soporte en el período. `segundosPromedio` null: todavía no se resolvió ninguno. */
export type SoportePerformance = {
  datos: Cobertura;
  porDia: Array<ConteosTickets & { dia: string }>;
  porHora: Array<ConteosTickets & { hora: number }>;
  porTipo: Array<Conteo<"tickets" | "sinResolver"> & { tipoId: string; nombre: string; segundosPromedio: number | null }>;
  porProducto: Array<Conteo<"tickets" | "sinResolver"> & { productoId: string; nombre: string; tipoPrincipal: string }>;
  sinProducto: number;
  /** Lo que preguntaron los chats que atendió Soporte, agrupado por la IA. */
  preguntas: {
    chats: number;
    analizados: number;
    porTema: Array<{ tema: string; nombre: string; total: number; sinResolver: number; ejemplos: string[] }>;
  };
};

export type Performance = {
  moneda: Moneda;
  zona: FiltroZona | null;
  rango: Rango;
  datos: Cobertura;
  registroDesde: string | null;
  definiciones: {
    base: string;
    chatAPedido: string;
    pedidoAPago: string;
    chatAPago: string;
    estancado: string;
    abandonado: string;
    sinDatos: string;
    preguntas: string;
    zona: string;
    tickets: string;
    envio: string;
    cobrado: string;
    porDia: string;
    porHora: string;
    comparacion: string;
  };
  conversion: ConversionPerformance;
  /** Un elemento por día del período; suman `conversion`. */
  porDia: DiaPerformance[];
  /** Las 24 horas, de 0 a 23; suman `conversion`. */
  porHora: HoraPerformance[];
  /** Chats nuevos por día de la semana (lunes primero) y hora: 7 filas de 24. */
  porDiaYHora: number[][];
  /** El período anterior de igual largo: sin conteos si es previo al registro. */
  anterior: {
    rango: Rango;
    datos: Cobertura;
    conversion: ConversionPerformance | null;
    porDia: DiaPerformance[] | null;
  };
  etapas: EtapaPerformance[];
  productos: ProductoPerformance[];
  zonas: ZonaPerformance[];
  preguntas: PreguntasPerformance;
  /** Null si la cuenta no hace envíos. */
  envio: EnvioPerformance | null;
  /** Null si la cuenta no tiene prendido Soporte. */
  soporte: SoportePerformance | null;
};

export type FiltrosPerformance = { desde: string; hasta: string; moneda: Moneda; zona: FiltroZona | "" };

/** Lo que dice la falla genérica: la pantalla lo reconoce para mostrar su texto tranquilizador. */
export const ERROR_DE_CARGA = "No pudimos cargar el rendimiento.";

export async function obtenerPerformance(filtros: FiltrosPerformance): Promise<Performance> {
  const params = new URLSearchParams({ desde: filtros.desde, hasta: filtros.hasta });
  if (filtros.moneda !== "ARS") params.set("moneda", filtros.moneda);
  if (filtros.zona) params.set("zona", filtros.zona);
  const res = await apiFetch(`/performance?${params.toString()}`);
  if (!res.ok) {
    const cuerpo = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
    const mensaje = Array.isArray(cuerpo?.message) ? cuerpo.message[0] : cuerpo?.message;
    throw new ErrorDeApi(res.status < 500 && mensaje ? mensaje : ERROR_DE_CARGA);
  }
  return (await res.json()) as Performance;
}

/** "22/10/2026" a partir de "2026-10-22". */
export function diaLegible(dia: string): string {
  const [anio, mes, d] = dia.split("-");
  return `${Number(d)}/${Number(mes)}/${anio}`;
}

const HORA = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "17:42", en la hora del negocio. */
export function horaLegible(instante: number): string {
  return HORA.format(new Date(instante));
}
