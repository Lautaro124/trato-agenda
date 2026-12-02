"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { FONDO_COLOR, type ColorEtiqueta, type EtiquetaChat } from "@/lib/etiquetas";

/** La ruta donde se crean y editan las etiquetas. */
export const RUTA_ETIQUETAS = "/chats/etiquetas";

/** El punto de color de una etiqueta. */
export function PuntoEtiqueta({ color, className }: Readonly<{ color: ColorEtiqueta; className?: string }>) {
  return <span aria-hidden className={cn("size-2.5 flex-none rounded-full", FONDO_COLOR[color], className)} />;
}

/** Una etiqueta manual puesta en un chat. */
export function EtiquetaManual({ etiqueta }: Readonly<{ etiqueta: EtiquetaChat }>) {
  return (
    <span
      title={etiqueta.descripcion ?? undefined}
      className="inline-flex h-[22px] max-w-full items-center gap-1.5 rounded-full border border-line bg-card px-2 text-xs font-semibold text-ink"
    >
      <PuntoEtiqueta color={etiqueta.color} className="size-2" />
      <span className="truncate">{etiqueta.nombre}</span>
    </span>
  );
}

/** Las etiquetas del chat en el orden en que las creaste (las que ya no existen no se muestran). */
export function etiquetasDelChat(ids: string[], todas: EtiquetaChat[]): EtiquetaChat[] {
  const puestas = new Set(ids);
  return todas.filter((etiqueta) => puestas.has(etiqueta.id));
}

/**
 * El botón "Etiquetar" del chat abierto: como en WhatsApp, marcás o
 * desmarcás tus etiquetas y se guarda al toque. Abajo, el acceso para
 * crearlas o editarlas.
 */
export function SelectorEtiquetas({
  etiquetas,
  puestas,
  trabajando,
  onCambiar,
}: Readonly<{
  etiquetas: EtiquetaChat[];
  puestas: string[];
  trabajando: boolean;
  onCambiar: (ids: string[]) => void;
}>) {
  const [abierto, setAbierto] = useState(false);
  const contenedor = useRef<HTMLDivElement>(null);

  // Se cierra con Escape o tocando afuera.
  useEffect(() => {
    if (!abierto) return;
    const afuera = (evento: PointerEvent) => {
      if (!contenedor.current?.contains(evento.target as Node)) setAbierto(false);
    };
    const tecla = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setAbierto(false);
    };
    document.addEventListener("pointerdown", afuera);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("pointerdown", afuera);
      document.removeEventListener("keydown", tecla);
    };
  }, [abierto]);

  const alternar = (id: string) => {
    onCambiar(puestas.includes(id) ? puestas.filter((puesta) => puesta !== id) : [...puestas, id]);
  };

  return (
    <div ref={contenedor} className="relative">
      <button
        type="button"
        aria-expanded={abierto}
        aria-haspopup="true"
        onClick={() => setAbierto((previo) => !previo)}
        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-card px-3 text-[13px] font-semibold text-ink hover:bg-sunken"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z" />
          <circle cx="7.5" cy="7.5" r="1" fill="currentColor" />
        </svg>
        Etiquetar
        {puestas.length > 0 && <span className="text-ink-secondary">· {puestas.length}</span>}
      </button>

      {abierto && (
        <fieldset className="absolute right-0 z-20 mt-1.5 flex w-64 max-w-[calc(100vw-2rem)] min-w-0 flex-col rounded-lg border border-line bg-card py-1.5 shadow-md">
          <legend className="sr-only">Etiquetas del chat</legend>
          {etiquetas.length === 0 ? (
            <p className="px-3 py-2 text-[13px] text-ink-secondary">
              Todavía no tenés etiquetas. Creá las que uses para ordenar tus chats.
            </p>
          ) : (
            <ul className="max-h-72 overflow-y-auto">
              {etiquetas.map((etiqueta) => (
                <li key={etiqueta.id}>
                  <label className="flex cursor-pointer items-start gap-2.5 px-3 py-2 hover:bg-sunken">
                    <input
                      type="checkbox"
                      checked={puestas.includes(etiqueta.id)}
                      disabled={trabajando}
                      onChange={() => alternar(etiqueta.id)}
                      className="mt-0.5 size-4 flex-none accent-[var(--color-semantic-primary-default)]"
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex items-center gap-1.5 text-[14px] font-semibold text-ink">
                        <PuntoEtiqueta color={etiqueta.color} />
                        <span className="truncate">{etiqueta.nombre}</span>
                      </span>
                      {etiqueta.descripcion && (
                        <span className="line-clamp-2 text-xs text-ink-secondary">{etiqueta.descripcion}</span>
                      )}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <Link
            href={RUTA_ETIQUETAS}
            className="mt-1 border-t border-line px-3 pt-2 pb-1 text-[13px] font-semibold text-primary hover:underline"
          >
            {etiquetas.length === 0 ? "Crear etiquetas" : "Administrar etiquetas"}
          </Link>
        </fieldset>
      )}
    </div>
  );
}
