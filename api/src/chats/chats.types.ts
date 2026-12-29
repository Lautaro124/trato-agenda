import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { FORMAS_DE_PAGO, type FormaDePago } from '../comercio/condiciones-pago.rules.js';
import { LARGO_MAX_NOTA, MAX_CANTIDAD_POR_ITEM, MAX_ITEMS_POR_PEDIDO } from '../comercio/ventas.rules.js';
import { LARGO_MAX_EMAIL, type EstadoSuscripcionCliente } from '../comercio/suscripciones-clientes.rules.js';
import type { MensajePublico } from '../comercio/ventas.types.js';
import type { EstadoChat } from '../performance/lectura.rules.js';
import type { Etapa } from '../performance/etapas.rules.js';
import type { AccionChat, AnalisisVenta, Temperatura } from './analisis.rules.js';
import type { AtencionChat } from './atencion.js';
import type { EtiquetaTrato } from './etiquetas.rules.js';
import type { EtiquetaChatPublica } from './etiquetas.types.js';
import type { MotivoChat } from './motivo.rules.js';
import { ESTADOS_TRATO, type EstadoTrato } from './trato.rules.js';

/** Tope de un mensaje que el dueño manda desde el panel (sincronizado con web/src/lib/chats.ts). */
export const LARGO_MAX_MENSAJE_PANEL = 1000;

/** Un chat de la lista: sólo lo que muestra la pantalla de Chats. */
export type ChatResumen = {
  id: string;
  /** El nombre que dio el cliente, si lo dio. */
  nombre: string | null;
  /** El número del cliente; null si el JID no es un número (cuentas con LID). */
  telefono: string | null;
  atencion: AtencionChat;
  ultimo: MensajePublico | null;
  /** Lo atiende una persona y el último mensaje es del cliente: nadie le contestó. */
  teEspera: boolean;
  /** Contexto del negocio: el próximo turno (agenda) o el pedido abierto (ventas). */
  turno: { inicio: Date } | null;
  pedido: { estado: string } | null;
  /** Sólo en cuentas de ventas: la etapa más avanzada del chat y si está activo, estancado o abandonado. */
  venta: { etapa: Etapa; estado: EstadoChat; derivado: boolean } | null;
  /** Sólo en cuentas de ventas: lo que marcó el dueño o salió del último pedido. */
  trato: EstadoTrato | null;
  /** Sólo en ventas, con análisis y sin trato cerrado: qué tan cerca está de comprar (estimado). */
  temperatura: Temperatura | null;
  /** Sólo en ventas: el producto que más le interesa (de la base) o, si no hay, el tema que le importa. */
  tema: { tipo: 'producto' | 'tema'; texto: string } | null;
  /** Por qué necesita al dueño ahora; null si el bot se encarga. */
  accion: AccionChat | null;
  /** Ids de las etiquetas que le puso el dueño, en el orden de sus etiquetas. */
  etiquetas: string[];
  /** Sólo en ventas: el mensaje para retomar que espera su hora, si hay uno. */
  seguimiento: { programadoPara: Date } | null;
  /** Para qué vino: un cliente para ganar, uno para cuidar o un problema de soporte. */
  motivo: MotivoChat;
};

export type ListaChats = {
  chats: ChatResumen[];
  cuenta: { todos: number; asistente: number; humana: number };
  /** Todas las etiquetas del dueño: los filtros de la lista y lo que se puede poner en un chat. */
  etiquetas: EtiquetaChatPublica[];
  /** Las etiquetas automáticas de Trato que el dueño prendió (además de Todos, Vos y Bot). */
  etiquetasTrato: EtiquetaTrato[];
};

export type MensajeChat = MensajePublico & { id: string };

export type DetalleChat = {
  chat: ChatResumen;
  mensajes: MensajeChat[];
  /** Por la API oficial: si se le puede escribir libremente o hace falta una plantilla. null si no aplica. */
  ventana: 'abierta' | 'cerrada' | null;
  /**
   * El mensaje para retomar que espera su hora. `texto` es cómo saldría con la
   * plantilla activa; null si hoy no se puede armar (se muestra `mensaje`).
   */
  seguimiento: { programadoPara: Date; mensaje: string; texto: string | null } | null;
};

/** Resultado de cambiar quién contesta: el chat y si el asistente va a contestar lo pendiente. */
export type CambioDeAtencion = { chat: ChatResumen; contesta: boolean };

export class CambiarAtencionDto {
  /** true: lo atiende el dueño. false: vuelve al asistente. */
  @IsBoolean()
  humana!: boolean;

  /** Al devolverlo: que el asistente conteste lo que el cliente escribió sin respuesta. */
  @IsOptional()
  @IsBoolean()
  contestar?: boolean;

  /** Contexto breve para el asistente al devolverlo. Es un dato, nunca una instrucción. */
  @IsOptional()
  @IsString()
  @MaxLength(LARGO_MAX_NOTA)
  nota?: string;
}

export class EnviarMensajeDto {
  @IsString()
  @Length(1, LARGO_MAX_MENSAJE_PANEL)
  texto!: string;

  /** Llave de idempotencia que genera la web: reintentar con la misma no manda el mensaje dos veces. */
  @IsUUID()
  clave!: string;
}

/** Los campos de texto del multipart de una foto o un documento (el archivo va aparte). */
export class EnviarAdjuntoDto {
  /** El pie: lo que escribió el dueño. Puede ir vacío. */
  @IsOptional()
  @IsString()
  @MaxLength(LARGO_MAX_MENSAJE_PANEL)
  texto?: string;

  /** El nombre del archivo, aparte del multipart para que los acentos lleguen bien. Se limpia en adjuntos.rules.ts. */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  nombre?: string;

  @IsUUID()
  clave!: string;
}

export class EnviarPlantillaDto {
  @IsString()
  @Length(1, 64)
  plantillaId!: string;

  /** Lo que escribió el dueño, por clave de variable. Cada valor se valida al armar el mensaje. */
  @IsObject()
  valores!: Record<string, unknown>;

  @IsUUID()
  clave!: string;
}

/** Los indicadores rápidos de Inicio, de los últimos `dias` días. */
export type IndicadoresChats = {
  dias: number;
  /** Chats que escribieron por primera vez en el período. */
  nuevos: number;
  /** Chats en los que el dueño tomó el control en el período. */
  intervenciones: number;
  /** De los nuevos, los que llegaron a una venta pagada (ventas) o a un turno (agenda). */
  convertidos: number;
  /** "venta" o "turno", según el tipo de asistente. */
  conversionA: 'venta' | 'turno';
};

/** Un producto que el cliente vio o pidió, con lo que sale hoy (precios de la base, nunca del modelo). */
export type ProductoDeInteres = {
  id: string;
  nombre: string;
  /** "pidio" si llegó a pedirlo; si no, "vio". */
  tipo: 'vio' | 'pidio';
  moneda: string;
  precioListaCentavos: number;
  /** Con la mejor promo vigente; igual al de lista si no hay. */
  contadoCentavos: number;
  /** Con el descuento por pagar en efectivo; null si el comercio no lo ofrece. */
  efectivoCentavos: number | null;
  planes: Array<{ cuotas: number; totalCentavos: number; cuotaCentavos: number; recargoCentavos: number }>;
  /** Sólo en productos a demanda: días hábiles para tenerlo. */
  plazoEntregaDias: number | null;
  /** Si se cobra por suscripción: el precio ya escrito con su período ("$ 60.000 por mes"). No va en un pedido. */
  suscripcion: { precio: string } | null;
};

/** Una suscripción que el cliente de este chat contrató o tiene por contratar. Sin el email ni ids de Mercado Pago. */
export type SuscripcionDelChat = {
  id: string;
  productoId: string | null;
  nombreProducto: string;
  /** Ya escrito, con cada cuánto se cobra. */
  precio: string;
  estado: EstadoSuscripcionCliente;
  /** Sólo mientras está pendiente y el link no venció: para mandárselo al cliente. */
  linkPago: string | null;
  cobrosHechos: number;
  createdAt: Date;
};

/** Lo que el dueño necesita para cerrar la venta: resumen, interés y el pedido actual. */
export type FichaChat = {
  /** El resumen que guarda el asistente del cliente. */
  resumen: string | null;
  productos: ProductoDeInteres[];
  pedido: { id: string; estado: string; totalCentavos: number | null; moneda: string } | null;
  /** Las suscripciones del chat, la más nueva primero. */
  suscripciones: SuscripcionDelChat[];
  trato: EstadoTrato | null;
  /** Inteligencia comercial estimada por el asistente; null si todavía no hay. */
  analisis: (AnalisisVenta & { temperatura: Temperatura }) | null;
};

export class ItemTratoDto {
  @IsString()
  @Length(1, 64)
  productoId!: string;

  @IsInt()
  @Min(1)
  @Max(MAX_CANTIDAD_POR_ITEM)
  cantidad!: number;
}

/** El dueño pide el link de una suscripción para mandárselo al cliente del chat. */
export class LinkSuscripcionDto {
  @IsString()
  @Length(1, 64)
  productoId!: string;

  /** Mercado Pago lo pide: es el de la cuenta con la que el cliente va a pagar. Se valida en el servicio. */
  @IsString()
  @MaxLength(LARGO_MAX_EMAIL)
  email!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  nombreCliente?: string;
}

/** El dueño marca el trato del chat. Para crear el pedido hacen falta los productos. */
export class CambiarTratoDto {
  @IsIn(ESTADOS_TRATO)
  estado!: EstadoTrato;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_ITEMS_POR_PEDIDO)
  @ValidateNested({ each: true })
  @Type(() => ItemTratoDto)
  items?: ItemTratoDto[];

  @IsOptional()
  @IsIn(FORMAS_DE_PAGO)
  formaPago?: FormaDePago;

  @IsOptional()
  @IsInt()
  @Min(2)
  @Max(48)
  cuotas?: number;
}
