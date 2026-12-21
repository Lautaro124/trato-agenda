"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";

type Plegado<T> = Readonly<{ visibles: T[]; ocultos: number; abierto: boolean; alternar: () => void }>;

/**
 * Muestra las primeras etiquetas y guarda el resto detrás de «Ver N más».
 * `fijada` es la que no se puede ocultar (el filtro elegido): ocupa el último
 * lugar visible.
 */
export function usePlegado<T>(items: T[], maximo: number, fijada?: (item: T) => boolean): Plegado<T> {
  const [abierto, setAbierto] = useState(false);
  // Por una sola no vale la pena plegar: el botón ocuparía el mismo lugar.
  const sobran = items.length > maximo + 1;
  let visibles = items;
  if (sobran && !abierto) {
    visibles = items.slice(0, maximo);
    const elegida = fijada && items.find(fijada);
    if (elegida !== undefined && !visibles.includes(elegida)) visibles = [...visibles.slice(0, -1), elegida];
  }
  return { visibles, ocultos: sobran ? items.length - maximo : 0, abierto, alternar: () => setAbierto(!abierto) };
}

/** El botón que despliega o pliega las etiquetas. Si no sobra ninguna, no aparece. */
export function BotonVerMas({
  plegado,
  que,
}: Readonly<{ plegado: Plegado<unknown>; /** Qué se despliega, para lectores de pantalla: «productos». */ que: string }>) {
  const { ocultos, abierto, alternar } = plegado;
  if (ocultos === 0) return null;
  return (
    <button
      type="button"
      aria-expanded={abierto}
      onClick={alternar}
      className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-dashed border-line-strong px-3 text-[13.5px] font-bold text-link hover:bg-sunken"
    >
      {abierto ? "Ver menos" : `Ver ${ocultos} más`}
      <span className="sr-only"> {que}</span>
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={cn("transition-transform", abierto && "rotate-180")}
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>
  );
}
