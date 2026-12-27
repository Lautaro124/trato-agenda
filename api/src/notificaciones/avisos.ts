/**
 * Textos de los avisos al dueño, como funciones puras: el mismo texto va a la
 * campanita del panel y a su propio chat de WhatsApp. Los que pueden salir por
 * email llevan además una versión para eso, sin los datos del cliente.
 */
import { formatearMonto } from '../comercio/catalogo.rules.js';
import type { SuscripcionCliente } from '../generated/prisma/client.js';
import { precioContratado } from '../comercio/suscripciones-clientes.rules.js';
import { detalleDeRenglones, fechaYHora, type RenglonVenta } from '../comercio/ventas.rules.js';

export const TIPOS_NOTIFICACION = [
  'venta_pagada',
  'pedido_manual',
  'stock_bajo',
  'stock_agotado',
  'consulta_derivada',
  'mercadopago_desconectado',
  'whatsapp_desconectado',
  'cupo_chats',
  'aviso_pago_no_enviado',
  'plantilla_no_entregada',
  'configurar_plantillas',
  'recomendacion_activada',
  'ticket_abierto',
  'suscripcion_cliente',
] as const;

export type TipoNotificacion = (typeof TIPOS_NOTIFICACION)[number];

/** Los grupos de avisos que el dueño prende o apaga para el email, en Configuración. */
export type GrupoEmail = 'ventas' | 'clientes' | 'negocio';

/** En qué grupo cae cada aviso. Los que no están acá quedan sólo en la campanita. */
export const AVISOS_POR_EMAIL: Partial<Record<TipoNotificacion, GrupoEmail>> = {
  venta_pagada: 'ventas',
  pedido_manual: 'ventas',
  suscripcion_cliente: 'ventas',
  consulta_derivada: 'clientes',
  ticket_abierto: 'clientes',
  aviso_pago_no_enviado: 'clientes',
  plantilla_no_entregada: 'clientes',
  stock_bajo: 'negocio',
  stock_agotado: 'negocio',
  mercadopago_desconectado: 'negocio',
  cupo_chats: 'negocio',
};

export type Aviso = {
  tipo: TipoNotificacion;
  titulo: string;
  cuerpo: string;
  /** Ruta del panel a la que lleva. */
  enlace?: string;
  /** Con clave, no se repite mientras haya uno igual sin leer. */
  clave?: string;
  /**
   * Si puede salir por email, su cuerpo (el asunto es el título). Sin nombre,
   * teléfono ni palabras del cliente: lo que queda en una casilla no se puede borrar después.
   */
  cuerpoEmail?: string;
};

/** Tope de lo que el cliente escribió que llega a un aviso (consultas derivadas). */
export const LARGO_MAX_CONSULTA = 300;

type VentaAvisable = {
  id: string;
  nombreCliente: string | null;
  telefonoCliente: string | null;
  totalCentavos: number | null;
  /** Ausente = pesos. */
  moneda?: string;
  medioPago: string | null;
  /** "efectivo" | "cuotas" (LAU-34); ausente o null = contado. */
  formaPago?: string | null;
  cuotas?: number | null;
  reservaVenceAt: Date | null;
  sinStockAlPagar: boolean;
  dePrueba: boolean;
  /** Sólo si se envía o se retira; la dirección no viaja en el aviso (está en Ventas). */
  entrega?: string | null;
  /** "humana" si el chat quedó para el negocio (cobro manual configurado). */
  atencion?: string;
  items: RenglonVenta[];
};

function formaDePago(venta: Pick<VentaAvisable, 'formaPago' | 'cuotas'>): string {
  if (venta.formaPago === 'efectivo') return ' Paga en efectivo (ya tiene el descuento).';
  if (venta.formaPago === 'cuotas' && venta.cuotas) return ` Eligió pagar en ${venta.cuotas} cuotas.`;
  return '';
}

function entrega(venta: Pick<VentaAvisable, 'entrega'>): string {
  if (venta.entrega === 'envio') return ' Es con envío: los datos están en Ventas.';
  if (venta.entrega === 'retiro') return ' Lo retira.';
  return '';
}

/** Quién compró, en un aviso que no lleva los datos del cliente. */
const CLIENTE_SIN_DATOS = 'Un cliente';

function quien(venta: Pick<VentaAvisable, 'nombreCliente' | 'telefonoCliente'>): string {
  const nombre = venta.nombreCliente?.trim() || CLIENTE_SIN_DATOS;
  return venta.telefonoCliente ? `${nombre} (+${venta.telefonoCliente})` : nombre;
}

function prueba(venta: Pick<VentaAvisable, 'dePrueba'>): string {
  return venta.dePrueba ? '[Prueba] ' : '';
}

export function avisoVentaPagada(venta: VentaAvisable): Aviso {
  const alerta = venta.sinStockAlPagar
    ? ' Atención: se pagó cuando ya no había stock para cubrirlo (la reserva había vencido). Devolvé el pago o reponé.'
    : '';
  const cuerpo = (cliente: string) =>
    `${cliente} pagó ${detalleDeRenglones(venta.items, venta.moneda)} por Mercado Pago. ` +
    `Coordiná la entrega por WhatsApp.${entrega(venta)}${alerta}`;
  return {
    tipo: 'venta_pagada',
    titulo: `${prueba(venta)}Venta pagada: ${formatearMonto(venta.totalCentavos ?? 0, venta.moneda)}`,
    cuerpo: cuerpo(quien(venta)),
    enlace: `/ventas?venta=${venta.id}`,
    ...(venta.dePrueba ? {} : { cuerpoEmail: cuerpo(CLIENTE_SIN_DATOS) }),
  };
}

export function avisoPedidoManual(venta: VentaAvisable): Aviso {
  const cuerpo = (cliente: string) =>
    `${cliente} pidió ${detalleDeRenglones(venta.items, venta.moneda)}.` +
    (venta.reservaVenceAt ? ` Queda reservado hasta el ${fechaYHora(venta.reservaVenceAt)}.` : '') +
    `${formaDePago(venta)} Cobrale por WhatsApp y marcalo pagado en Ventas.${entrega(venta)}` +
    (venta.atencion === 'humana' ? ` ${PAUSA_HASTA_QUE_ACTUES}` : '');
  return {
    tipo: 'pedido_manual',
    titulo: `${prueba(venta)}Pedido para cobrar: ${formatearMonto(venta.totalCentavos ?? 0, venta.moneda)}`,
    cuerpo: cuerpo(quien(venta)),
    enlace: `/ventas?venta=${venta.id}`,
    ...(venta.dePrueba ? {} : { cuerpoEmail: cuerpo(CLIENTE_SIN_DATOS) }),
  };
}

export function avisoStock(producto: { productoId: string; nombreProducto: string; stock: number }): Aviso {
  const nombre = producto.nombreProducto;
  const agotado = producto.stock <= 0;
  const cuerpo = agotado
    ? `Se vendió lo último de ${nombre}. El asistente ya les dice a los clientes que no hay.`
    : `Quedan ${producto.stock} unidades de ${nombre}.`;
  return {
    tipo: agotado ? 'stock_agotado' : 'stock_bajo',
    titulo: agotado ? `Sin stock: ${nombre}` : `Stock bajo: ${nombre}`,
    cuerpo,
    cuerpoEmail: cuerpo,
    enlace: '/productos',
    clave: `stock:${producto.productoId}`,
  };
}

export function avisoConsultaDerivada(consulta: {
  conversationId: string;
  nombreCliente: string | null;
  telefonoCliente: string | null;
  resumen: string;
  dePrueba: boolean;
}): Aviso {
  const resumen = consulta.resumen.slice(0, LARGO_MAX_CONSULTA);
  return {
    tipo: 'consulta_derivada',
    titulo: `${prueba(consulta)}Consulta de un cliente`,
    cuerpo: `${quien(consulta)} preguntó algo que el asistente no sabe responder: "${resumen}".`,
    ...(consulta.dePrueba ? {} : { cuerpoEmail: 'Un cliente preguntó algo que el asistente no sabe responder. Te espera en Chats.' }),
    // Una por conversación mientras siga sin leer (y además HORAS_ENTRE_CONSULTAS).
    clave: `consulta:${consulta.conversationId}`,
  };
}

/** Una suscripción que el asistente cobra solo: cada aviso lleva quién, y la versión para el email no. */
function deSuscripcion(
  suscripcion: SuscripcionCliente,
  titulo: string,
  cuerpo: (cliente: string) => string,
  extra: Partial<Aviso> = {},
): Aviso {
  return {
    tipo: 'suscripcion_cliente',
    titulo: `${prueba(suscripcion)}${titulo}`,
    cuerpo: cuerpo(quien(suscripcion)),
    enlace: '/ventas#suscripciones',
    ...(suscripcion.dePrueba ? {} : { cuerpoEmail: cuerpo(CLIENTE_SIN_DATOS) }),
    ...extra,
  };
}

export function avisoSuscripcionNueva(suscripcion: SuscripcionCliente): Aviso {
  const { nombreProducto } = suscripcion;
  return deSuscripcion(
    suscripcion,
    `Nueva suscripción: ${nombreProducto}`,
    (cliente) => `${cliente} contrató ${nombreProducto} (${precioContratado(suscripcion)}). Mercado Pago le cobra solo.`,
  );
}

export function avisoCobroDeSuscripcion(
  suscripcion: SuscripcionCliente,
  venta: { id: string; totalCentavos: number | null; moneda: string },
): Aviso {
  const monto = formatearMonto(venta.totalCentavos ?? 0, venta.moneda);
  return deSuscripcion(
    suscripcion,
    `Cobro de suscripción: ${monto}`,
    (cliente) => `Mercado Pago le cobró ${monto} a ${cliente === CLIENTE_SIN_DATOS ? 'un cliente' : cliente} por ${suscripcion.nombreProducto}.`,
    { tipo: 'venta_pagada', enlace: `/ventas?venta=${venta.id}` },
  );
}

export function avisoSuscripcionCancelada(suscripcion: SuscripcionCliente, porElChat: boolean): Aviso {
  const { nombreProducto } = suscripcion;
  return deSuscripcion(
    suscripcion,
    `Suscripción cancelada: ${nombreProducto}`,
    (cliente) =>
      (porElChat ? `${cliente} dio de baja ${nombreProducto} por el chat.` : `La suscripción de ${cliente} a ${nombreProducto} se canceló en Mercado Pago.`) +
      ' No se le cobra más.',
  );
}

export function avisoSuscripcionPausada(suscripcion: SuscripcionCliente): Aviso {
  const { nombreProducto } = suscripcion;
  return deSuscripcion(
    suscripcion,
    `Suscripción pausada: ${nombreProducto}`,
    (cliente) =>
      `Mercado Pago pausó la suscripción de ${cliente} a ${nombreProducto}, por ejemplo porque no pudo cobrarle. ` +
      'Mientras esté en pausa no le cobra.',
  );
}

/** Un cliente eligió una suscripción que el asistente no pudo cobrar (sin Mercado Pago, o falló el link): la activa el dueño. */
export function avisoQuiereSuscripcion(interes: {
  conversationId: string;
  nombreCliente: string | null;
  telefonoCliente: string | null;
  suscripcion: { id: string; nombre: string; precio: string };
  resumen: string;
  dePrueba: boolean;
}): Aviso {
  const { id, nombre, precio } = interes.suscripcion;
  const resumen = interes.resumen.slice(0, LARGO_MAX_CONSULTA);
  return {
    tipo: 'consulta_derivada',
    titulo: `${prueba(interes)}Un cliente quiere ${nombre}`,
    cuerpo: `${quien(interes)} quiere contratar ${nombre} (${precio}): "${resumen}". Escribile para activarla.`,
    ...(interes.dePrueba ? {} : { cuerpoEmail: `Un cliente quiere contratar ${nombre} (${precio}). Te espera en Chats.` }),
    clave: `consulta:${claveDeInteres(interes.conversationId, id)}`,
  };
}

/** Una por chat y por suscripción: una consulta anterior del mismo chat no tapa que ahora quiere contratar. */
export const claveDeInteres = (conversationId: string, suscripcionId: string) => `${conversationId}:${suscripcionId}`;

/** Lo que se le dice al dueño cuando un cobro manual deja el chat en sus manos. */
const PAUSA_HASTA_QUE_ACTUES =
  'Tu asistente no contesta en ese chat hasta que se lo devuelvas desde Chats o desde el pedido.';

/** Una respuesta a una pregunta del dueño le pasó la charla (la acción «Te pasa la charla a vos»). */
export function avisoCharlaPasada(charla: {
  conversationId: string;
  nombreCliente: string | null;
  telefonoCliente: string | null;
  pregunta: string;
  respuesta: string;
}): Aviso {
  return {
    tipo: 'consulta_derivada',
    titulo: 'Un cliente te espera en Chats',
    cuerpo:
      `${quien(charla)} contestó "${charla.respuesta.slice(0, LARGO_MAX_CONSULTA)}" a "${charla.pregunta}". ` +
      'Tu asistente no contesta en ese chat hasta que se lo devuelvas desde Chats.',
    cuerpoEmail:
      'El asistente te pasó la charla con un cliente y no contesta en ese chat hasta que se lo devuelvas desde Chats.',
    clave: `charla-pasada:${charla.conversationId}`,
  };
}

/** El asistente de soporte juntó todo lo que pide un tipo de ticket y lo abrió. */
export function avisoTicketAbierto(ticket: {
  nombreCliente: string | null;
  telefonoCliente: string | null;
  tipo: string;
  resumen: string;
  /** El chat quedó en manos del dueño. */
  pasada: boolean;
}): Aviso {
  const sigue = ticket.pasada
    ? 'Tu asistente no contesta en ese chat hasta que se lo devuelvas desde Chats.'
    : 'Tu asistente sigue atendiendo ese chat.';
  return {
    tipo: 'ticket_abierto',
    titulo: `Nuevo ticket: ${ticket.tipo}`,
    cuerpo: `${quien(ticket)}: "${ticket.resumen.slice(0, LARGO_MAX_CONSULTA)}". ${sigue}`,
    cuerpoEmail: `Un cliente tuvo un problema y ya dejó los datos que pedís. Está en Tickets. ${sigue}`,
    enlace: '/soporte',
  };
}

export function avisoMercadoPagoDesconectado(): Aviso {
  const cuerpo =
    'Tu cuenta de Mercado Pago dejó de autorizar a Trato, así que el asistente ya no manda links de ' +
    'pago: los pedidos quedan para cobrar a mano. Volvé a conectarla desde Cuenta.';
  return {
    tipo: 'mercadopago_desconectado',
    titulo: 'Mercado Pago se desconectó',
    cuerpo,
    cuerpoEmail: cuerpo,
    enlace: '/cuenta',
    clave: 'mercadopago',
  };
}

/**
 * La sesión vinculada lleva un rato sin poder conectarse y se sigue
 * reintentando sola. Por WhatsApp no va a llegar (justamente), pero queda en
 * la campanita.
 */
export function avisoWhatsappCaido(minutos: number): Aviso {
  return {
    tipo: 'whatsapp_desconectado',
    titulo: 'Tu WhatsApp se desconectó',
    cuerpo:
      `Hace más de ${minutos} minutos que el asistente no se puede conectar a tu WhatsApp, así que no está ` +
      'contestando. Seguimos intentando solos; si no vuelve, revisá que el teléfono tenga internet.',
    enlace: '/inicio',
    clave: 'whatsapp',
  };
}

/** WhatsApp rechazó la sesión y reintentar no la arregla: hay que volver a vincular. */
export function avisoWhatsappParaVolverAVincular(): Aviso {
  return {
    tipo: 'whatsapp_desconectado',
    titulo: 'Volvé a vincular tu WhatsApp',
    cuerpo:
      'WhatsApp dejó de aceptar la sesión del asistente y no va a contestar hasta que lo vuelvas a ' +
      'vincular escaneando el QR.',
    enlace: '/vincular',
    clave: 'whatsapp-vincular',
  };
}

/**
 * Al cliente no le llegó (o no se sabe si le llegó) el aviso de que su pago
 * se aprobó. Sin datos del cliente: están en Ventas, con el enlace.
 */
export function avisoPagoSinAvisar(
  ventaId: string,
  causa: 'plantilla' | 'cobro_meta' | 'incierto' | 'otra',
): Aviso {
  const que = {
    plantilla:
      'Pasaron más de 24 horas desde su último mensaje y la plantilla de WhatsApp no está lista para usarse. ' +
      'Revisala en Plantillas. El pago está registrado.',
    cobro_meta:
      'Meta no lo entregó por un problema con el medio de pago de tu cuenta de WhatsApp Business. ' +
      'Revisalo en el Administrador de WhatsApp. El pago está registrado.',
    incierto:
      'WhatsApp no confirmó el envío. No lo repetimos para no mandarlo dos veces: revisá el chat. ' +
      'El pago está registrado.',
    otra: 'WhatsApp no pudo mandar el mensaje. El pago está registrado: avisale vos al cliente.',
  }[causa];
  return {
    tipo: 'aviso_pago_no_enviado',
    titulo: causa === 'incierto' ? 'No sabemos si el cliente recibió el aviso de pago' : 'El cliente no recibió el aviso de pago',
    cuerpo: que,
    cuerpoEmail: que,
    enlace: causa === 'plantilla' ? '/plantillas' : `/ventas?venta=${ventaId}`,
    clave: `aviso-pago:${ventaId}`,
  };
}

/** Una plantilla que el dueño mandó desde un chat y Meta no entregó. Sin datos del cliente. */
export function avisoPlantillaSinEntregar(clave: string, cobroDeMeta: boolean): Aviso {
  const cuerpo = cobroDeMeta
    ? 'Meta no la entregó por un problema con el medio de pago de tu cuenta de WhatsApp Business. ' +
      'Revisalo en el Administrador de WhatsApp. La sacamos del chat.'
    : 'WhatsApp no pudo entregarle al cliente una plantilla que mandaste. La sacamos del chat.';
  return {
    tipo: 'plantilla_no_entregada',
    titulo: 'No se entregó una plantilla',
    cuerpo,
    cuerpoEmail: cuerpo,
    enlace: '/inicio',
    clave: `plantilla:${clave}`,
  };
}

/**
 * Recién conectó su número a la API oficial (o lo pasó a otra cuenta de
 * WhatsApp Business): las plantillas son de cada cuenta de Meta, así que hay
 * que armarlas desde el panel para poder retomar chats de más de 24 h.
 */
export function avisoConfigurarPlantillas(): Aviso {
  return {
    tipo: 'configurar_plantillas',
    titulo: 'Configurá tus mensajes para retomar',
    cuerpo:
      'Tu WhatsApp ya está conectado con Meta. Pasadas 24 horas desde el último mensaje de un cliente, ' +
      'WhatsApp sólo deja escribirle con plantillas aprobadas por Meta. Armalas desde Mensajes para ' +
      'retomar, así tu asistente puede volver a escribirles.',
    enlace: '/plantillas',
    clave: 'configurar-plantillas',
  };
}

/**
 * El autopiloto de recomendaciones activó una regla aprendida de los chats.
 * Sin clave: cada regla es un aviso distinto (el tope por día lo pone el autopiloto).
 */
export function avisoRecomendacionActivada(nombre: string, chats: number, compras: number): Aviso {
  return {
    tipo: 'recomendacion_activada',
    titulo: 'Activamos una recomendación aprendida',
    cuerpo:
      `«${nombre}»: la contaron ${chats} clientes y ${compras} compraron. El asistente ya la usa. ` +
      'Revisala en Recomendaciones: podés pausarla, editarla o borrarla.',
    enlace: '/recomendaciones',
  };
}

/** El texto que va al chat propio de WhatsApp: título y cuerpo, sin nada más. */
export function textoParaWhatsapp(aviso: Pick<Aviso, 'titulo' | 'cuerpo'>): string {
  return `${aviso.titulo}\n${aviso.cuerpo}`;
}

/** Aviso de cupo de chats del mes: sólo informa, el asistente sigue contestando. */
export function avisoCupoDeChats(datos: {
  usados: number;
  limite: number;
  superado: boolean;
  etiquetaMes: string;
}): Aviso {
  const titulo = datos.superado
    ? `Llegaste al tope de ${datos.limite} chats del mes`
    : `Ya usaste ${datos.usados} de ${datos.limite} chats este mes`;
  const cuerpo = `Cada cliente distinto que te escribe en el mes cuenta como un chat. El asistente sigue contestando igual.`;
  return {
    tipo: 'cupo_chats',
    titulo,
    cuerpo,
    cuerpoEmail: cuerpo,
    enlace: '/plan',
    clave: `cupo_chats:${datos.superado ? '100' : '80'}:${datos.etiquetaMes}`,
  };
}
