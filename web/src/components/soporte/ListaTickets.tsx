"use client";

import { useEffect, useState } from "react";
import { SEGMENTO } from "@/components/preguntas/segmento";
import { Button } from "@/components/ui/Button";
import { useAvisos } from "@/components/ui/Avisos";
import { cambiarEstadoTicket, obtenerTickets, type EstadoTicket, type Ticket } from "@/lib/soporte";

const FECHA = new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeStyle: "short" });

const ESTADOS: Array<{ id: EstadoTicket; titulo: string; vacio: string }> = [
  { id: "abierto", titulo: "Abiertos", vacio: "No hay tickets abiertos." },
  { id: "resuelto", titulo: "Resueltos", vacio: "Todavía no resolviste ningún ticket." },
];

/** Los tickets que abrió Soporte, el más nuevo arriba. */
export function ListaTickets({ onAbiertos }: Readonly<{ onAbiertos: (cantidad: number) => void }>) {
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
        onAbiertos(listado.abiertos);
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
      avisar(nuevo === "resuelto" ? "Ticket resuelto." : "Ticket abierto de nuevo.", "exito");
      setVuelta((previa) => previa + 1);
    } catch {
      avisar("No pudimos cambiar el ticket. Probá de nuevo.", "error");
    }
  };

  return (
    <section aria-label="Tickets de tus clientes" className="flex max-w-[860px] flex-col gap-4">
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
        <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-card">
          {tickets.map((ticket) => (
            <li key={ticket.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
              <div className="min-w-0 flex-[1_1_320px]">
                <p className="font-semibold text-ink">{ticket.tipo}</p>
                <p className="text-[13px] text-ink-secondary">
                  {ticket.cliente} · {FECHA.format(new Date(ticket.creadoAt))}
                </p>
                <p className="mt-2 text-[14.5px] break-words text-ink">{ticket.resumen}</p>
                <dl className="mt-2 grid gap-x-4 gap-y-1 text-[14px] sm:grid-cols-[max-content_1fr]">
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
              </div>
              <Button variant="secondary" onClick={() => void mover(ticket)} className="min-h-11">
                {ticket.estado === "abierto" ? "Marcar resuelto" : "Volver a abrir"}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
