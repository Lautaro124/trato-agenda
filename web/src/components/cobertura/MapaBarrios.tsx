"use client";

import { cn } from "@/lib/cn";
import { BARRIOS_CABA, type EstadoCobertura } from "@/lib/cobertura";
import { CORTO, IconoEstado, TONO } from "./estados";

/**
 * Los barrios de la Ciudad en un esquema: cada toque marca el barrio con el
 * estado elegido, o lo desmarca si ya lo tenía.
 */
export function MapaBarrios({
  estados,
  onTocar,
}: Readonly<{ estados: ReadonlyMap<string, EstadoCobertura>; onTocar: (id: string, nombre: string) => void }>) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-[12.5px] text-ink-secondary sm:hidden">Deslizá el mapa para ver los barrios del este.</p>
    <div className="overflow-x-auto pb-1">
      <ul
        aria-label="Barrios de la Ciudad de Buenos Aires"
        className="grid min-w-[600px] grid-cols-8 gap-1.5"
      >
        {BARRIOS_CABA.map((barrio) => {
          const estado = estados.get(barrio.id);
          return (
            <li key={barrio.id} style={{ gridRow: barrio.fila, gridColumn: barrio.columna }}>
              <button
                type="button"
                onClick={() => onTocar(barrio.id, barrio.nombre)}
                aria-label={`${barrio.nombre}: ${estado ? CORTO[estado] : "sin marcar"}`}
                className={cn(
                  "flex min-h-14 w-full cursor-pointer flex-col items-center justify-center gap-0.5 rounded-sm border px-1 py-1.5 text-center text-[11.5px] leading-tight font-semibold",
                  "transition-[transform,box-shadow] duration-100 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:-translate-y-px hover:shadow-md active:scale-[0.97] motion-reduce:transition-none",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-semantic-border-focus)]",
                  estado ? TONO[estado] : "border-line bg-card text-ink",
                )}
              >
                {estado && <IconoEstado estado={estado} />}
                <span>{barrio.nombre}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
    </div>
  );
}
