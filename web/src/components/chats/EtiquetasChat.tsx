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
        aria-label={puestas.length > 0 ? `Etiquetar, ${puestas.length} ${puestas.length === 1 ? "puesta" : "puestas"}` : "Etiquetar"}
        title="Etiquetar"
        onClick={() => setAbierto((previo) => !previo)}
        className={cn(
          "relative grid size-11 cursor-pointer place-items-center rounded-full",
          abierto ? "bg-primary-subtle text-primary-active" : "text-ink-secondary hover:bg-sunken",
        )}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z" />
          <circle cx="7.5" cy="7.5" r="1" fill="currentColor" />
        </svg>
        {puestas.length > 0 && (
          <span aria-hidden className="absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-primary-hover px-1 text-[10.5px] leading-none font-bold text-white">
            {puestas.length}
          </span>
        )}
      </button>

      {/* En el celular es una hoja que sube desde abajo; con lugar, un menú al lado del botón. */}
      {abierto && (
        <button
          type="button"
          tabIndex={-1}
          aria-hidden
          onClick={() => setAbierto(false)}
          className="fixed inset-0 z-30 cursor-default bg-[rgba(26,25,23,0.45)] md:hidden"
        />
      )}
      {abierto && (
        <fieldset className="fixed inset-x-0 bottom-0 z-40 flex max-h-[80dvh] min-w-0 flex-col rounded-t-lg bg-card px-1 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] shadow-lg md:absolute md:inset-x-auto md:top-full md:right-0 md:bottom-auto md:z-20 md:mt-1 md:w-64 md:rounded-lg md:border md:border-line md:px-0 md:py-1.5 md:shadow-md">
          <legend className="sr-only">Etiquetas del chat</legend>
          <div className="flex items-center justify-between pr-1 pl-3 md:hidden">
            <p aria-hidden className="font-display text-[18px] font-bold text-ink">
              Etiquetas del chat
            </p>
            <button
              type="button"
              aria-label="Cerrar etiquetas"
              onClick={() => setAbierto(false)}
              className="grid size-11 cursor-pointer place-items-center rounded-full text-ink-secondary hover:bg-sunken"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
          {etiquetas.length === 0 ? (
            <p className="px-3 py-2 text-[13px] text-ink-secondary">
              Todavía no tenés etiquetas. Creá las que uses para ordenar tus chats.
            </p>
          ) : (
            <ul className="min-h-0 overflow-y-auto md:max-h-72">
              {etiquetas.map((etiqueta) => (
                <li key={etiqueta.id}>
                  <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-sunken md:min-h-0 md:gap-2.5">
                    <input
                      type="checkbox"
                      checked={puestas.includes(etiqueta.id)}
                      disabled={trabajando}
                      onChange={() => alternar(etiqueta.id)}
                      className="size-5 flex-none md:size-4 accent-[var(--color-semantic-primary-default)]"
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
            className="mt-1 border-t border-line px-3 py-3 text-[14px] font-bold text-link hover:underline md:pt-2 md:pb-1 md:text-[13px]"
          >
            {etiquetas.length === 0 ? "Crear etiquetas" : "Administrar etiquetas"}
          </Link>
        </fieldset>
      )}
    </div>
  );
}
