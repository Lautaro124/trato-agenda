/**
 * Las métricas de los tickets de soporte para el panel de rendimiento, como
 * funciones puras. La base son los tickets abiertos en el período, por su
 * propia fecha (no la de los chats nuevos): un problema suele llegar después
 * de la compra. Definiciones en docs/performance.md.
 */
import { diasEntre, type Rango } from '../comercio/historico.rules.js';
import { claveDia, horaLocal } from '../conversation/graph/agenda-rules.js';

/** Productos con tickets que devuelve la lectura. */
export const MAX_PRODUCTOS_CON_TICKETS = 20;

export type TicketMedido = {
  tipoId: string;
  tipoNombre: string;
  createdAt: Date;
  /** Null si sigue abierto (o si se volvió a abrir). */
  resueltoAt: Date | null;
  producto: { id: string; nombre: string } | null;
};

export type ConteosTickets = {
  tickets: number;
  /** De esos, los que ya están resueltos. */
  resueltos: number;
  /** Lo que tardaron en resolverse, sumado: dividido por `resueltos` da el promedio. */
  segundosResolucion: number;
};

export type TipoConTickets = {
  tipoId: string;
  nombre: string;
  tickets: number;
  sinResolver: number;
  /** Null si todavía no se resolvió ninguno: no es lo mismo que 0. */
  segundosPromedio: number | null;
};

export type ProductoConTickets = {
  productoId: string;
  nombre: string;
  tickets: number;
  sinResolver: number;
  /** El tipo de ticket que más se repite en ese producto. */
  tipoPrincipal: string;
};

export type MetricasTickets = {
  porDia: Array<ConteosTickets & { dia: string }>;
  /** Las 24 horas, de 0 a 23. */
  porHora: Array<ConteosTickets & { hora: number }>;
  porTipo: TipoConTickets[];
  porProducto: ProductoConTickets[];
  /** Tickets que no se pudieron atar a un producto de la cuenta. */
  sinProducto: number;
};

const vacio = (): ConteosTickets => ({ tickets: 0, resueltos: 0, segundosResolucion: 0 });

function sumar(conteos: ConteosTickets, ticket: TicketMedido): void {
  conteos.tickets += 1;
  if (!ticket.resueltoAt) return;
  conteos.resueltos += 1;
  conteos.segundosResolucion += Math.max(0, Math.round((ticket.resueltoAt.getTime() - ticket.createdAt.getTime()) / 1000));
}

const masTicketsPrimero = <T extends { tickets: number; sinResolver: number; nombre: string }>(a: T, b: T) =>
  b.tickets - a.tickets || b.sinResolver - a.sinResolver || a.nombre.localeCompare(b.nombre);

function agrupar(tickets: TicketMedido[], clave: (ticket: TicketMedido) => string): Map<string, TicketMedido[]> {
  const grupos = new Map<string, TicketMedido[]>();
  for (const ticket of tickets) {
    const grupo = grupos.get(clave(ticket));
    if (grupo) grupo.push(ticket);
    else grupos.set(clave(ticket), [ticket]);
  }
  return grupos;
}

/** Por tipo y no por nombre: si el dueño lo renombró, vale el nombre del ticket más nuevo. */
function porTipo(tickets: TicketMedido[]): TipoConTickets[] {
  return [...agrupar(tickets, (ticket) => ticket.tipoId)]
    .map(([tipoId, grupo]) => {
      const conteos = vacio();
      for (const ticket of grupo) sumar(conteos, ticket);
      return {
        tipoId,
        nombre: (grupo.at(-1) as TicketMedido).tipoNombre,
        tickets: conteos.tickets,
        sinResolver: conteos.tickets - conteos.resueltos,
        segundosPromedio: conteos.resueltos > 0 ? Math.round(conteos.segundosResolucion / conteos.resueltos) : null,
      };
    })
    .sort(masTicketsPrimero);
}

function porProducto(tickets: TicketMedido[]): ProductoConTickets[] {
  const conProducto = tickets.filter((ticket) => ticket.producto);
  return [...agrupar(conProducto, (ticket) => ticket.producto?.id ?? '')]
    .map(([productoId, grupo]) => ({
      productoId,
      nombre: grupo[0].producto?.nombre ?? '',
      tickets: grupo.length,
      sinResolver: grupo.filter((ticket) => !ticket.resueltoAt).length,
      tipoPrincipal: porTipo(grupo)[0].nombre,
    }))
    .sort(masTicketsPrimero)
    .slice(0, MAX_PRODUCTOS_CON_TICKETS);
}

/** Todo lo que muestra el panel, a partir de los tickets del período del más viejo al más nuevo. */
export function medirTickets(rango: Rango, tickets: TicketMedido[]): MetricasTickets {
  const porDia = diasEntre(rango.primerDia, rango.ultimoDia).map((dia) => ({ ...vacio(), dia }));
  const dias = new Map(porDia.map((fila) => [fila.dia, fila]));
  const porHora = Array.from({ length: 24 }, (_, hora) => ({ ...vacio(), hora }));
  for (const ticket of tickets) {
    const dia = dias.get(claveDia(ticket.createdAt));
    if (dia) sumar(dia, ticket);
    sumar(porHora[Number(horaLocal(ticket.createdAt).slice(0, 2)) % 24], ticket);
  }
  return {
    porDia,
    porHora,
    porTipo: porTipo(tickets),
    porProducto: porProducto(tickets),
    sinProducto: tickets.filter((ticket) => !ticket.producto).length,
  };
}
