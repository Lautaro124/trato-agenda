import { IsIn, IsOptional, Matches } from 'class-validator';
import { MONEDAS, type Moneda } from '../comercio/catalogo.rules.js';
import type { Etapa } from './etapas.rules.js';
import type { Cobertura, DEFINICIONES, Tasa } from './lectura.rules.js';
import type { Tema, TemaSoporte } from './preguntas.rules.js';
import type { MetricasTickets } from './tickets.rules.js';
import { SIN_ZONA, ZONAS, type Zona } from './zona.rules.js';

/** Las zonas por las que se puede filtrar: cada provincia, o los chats sin zona. */
export const FILTROS_ZONA = [...(Object.keys(ZONAS) as Zona[]), SIN_ZONA] as const;
export type FiltroZona = Zona | typeof SIN_ZONA;

const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** Filtros de `GET /performance`. Sin fechas, los últimos 30 días (como el histórico). */
export class FiltrosPerformanceQuery {
  @IsOptional()
  @Matches(DIA, { message: 'desde tiene que ser AAAA-MM-DD.' })
  desde?: string;

  @IsOptional()
  @Matches(DIA, { message: 'hasta tiene que ser AAAA-MM-DD.' })
  hasta?: string;

  /** La moneda de los pedidos, pagos y montos. Por defecto, pesos; nunca se mezclan. */
  @IsOptional()
  @IsIn(MONEDAS)
  moneda?: Moneda;

  /** Sólo los chats de esa zona (todas las métricas). Sin ella, todos. */
  @IsOptional()
  @IsIn(FILTROS_ZONA)
  zona?: FiltroZona;
}

export type ConteosConversion = {
  /** Chats nuevos del período. */
  chats: number;
  /** De esos, los que hicieron un pedido. */
  conPedido: number;
  /** Pedidos de esos chats, en la moneda pedida. */
  pedidos: number;
  /** De esos pedidos, los pagados. */
  pagados: number;
  /** Chats nuevos que terminaron en un pago. */
  conPago: number;
  /** Lo cobrado de esos pedidos pagados, en la moneda pedida. */
  cobradoCentavos: number;
};

export type Conversion = ConteosConversion & {
  chatAPedido: Tasa;
  pedidoAPago: Tasa;
  chatAPago: Tasa;
};

/** Los chats que escribieron por primera vez ese día ("YYYY-MM-DD" del negocio), con sus pedidos y pagos. */
export type DiaPerformance = ConteosConversion & { dia: string };

/** Los chats que escribieron por primera vez en esa hora (0 a 23, hora del negocio), sumando todos los días del período. */
export type HoraPerformance = ConteosConversion & { hora: number };

/** El período anterior de igual largo, con los mismos filtros. */
export type PeriodoAnterior = {
  rango: { primerDia: string; ultimoDia: string };
  datos: Cobertura;
  /** null si el período no tiene datos (es anterior al registro). */
  conversion: Conversion | null;
  porDia: DiaPerformance[] | null;
};

export type EtapaPublica = {
  etapa: Etapa;
  total: number;
  activos: number;
  estancados: number;
  abandonados: number;
  /** Pasaron a una persona. */
  derivados: number;
  /** Les cotizaron el envío. */
  consultaronEnvio: number;
};

export type ProductoPerformance = {
  productoId: string;
  codigo: string;
  nombre: string;
  /** Chats nuevos del período que lo vieron, lo pidieron y lo pagaron. */
  vieron: number;
  pidieron: number;
  pagaron: number;
  vioAPidio: Tasa;
  pidioAPago: Tasa;
  unidades: number;
  cobradoCentavos: number;
  /** La etapa donde más se quedan los chats que lo vieron y no pagaron. */
  cortanEn: Etapa | null;
};

export type ZonaPerformance = {
  zona: FiltroZona;
  nombre: string;
  chats: number;
  /** De esos chats, cuántos tienen la zona inferida por la característica (no la dio el cliente). */
  inferidas: number;
  conPedido: number;
  conPago: number;
  chatAPedido: Tasa;
  chatAPago: Tasa;
};

export type PreguntasPerformance = {
  /** Chats nuevos del período ya clasificados, de `chats`. */
  analizados: number;
  chats: number;
  porTema: Array<{ tema: Tema; nombre: string; total: number; sinResolver: number; ejemplos: string[] }>;
  porProducto: Array<{ productoId: string; nombre: string; total: number; sinResolver: number; temaPrincipal: Tema }>;
  /** Qué preguntaron los chats que no pagaron, según la etapa en la que quedaron. */
  dondeSeQuedan: Array<{ etapa: Etapa; tema: Tema; total: number }>;
};

/** Los chats nuevos del período a los que el asistente les cotizó el envío. */
export type EnvioPerformance = {
  /** El módulo de envíos está prendido: sin él, el asistente no cotiza y no se registra nada. */
  moduloActivo: boolean;
  consultaron: number;
  /** De esos, los que siguen activos sin pedido: están cotizando ahora. */
  cotizando: number;
  conPedido: number;
  conPago: number;
  consultaAPedido: Tasa;
  consultaAPago: Tasa;
};

/** Lo que preguntaron los chats que empezó a atender Soporte en el período, clasificado por el modelo (inferencia). */
export type PreguntasSoporte = {
  chats: number;
  /** De esos chats, los ya clasificados. */
  analizados: number;
  porTema: Array<{ tema: TemaSoporte; nombre: string; total: number; sinResolver: number; ejemplos: string[] }>;
};

/** Los tickets de soporte abiertos en el período, sin nada que identifique al cliente. */
export type SoportePerformance = MetricasTickets & {
  /** Qué tanto cubren los tickets al período: arrancan con el primero que sigue guardado (se borran a los 12 meses). */
  datos: Cobertura;
  preguntas: PreguntasSoporte;
};

export type PerformancePublica = {
  moneda: Moneda;
  /** La zona por la que se filtró, o null si son todas. */
  zona: FiltroZona | null;
  rango: { primerDia: string; ultimoDia: string };
  /** Qué tanto cubre el registro al período: arranca con el primer chat registrado de la cuenta. */
  datos: Cobertura;
  /** Día del primer chat registrado, o null si todavía no hay ninguno. */
  registroDesde: string | null;
  definiciones: typeof DEFINICIONES;
  conversion: Conversion;
  /** Un elemento por día del período; suman `conversion`. */
  porDia: DiaPerformance[];
  /** Las 24 horas del día, de 0 a 23; suman `conversion`. Con un solo día es el "en vivo" de hoy. */
  porHora: HoraPerformance[];
  /** Chats nuevos por día de la semana (lunes primero) y hora: 7 filas de 24. */
  porDiaYHora: number[][];
  anterior: PeriodoAnterior;
  etapas: EtapaPublica[];
  productos: ProductoPerformance[];
  /** Los chats nuevos del período por zona (siempre todas, aunque se filtre por una). */
  zonas: ZonaPerformance[];
  /** Las preguntas de los clientes, clasificadas por el modelo (inferencia). */
  preguntas: PreguntasPerformance;
  /** Null si la cuenta no hace envíos. */
  envio: EnvioPerformance | null;
  /** Null si la cuenta no tiene prendido Soporte. */
  soporte: SoportePerformance | null;
};
