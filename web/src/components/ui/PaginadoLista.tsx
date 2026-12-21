"use client";

import { useState } from "react";

/** Cuántas entran al lado del formulario sin empujarlo fuera de la pantalla. */
const POR_PAGINA = 5;

export type Paginado = Readonly<{
  pagina: number;
  paginas: number;
  /** Posición de la primera y de la que sigue a la última de la página, para `slice`. */
  desde: number;
  hasta: number;
  total: number;
  setPagina: (pagina: number) => void;
  /** Va a la página donde está esa posición de la lista. */
  mostrar: (indice: number) => void;
}>;

/** Las páginas de una lista que ya está toda en memoria. */
export function usePaginado(total: number): Paginado {
  const [pedida, setPagina] = useState(0);
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  // Al eliminar puede quedar pedida una página que ya no existe.
  const pagina = Math.min(pedida, paginas - 1);
  const desde = pagina * POR_PAGINA;
  return {
    pagina,
    paginas,
    desde,
    hasta: Math.min(total, desde + POR_PAGINA),
    total,
    setPagina,
    mostrar: (indice) => setPagina(Math.floor(Math.max(0, indice) / POR_PAGINA)),
  };
}

const BOTON =
  "grid size-11 flex-none cursor-pointer place-items-center rounded-md border border-line-strong bg-card text-ink hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-35";

function Flecha({ d }: Readonly<{ d: string }>) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** Anterior y siguiente al pie de una lista. Con una sola página no aparece. */
export function PaginadoLista({
  paginado,
  elegido,
  etiqueta,
}: Readonly<{
  paginado: Paginado;
  /** Posición de lo que se está editando: si quedó en otra página, ofrece volver. */
  elegido: number;
  etiqueta: string;
}>) {
  const { pagina, paginas, desde, hasta, total, setPagina, mostrar } = paginado;
  if (paginas === 1) return null;
  const fuera = elegido >= 0 && (elegido < desde || elegido >= hasta);
  return (
    <>
      <nav aria-label={etiqueta} className="flex items-center justify-between gap-2 pt-1">
        <button type="button" aria-label="Página anterior" disabled={pagina === 0} onClick={() => setPagina(pagina - 1)} className={BOTON}>
          <Flecha d="m15 18-6-6 6-6" />
        </button>
        <span aria-live="polite" className="flex flex-col text-center text-[13px] text-ink-secondary">
          <strong className="text-ink">
            Página {pagina + 1} de {paginas}
          </strong>
          <span>
            {desde + 1} a {hasta} de {total}
          </span>
        </span>
        <button
          type="button"
          aria-label="Página siguiente"
          disabled={pagina === paginas - 1}
          onClick={() => setPagina(pagina + 1)}
          className={BOTON}
        >
          <Flecha d="m9 18 6-6-6-6" />
        </button>
      </nav>
      {fuera && (
        <button
          type="button"
          onClick={() => mostrar(elegido)}
          className="min-h-11 cursor-pointer rounded-md bg-sunken px-3 text-[13px] font-semibold text-link max-md:hidden"
        >
          Estás editando la {elegido + 1}. Volver a ella
        </button>
      )}
    </>
  );
}
