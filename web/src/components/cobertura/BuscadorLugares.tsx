"use client";

import { useEffect, useId, useState } from "react";
import { buscarLugares } from "@/lib/cobertura";
import type { Ubicacion } from "@/lib/envios";

const ESPERA_BUSQUEDA_MS = 250;

/** Provincias, localidades y CP del catálogo: nunca elige solo, el dueño toca la opción. */
export function BuscadorLugares({
  marcados,
  onElegir,
}: Readonly<{ marcados: ReadonlySet<string>; onElegir: (ubicacion: Ubicacion) => void }>) {
  const id = useId();
  const [consulta, setConsulta] = useState("");
  const [resultados, setResultados] = useState<Ubicacion[]>([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    const q = consulta.trim();
    if (q.length < 2) return;
    const temporizador = setTimeout(() => {
      buscarLugares(q)
        .then((encontradas) => {
          setResultados(encontradas);
          setError(false);
        })
        .catch(() => setError(true));
    }, ESPERA_BUSQUEDA_MS);
    return () => clearTimeout(temporizador);
  }, [consulta]);
  const visibles = consulta.trim().length >= 2 ? resultados : [];

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[14px] font-bold text-ink">
        ¿Trabajás fuera de este mapa?
      </label>
      <input
        id={id}
        type="search"
        value={consulta}
        onChange={(e) => setConsulta(e.target.value)}
        placeholder="Buscá una provincia, localidad o código postal"
        maxLength={80}
        autoComplete="off"
        className="min-h-11 rounded-sm border border-line-strong bg-card px-3 text-[15px] text-ink outline-none focus:border-[var(--color-semantic-border-focus)]"
      />
      <span className="text-[13px] text-ink-secondary">Se marca con lo que elegiste arriba.</span>
      {error && <p className="text-[13.5px] text-danger-text">No pudimos buscar. Probá de nuevo.</p>}
      {visibles.length > 0 && (
        <ul aria-label="Lugares encontrados" className="flex flex-col rounded-md border border-line-strong bg-card p-1 shadow-md">
          {visibles.map((u) => {
            const clave = u.nivel === "provincia" ? `provincia:${u.provinciaId}` : u.nivel === "localidad" ? `localidad:${u.localidadId}` : `cp:${u.cp}`;
            const ya = marcados.has(clave);
            return (
              <li key={`${clave}:${u.provinciaId}`}>
                <button
                  type="button"
                  disabled={ya}
                  onClick={() => {
                    onElegir(u);
                    setConsulta("");
                  }}
                  className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-sm px-3 py-2 text-left text-[14.5px] text-ink hover:bg-sunken disabled:cursor-default disabled:text-ink-secondary"
                >
                  <span>{u.etiqueta}</span>
                  {ya && <span className="text-[13px]">Ya está</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
