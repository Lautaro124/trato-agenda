"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import {
  COMPARACIONES,
  DATOS,
  graficosDe,
  GRUPOS_DATOS,
  datosDisponibles,
  NOMBRE_GRAFICO,
  NOMBRE_PERIODO,
  NOMBRE_TAMANO,
  nuevoId,
  PERIODOS_TARJETA,
  resolverTarjeta,
  TAMANOS,
  type Alcance,
  type Comparar,
  type DatoId,
  type Grafico,
  type PeriodoTarjeta,
  type Tamano,
  type Tarjeta,
} from "@/lib/panel-rendimiento";
import { claveDia, sumarDias } from "@/lib/ventas";
import { ContenidoTarjeta, type ContextoPanel } from "./Tarjeta";

const FOCUSABLES = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** El dibujito de cada tipo de gráfico. */
const ICONO: Record<Grafico, string> = {
  numero: "M10 3 8 19M18 3l-2 16M4 8h20M3 14h20",
  lineas: "M2 18 9 10l5 4 8-10",
  area: "M2 20V14l7-6 5 4 8-8v16Z",
  columnas: "M5 20V12M11 20V6M17 20V10M23 20V3",
  barras: "M3 4h18M3 11h12M3 18h7",
  dona: "M14 2a9 9 0 1 0 9 9h-9Z",
  embudo: "M2 3h24l-8 8v8l-8 2v-10Z",
  tabla: "M2 3h24v16H2ZM2 9h24M2 14h24M10 3v16",
  calor: "M3 3h5v5H3ZM11 3h5v5h-5ZM19 3h5v5h-5ZM3 12h5v5H3ZM11 12h5v5h-5Z",
};

const SEGMENTO = "flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-sm px-2 text-[13px] font-semibold whitespace-nowrap";
const SEGMENTO_ACTIVO = "bg-card text-ink shadow-sm";
const SEGMENTO_INACTIVO = "text-ink-secondary hover:text-ink";

function Paso({ numero, children }: Readonly<{ numero: number; children: string }>) {
  return (
    <h3 className="text-sm font-bold text-ink">
      <span className="text-primary-active">{numero}.</span> {children}
    </h3>
  );
}

/**
 * Agregar o cambiar una tarjeta: el dato, cómo se muestra, contra qué se
 * compara, su tamaño y su período, con la vista previa con los datos reales.
 */
export function EditorGrafico({
  inicial,
  contexto,
  alcance,
  onGuardar,
  onCerrar,
}: Readonly<{ inicial: Tarjeta | null; alcance: Alcance; contexto: ContextoPanel; onGuardar: (tarjeta: Tarjeta) => void; onCerrar: () => void }>) {
  const disponibles = datosDisponibles(alcance);
  const porDefecto = inicial?.dato ?? disponibles[0];
  const [dato, setDato] = useState<DatoId>(porDefecto);
  const [grafico, setGrafico] = useState<Grafico>(inicial?.grafico ?? DATOS[porDefecto].sugerido);
  const [periodo, setPeriodo] = useState<PeriodoTarjeta>(inicial?.periodo ?? "panel");
  const [comparar, setComparar] = useState<Comparar>(inicial?.comparar ?? "panel");
  const hoy = claveDia(new Date());
  const [fechas, setFechas] = useState(inicial?.fechas ?? { desde: sumarDias(hoy, -59), hasta: sumarDias(hoy, -30) });
  const [tamano, setTamano] = useState<Tamano>(inicial?.tamano ?? "mediano");
  const [busqueda, setBusqueda] = useState("");
  const dialogo = useRef<HTMLDivElement>(null);
  const idTitulo = useId();

  useEffect(() => {
    dialogo.current?.querySelector<HTMLElement>("input, button")?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  const teclado = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onCerrar();
      return;
    }
    if (e.key !== "Tab" || !dialogo.current) return;
    const focos = [...dialogo.current.querySelectorAll<HTMLElement>(FOCUSABLES)];
    if (e.shiftKey && document.activeElement === focos[0]) {
      e.preventDefault();
      focos.at(-1)?.focus();
    } else if (!e.shiftKey && document.activeElement === focos.at(-1)) {
      e.preventDefault();
      focos[0]?.focus();
    }
  };

  const elegirDato = (id: DatoId) => {
    setDato(id);
    setGrafico(DATOS[id].sugerido);
  };

  const fechasMal = comparar === "fechas" && (!fechas.desde || !fechas.hasta || fechas.desde > fechas.hasta);
  const tarjeta: Tarjeta = {
    id: inicial?.id ?? "vista-previa",
    dato,
    grafico,
    periodo,
    comparar,
    tamano,
    ...(comparar === "fechas" && !fechasMal ? { fechas } : {}),
  };
  const permitidos = graficosDe(dato);
  const sinComparacion = DATOS[dato].forma === "calor";
  const filtro = busqueda.trim().toLowerCase();
  const visibles = disponibles.filter((id) => !filtro || DATOS[id].nombre.toLowerCase().includes(filtro) || DATOS[id].grupo.toLowerCase().includes(filtro));

  // Cómo se llama cada comparación con el período elegido: con un día, "ayer a esta hora".
  const unDia = (() => {
    const r = resolverTarjeta({ periodo, comparar: "nada" }, contexto);
    return r.rango.desde === r.rango.hasta;
  })();
  const nombreComparar: Record<Comparar, [string, string]> = {
    panel: ["Como el panel", contexto.comparar === "nada" ? "Ahora el panel no compara" : "Sigue lo que elijas arriba del panel"],
    nada: ["Sin comparar", "Sólo el período elegido"],
    anterior: unDia ? ["Ayer a esta hora", "El día anterior, hasta la misma hora"] : ["Período anterior", "El mismo largo, justo antes"],
    anio: unDia ? ["Mismo día de la semana pasada", "Hasta la misma hora"] : ["Mismo período del año pasado", "Las mismas fechas, un año antes"],
    fechas: ["Otras fechas", "Elegí cualquier rango"],
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-[rgba(26,25,23,0.45)] sm:items-center sm:p-4">
      <div
        ref={dialogo}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitulo}
        onKeyDown={teclado}
        className="flex max-h-[94dvh] w-full max-w-[1140px] flex-col overflow-hidden rounded-t-lg bg-page shadow-lg sm:rounded-lg"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line bg-card px-5 py-4">
          <div>
            <h2 id={idTitulo} className="font-display text-[20px] font-bold tracking-[-0.02em] text-ink">
              {inicial ? "Cambiar gráfico" : "Agregar gráfico"}
            </h2>
            <p className="text-[13.5px] text-ink-secondary">Elegí un dato, cómo verlo y contra qué compararlo.</p>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="grid size-11 flex-none cursor-pointer place-items-center rounded-sm text-ink-secondary hover:bg-sunken"
          >
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="grid min-h-0 flex-1 auto-rows-max overflow-y-auto lg:auto-rows-auto lg:grid-cols-[270px_320px_minmax(0,1fr)] lg:overflow-hidden">
          <fieldset className="flex min-w-0 flex-col border-b lg:min-h-0 border-line bg-card lg:border-r lg:border-b-0">
            <legend className="sr-only">Qué querés ver</legend>
            <div className="flex flex-col gap-2.5 px-4 pt-4 pb-2">
              <Paso numero={1}>¿Qué querés ver?</Paso>
              <input
                type="search"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar un dato"
                aria-label="Buscar un dato"
                className="rounded-md border border-line-strong bg-card px-3 py-2 text-[13.5px] text-ink outline-none focus:border-[var(--color-semantic-border-focus)]"
              />
            </div>
            <div className="max-h-64 overflow-y-auto px-2.5 pb-3 lg:max-h-none lg:flex-1">
              {GRUPOS_DATOS.map((grupo) => {
                const deGrupo = visibles.filter((id) => DATOS[id].grupo === grupo);
                if (deGrupo.length === 0) return null;
                return (
                  <div key={grupo} role="group" aria-label={grupo}>
                    <p className="px-2 pt-2.5 pb-1 text-[11.5px] font-bold tracking-[0.04em] text-muted uppercase">{grupo}</p>
                    {deGrupo.map((id) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={dato === id}
                        onClick={() => elegirDato(id)}
                        className={cn(
                          "flex min-h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-sm px-2.5 text-left text-[13.5px]",
                          dato === id ? "bg-primary-subtle font-bold text-primary-active" : "text-ink hover:bg-sunken",
                        )}
                      >
                        {DATOS[id].nombre}
                        {dato === id && (
                          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M20 6 9 17l-5-5" />
                          </svg>
                        )}
                      </button>
                    ))}
                  </div>
                );
              })}
              {visibles.length === 0 && <p className="px-2 py-4 text-[13px] text-muted">Ningún dato se llama así.</p>}
            </div>
          </fieldset>

          <div className="flex flex-col gap-5 border-b border-line px-4 py-4 lg:overflow-y-auto lg:border-r lg:border-b-0">
            <div className="flex flex-col gap-2.5">
              <Paso numero={2}>¿Cómo lo mostramos?</Paso>
              <div role="group" aria-label="Tipo de gráfico" className="grid grid-cols-3 gap-2">
                {permitidos.map((g) => (
                  <button
                    key={g}
                    type="button"
                    aria-pressed={grafico === g}
                    onClick={() => setGrafico(g)}
                    className={cn(
                      "relative flex cursor-pointer flex-col items-center gap-1.5 rounded-md px-1.5 pt-3 pb-2.5 text-[12.5px] font-semibold",
                      grafico === g ? "border-2 border-primary bg-primary-subtle text-primary-active" : "border border-line bg-card text-ink-secondary hover:bg-sunken",
                    )}
                  >
                    <svg aria-hidden="true" width="28" height="22" viewBox="0 0 28 22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d={ICONO[g]} />
                    </svg>
                    {NOMBRE_GRAFICO[g]}
                    {DATOS[dato].sugerido === g && (
                      <span className="absolute -top-2 -right-1 rounded-full bg-success-text px-1.5 py-px text-[10px] font-bold text-white">Sugerido</span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <Paso numero={3}>¿Contra qué lo comparás?</Paso>
              {sinComparacion ? (
                <p className="text-[13px] text-ink-secondary">Este gráfico muestra un solo período.</p>
              ) : (
                <div role="radiogroup" aria-label="Comparar con" className="flex flex-col gap-1.5">
                  {COMPARACIONES.map((c) => (
                    <label
                      key={c}
                      className={cn(
                        "flex cursor-pointer items-center gap-2.5 rounded-md bg-card px-3 py-2 text-[13.5px] text-ink",
                        comparar === c ? "border-2 border-primary" : "border border-line hover:bg-sunken",
                      )}
                    >
                      <input type="radio" name="comparar-tarjeta" value={c} checked={comparar === c} onChange={() => setComparar(c)} className="size-4 accent-[var(--color-semantic-primary-default)]" />
                      <span className="flex flex-col">
                        <span className="font-semibold">{nombreComparar[c][0]}</span>
                        <span className="text-xs text-ink-secondary">{nombreComparar[c][1]}</span>
                      </span>
                    </label>
                  ))}
                  {comparar === "fechas" && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-ink-secondary">
                      <input
                        type="date"
                        aria-label="Comparar desde"
                        value={fechas.desde}
                        max={fechas.hasta || hoy}
                        onChange={(e) => setFechas((f) => ({ ...f, desde: e.target.value }))}
                        className="rounded-md border border-line-strong bg-card px-2 py-1.5 text-[13px] text-ink"
                      />
                      <span aria-hidden="true">a</span>
                      <input
                        type="date"
                        aria-label="Comparar hasta"
                        value={fechas.hasta}
                        min={fechas.desde || undefined}
                        max={hoy}
                        onChange={(e) => setFechas((f) => ({ ...f, hasta: e.target.value }))}
                        className="rounded-md border border-line-strong bg-card px-2 py-1.5 text-[13px] text-ink"
                      />
                      {fechasMal && <p className="w-full text-xs text-danger-text">Elegí dos fechas, la primera antes que la segunda.</p>}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <Paso numero={4}>Tamaño en el panel</Paso>
              <div role="radiogroup" aria-label="Tamaño" className="flex gap-0.5 rounded-md bg-sunken p-[3px]">
                {TAMANOS.map((t) => (
                  <label key={t} className={cn(SEGMENTO, tamano === t ? SEGMENTO_ACTIVO : SEGMENTO_INACTIVO)}>
                    <input type="radio" name="tamano-tarjeta" value={t} checked={tamano === t} onChange={() => setTamano(t)} className="sr-only" />
                    {NOMBRE_TAMANO[t]}
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-3 px-4 py-4 lg:overflow-y-auto">
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-bold text-ink">Período de esta tarjeta</h3>
              <div role="radiogroup" aria-label="Período de esta tarjeta" className="flex flex-wrap gap-0.5 rounded-md bg-sunken p-[3px]">
                {PERIODOS_TARJETA.map((p) => (
                  <label key={p} className={cn(SEGMENTO, periodo === p ? SEGMENTO_ACTIVO : SEGMENTO_INACTIVO)}>
                    <input type="radio" name="periodo-tarjeta" value={p} checked={periodo === p} onChange={() => setPeriodo(p)} className="sr-only" />
                    {p === "vivo" && <span aria-hidden="true" className="size-[7px] rounded-full bg-success" />}
                    {NOMBRE_PERIODO[p]}
                  </label>
                ))}
              </div>
            </div>
            <h3 className="text-sm font-bold text-ink-secondary">Vista previa</h3>
            <div aria-live="polite" className="flex min-h-[300px] flex-1 flex-col gap-3 rounded-lg border border-line bg-card p-5 shadow-sm">
              <ContenidoTarjeta tarjeta={tarjeta} contexto={contexto} />
            </div>
            <div className="flex flex-wrap justify-end gap-2.5">
              <Button variant="secondary" onClick={onCerrar}>
                Cancelar
              </Button>
              <Button disabled={fechasMal} onClick={() => onGuardar({ ...tarjeta, id: inicial?.id ?? nuevoId("t") })}>
                {inicial ? "Guardar cambios" : "Agregar al panel"}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
