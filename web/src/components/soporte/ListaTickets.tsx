"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { SEGMENTO } from "@/components/preguntas/segmento";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useAvisos } from "@/components/ui/Avisos";
import { cambiarEstadoTicket, obtenerTickets, statusDe, TITULO_ESTADO, type EstadoTicket, type Ticket } from "@/lib/soporte";

const FECHA = new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeStyle: "short" });

const ESTADOS: Array<{ id: EstadoTicket; titulo: string; vacio: string }> = [
  { id: "abierto", titulo: "Abiertos", vacio: "No hay tickets abiertos." },
  { id: "resuelto", titulo: "Cerrados", vacio: "Todavía no cerraste ningún ticket." },
];

/**
 * Los tickets que abrió Soporte, el más nuevo arriba: en qué estado está cada
 * uno, qué problema es, si lo atiende la IA o una persona, en qué anda y un
 * enlace directo al chat.
 */
export function ListaTickets({ onAbiertos }: Readonly<{ onAbiertos?: (cantidad: number) => void }>) {
  const { avisar } = useAvisos();
  const [estado, setEstado] = useState<EstadoTicket>("abierto");
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [error, setError] = useState(false);
  const [vuelta, setVuelta] = useState(0);

  useEffect(() => {
    let vigente = true;
    obtenerTickets(estado)
      .then((listado) => {
        if (!vigente) return;
        setTickets(listado.tickets);
        setError(false);
        onAbiertos?.(listado.abiertos);
      })
      .catch(() => vigente && setError(true));
    return () => {
      vigente = false;
    };
  }, [estado, vuelta, onAbiertos]);

  const mover = async (ticket: Ticket) => {
    const nuevo: EstadoTicket = ticket.estado === "abierto" ? "resuelto" : "abierto";
    try {
      await cambiarEstadoTicket(ticket.id, nuevo);
      avisar(nuevo === "resuelto" ? "Ticket cerrado." : "Ticket abierto de nuevo.", "exito");
      setVuelta((previa) => previa + 1);
    } catch {
      avisar("No pudimos cambiar el ticket. Probá de nuevo.", "error");
    }
  };

  return (
    <section aria-label="Tickets de tus clientes" className="flex max-w-[960px] flex-col gap-4">
      <div role="radiogroup" aria-label="Qué tickets ver" className="flex gap-2">
        {ESTADOS.map(({ id, titulo }) => (
          <label key={id} className={SEGMENTO}>
            <input
              type="radio"
              name="estado-tickets"
              className="sr-only"
              checked={estado === id}
              onChange={() => {
                setTickets(null);
                setEstado(id);
              }}
            />
            {titulo}
          </label>
        ))}
      </div>
      {error ? (
        <p role="alert" className="rounded-md bg-danger-subtle px-4 py-3 text-danger-text">
          No pudimos cargar los tickets. Probá de nuevo en un rato.
        </p>
      ) : tickets === null ? (
        <p className="text-sm text-muted">Cargando los tickets…</p>
      ) : tickets.length === 0 ? (
        <p className="text-ink-secondary">{ESTADOS.find(({ id }) => id === estado)?.vacio}</p>
      ) : (
        <ul aria-label="Tickets" className="flex flex-col divide-y divide-line rounded-lg border border-line bg-card">
          {tickets.map((ticket) => (
            <FilaTicket key={ticket.id} ticket={ticket} onMover={() => void mover(ticket)} />
          ))}
        </ul>
      )}
    </section>
  );
}

function FilaTicket({ ticket, onMover }: Readonly<{ ticket: Ticket; onMover: () => void }>) {
  const status = statusDe(ticket);
  const abierto = ticket.estado === "abierto";
  return (
    <li aria-label={`${ticket.tipo}, ${ticket.cliente}`} className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-[1_1_320px]">
          <p className="font-semibold break-words text-ink">{ticket.tipo}</p>
          <p className="text-[13px] text-ink-secondary">
            {ticket.cliente} · {FECHA.format(new Date(ticket.creadoAt))}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge tone={abierto ? "primary" : "neutral"}>{TITULO_ESTADO[ticket.estado]}</Badge>
          {abierto && <Badge tone={ticket.atiendeAsistente ? "info" : "warning"}>{ticket.atiendeAsistente ? "Lo atiende la IA" : "Lo atendés vos"}</Badge>}
          <Badge tone={status.tono}>{status.titulo}</Badge>
        </div>
      </div>

      <p className="text-[14.5px] break-words text-ink">{ticket.resumen}</p>

      {(ticket.producto || ticket.datos.length > 0) && (
        <details className="text-[14px]">
          <summary className="min-h-11 cursor-pointer content-center font-semibold text-link">Ver lo que contó el cliente</summary>
          <dl className="mt-1 grid gap-x-4 gap-y-1 sm:grid-cols-[max-content_1fr]">
            {ticket.producto && (
              <div className="contents">
                <dt className="text-ink-secondary">Producto</dt>
                <dd className="min-w-0 break-words text-ink">{ticket.producto}</dd>
              </div>
            )}
            {ticket.datos.map(({ etiqueta, valor }) => (
              <div key={etiqueta} className="contents">
                <dt className="text-ink-secondary">{etiqueta}</dt>
                <dd className="min-w-0 break-words text-ink">{valor}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Link
          href={`/inicio?chat=${encodeURIComponent(ticket.conversationId)}`}
          className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-on shadow-sm hover:bg-primary-hover active:bg-primary-active"
        >
          Ir a la conversación
        </Link>
        <Button variant="secondary" onClick={onMover} className="min-h-11">
          {abierto ? "Cerrar ticket" : "Volver a abrir"}
        </Button>
      </div>
    </li>
  );
}
