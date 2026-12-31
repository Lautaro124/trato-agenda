"use client";

import { useMemo, useState } from "react";
import type { EstadoCobertura } from "@/lib/cobertura";
import { cn } from "@/lib/cn";
import type { EstadoMapa } from "@/lib/mapa-argentina";
import { CORTO, IconoEstado, TONO } from "./estados";

/** Un partido con sus localidades o, en la Ciudad, un barrio (que es la localidad). */
export type GrupoLugares = { id: string; nombre: string; localidades: ReadonlyArray<{ id: string; nombre: string }> };

function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function textoEstado(e: EstadoMapa | null | undefined): string {
  if (!e) return "sin marcar";
  if (e === "parcial") return "en parte";
  return CORTO[e];
}

function Chip({ estado }: Readonly<{ estado: EstadoMapa | null | undefined }>) {
  if (!estado) return <span aria-hidden className="size-6 flex-none rounded-full border border-line-strong bg-card" />;
  if (estado === "parcial") {
    return (
      <span
        aria-hidden
        className="size-6 flex-none rounded-full border border-[var(--color-primitive-green-700)] bg-[linear-gradient(135deg,var(--color-primitive-green-600)_50%,var(--color-primitive-neutral-0)_50%)]"
      />
    );
  }
  return (
    <span aria-hidden className={cn("grid size-6 flex-none place-items-center rounded-full border no-underline", TONO[estado])}>
      <IconoEstado estado={estado} size={12} />
    </span>
  );
}

/**
 * El detalle de la provincia elegida: sus partidos y localidades (o los
 * barrios de la Ciudad) para marcar con el estado elegido arriba. Es lo mismo
 * que tocar el mapa, y lo que se usa con el teclado o un lector de pantalla.
 */
export function DetalleLugares({
  provincia,
  sonBarrios,
  grupos,
  estadoProvincia,
  estadoGrupo,
  estadoLocalidad,
  pincel,
  onTocarProvincia,
  onTocarGrupo,
  onTocarLocalidad,
  onAbrir,
}: Readonly<{
  provincia: { id: string; nombre: string };
  /** En la Ciudad cada grupo es un barrio: se marca él y no tiene localidades adentro. */
  sonBarrios: boolean;
  grupos: readonly GrupoLugares[];
  estadoProvincia: EstadoCobertura | null;
  estadoGrupo: ReadonlyMap<string, EstadoMapa>;
  estadoLocalidad: ReadonlyMap<string, EstadoMapa>;
  pincel: EstadoCobertura;
  onTocarProvincia: () => void;
  onTocarGrupo: (id: string) => void;
  onTocarLocalidad: (id: string) => void;
  /** Se abrió un partido: el mapa lo muestra de cerca. */
  onAbrir: (id: string) => void;
}>) {
  const [filtro, setFiltro] = useState("");
  const [abiertos, setAbiertos] = useState<ReadonlySet<string>>(new Set());
  const buscado = normalizar(filtro);

  const visibles = useMemo(() => {
    if (!buscado) return grupos.map((g) => ({ grupo: g, localidades: g.localidades, porLocalidad: false }));
    return grupos.flatMap((g) => {
      const porNombre = normalizar(g.nombre).includes(buscado);
      const localidades = porNombre ? g.localidades : g.localidades.filter((l) => normalizar(l.nombre).includes(buscado));
      return porNombre || localidades.length > 0 ? [{ grupo: g, localidades, porLocalidad: !porNombre }] : [];
    });
  }, [grupos, buscado]);

  const tipo = sonBarrios ? "barrio" : "partido";
  const ciudad = provincia.id === "02";
  const nombreTodo = ciudad ? "Toda la Ciudad" : `Toda la provincia de ${provincia.nombre}`;

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <button
        type="button"
        onClick={onTocarProvincia}
        aria-label={`${nombreTodo}: ${textoEstado(estadoProvincia)}`}
        className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md border border-line bg-card px-3 text-left hover:bg-sunken"
      >
        <Chip estado={estadoProvincia} />
        <span className="flex flex-1 flex-col">
          <span className="text-[14.5px] font-bold text-ink">{nombreTodo}</span>
          <span className="text-[12.5px] text-ink-secondary">
            {estadoProvincia ? `Marcada: ${CORTO[estadoProvincia]}. ` : ""}Lo que marques adentro gana sobre esto.
          </span>
        </span>
      </button>

      <label className="flex flex-col gap-1">
        <span className="text-[13px] font-semibold text-ink-secondary">
          Buscar {sonBarrios ? "un barrio" : "un partido o una localidad"} de {ciudad ? "la Ciudad" : provincia.nombre}
        </span>
        <input
          type="search"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
          placeholder={sonBarrios ? "Ej.: Palermo" : "Ej.: Pilar, Caseros"}
          className="min-h-11 rounded-sm border border-line-strong bg-card px-3 text-[15px] text-ink outline-none focus:border-[var(--color-semantic-border-focus)]"
        />
      </label>

      <p className="text-[12.5px] text-ink-secondary">
        {sonBarrios
          ? "Tocá un barrio para marcarlo; tocalo de nuevo para desmarcarlo."
          : `Tocá un partido para marcarlo entero con «${CORTO[pincel]}», o abrilo para marcar sus localidades de a una.`}
      </p>

      <ul aria-label={sonBarrios ? "Barrios" : "Partidos"} className="flex max-h-[430px] flex-col gap-1.5 overflow-y-auto pr-1">
        {visibles.length === 0 && <li className="px-1 text-[13.5px] text-ink-secondary">No hay {tipo}s con ese nombre.</li>}
        {visibles.map(({ grupo, localidades, porLocalidad }) => {
          const abierto = abiertos.has(grupo.id) || porLocalidad;
          const estado = estadoGrupo.get(grupo.id);
          return (
            <li key={grupo.id} className="rounded-md border border-line bg-card">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onTocarGrupo(grupo.id)}
                  aria-label={sonBarrios ? `${grupo.nombre}: ${textoEstado(estado)}` : `Partido ${grupo.nombre}: ${textoEstado(estado)}`}
                  className="flex min-h-11 flex-1 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left hover:bg-sunken"
                >
                  <Chip estado={estado} />
                  <span className="flex flex-col">
                    <span className="text-[14px] font-semibold text-ink">{grupo.nombre}</span>
                    {!sonBarrios && (
                      <span className="text-[12px] text-ink-secondary">
                        {grupo.localidades.length === 1 ? "1 localidad" : `${grupo.localidades.length} localidades`} · {textoEstado(estado)}
                      </span>
                    )}
                  </span>
                </button>
                {!sonBarrios && grupo.localidades.length > 0 && (
                  <button
                    type="button"
                    aria-expanded={abierto}
                    aria-label={`${abierto ? "Ocultar" : "Ver"} las localidades de ${grupo.nombre}`}
                    onClick={() => {
                      if (!abierto) onAbrir(grupo.id);
                      setAbiertos((a) => {
                        const nuevo = new Set(a);
                        if (nuevo.has(grupo.id)) nuevo.delete(grupo.id);
                        else nuevo.add(grupo.id);
                        return nuevo;
                      });
                    }}
                    className="grid size-10 flex-none cursor-pointer place-items-center rounded-full text-ink-secondary hover:bg-sunken hover:text-ink"
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      aria-hidden
                      className={cn("transition-transform", abierto && "rotate-180")}
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                )}
              </div>
              {abierto && !sonBarrios && (
                <ul aria-label={`Localidades de ${grupo.nombre}`} className="flex flex-wrap gap-1.5 border-t border-line px-2.5 py-2.5">
                  {localidades.map((l) => {
                    const e = estadoLocalidad.get(l.id);
                    return (
                      <li key={l.id}>
                        <button
                          type="button"
                          onClick={() => onTocarLocalidad(l.id)}
                          aria-label={`${l.nombre}: ${textoEstado(e)}`}
                          className={cn(
                            "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold",
                            e && e !== "parcial" ? TONO[e] : "border-line bg-card text-ink hover:bg-sunken",
                          )}
                        >
                          {e && e !== "parcial" && <IconoEstado estado={e} size={12} />}
                          {l.nombre}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
