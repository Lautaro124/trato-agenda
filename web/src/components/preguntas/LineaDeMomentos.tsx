"use client";

import { INPUT, LABEL } from "@/components/productos/EditorProducto";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { MOMENTOS, type MomentoPregunta, type PreguntaPedido } from "@/lib/preguntas";
import type { ProductoElegible } from "./EditorPregunta";

/** Cuántas se ven de cada momento antes de «Ver las N». */
const A_LA_VISTA = 4;
/** Desde cuántas preguntas aparece el buscador. */
const CON_BUSCADOR = 9;

const sinAcentos = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("es");

function nombresDeProductos(pregunta: PreguntaPedido, porId: Map<string, ProductoElegible>): string[] {
  return pregunta.alcance === "global" ? [] : pregunta.productos.map((id) => porId.get(id)?.nombre ?? "Producto que ya no está");
}

/** «Sillón Nube y 2 más · Lino, Pana · Según «¿Qué tela?»» */
function resumenDe(pregunta: PreguntaPedido, preguntas: PreguntaPedido[], porId: Map<string, ProductoElegible>): string {
  const nombres = nombresDeProductos(pregunta, porId);
  const padre = preguntas.find((otra) => otra.id === pregunta.dependeDe?.preguntaId);
  return [
    nombres.length > 1 ? `${nombres[0]} y ${nombres.length - 1} más` : nombres[0],
    pregunta.tipo === "texto" ? "Con sus palabras" : pregunta.opciones.map((opcion) => opcion.texto).join(", "),
    padre && `Según «${padre.texto}»`,
  ]
    .filter(Boolean)
    .join(" · ");
}

function Flecha({ d }: Readonly<{ d: string }>) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const FLECHA =
  "grid size-11 flex-none cursor-pointer place-items-center rounded-md text-ink-secondary @min-[1280px]:w-8 hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-30";

/** Cómo quedó la lista: vive en la página para que siga igual al volver del editor. */
export type VistaDeLista = { busqueda: string; expandidos: MomentoPregunta[] };

/**
 * Las preguntas en el orden de la charla, agrupadas por el momento en que se
 * hacen: de arriba hacia abajo y, si hay lugar, una columna por momento.
 */
export function LineaDeMomentos({
  preguntas,
  productos,
  vista,
  onVista,
  onAbrir,
  onAgregar,
  onMover,
}: Readonly<{
  preguntas: PreguntaPedido[];
  productos: ProductoElegible[];
  vista: VistaDeLista;
  onVista: (vista: VistaDeLista) => void;
  onAbrir: (id: string) => void;
  onAgregar: (momento: MomentoPregunta) => void;
  /** Cambia de lugar dos vecinas del mismo momento. */
  onMover: (id: string, delta: -1 | 1) => void;
}>) {
  const { busqueda, expandidos } = vista;
  const porId = new Map(productos.map((producto) => [producto.id, producto]));
  const conBuscador = preguntas.length >= CON_BUSCADOR;
  const termino = conBuscador ? sinAcentos(busqueda.trim()) : "";
  const coincide = (pregunta: PreguntaPedido) =>
    sinAcentos([pregunta.texto, ...pregunta.opciones.map((opcion) => opcion.texto), ...nombresDeProductos(pregunta, porId)].join(" ")).includes(
      termino,
    );

  const alternar = (momento: MomentoPregunta, abierto: boolean) =>
    onVista({ ...vista, expandidos: [...expandidos.filter((otro) => otro !== momento), ...(abierto ? [momento] : [])] });

  const grupos = MOMENTOS.map((momento, indice) => ({
    ...momento,
    numero: indice + 1,
    lista: preguntas.filter((pregunta) => pregunta.momento === momento.id && (!termino || coincide(pregunta))),
  })).filter((grupo) => !termino || grupo.lista.length > 0);

  return (
    <div className="@container flex flex-col gap-6">
      {conBuscador && (
        <div className="w-full max-w-[420px]">
          <label htmlFor="buscar-preguntas" className={LABEL}>
            Buscar entre {preguntas.length} preguntas
          </label>
          <input
            id="buscar-preguntas"
            type="search"
            value={busqueda}
            placeholder="Pregunta, opción o producto"
            onChange={(e) => onVista({ ...vista, busqueda: e.target.value })}
            className={INPUT}
          />
        </div>
      )}
      {grupos.length === 0 && (
        <p role="status" className="text-ink-secondary">
          No hay preguntas que coincidan.
        </p>
      )}
      <div className="flex flex-col @min-[1280px]:grid @min-[1280px]:grid-cols-4 @min-[1280px]:gap-6">
        {grupos.map((grupo, indice) => {
          const recortable = !termino && grupo.lista.length > A_LA_VISTA;
          const expandido = expandidos.includes(grupo.id);
          const visibles = recortable && !expandido ? grupo.lista.slice(0, A_LA_VISTA) : grupo.lista;
          return (
            <section key={grupo.id} aria-labelledby={`momento-${grupo.id}`} className="flex min-w-0 gap-3 md:gap-4 @min-[1280px]:flex-col @min-[1280px]:gap-3">
              <div aria-hidden="true" className="flex w-8 flex-none flex-col items-center @min-[1280px]:w-auto @min-[1280px]:flex-row">
                <span className="grid size-8 flex-none place-items-center rounded-full bg-primary-subtle text-[14px] font-bold text-primary-active">
                  {grupo.numero}
                </span>
                <span className={cn("w-0.5 flex-1 @min-[1280px]:-mr-6 @min-[1280px]:h-0.5 @min-[1280px]:w-auto", indice < grupos.length - 1 && "bg-line")} />
              </div>
              <div className="flex min-w-0 flex-1 flex-wrap gap-x-6 gap-y-3 pb-7 @min-[1280px]:flex-none @min-[1280px]:flex-col @min-[1280px]:flex-nowrap @min-[1280px]:pb-0">
                <div className="flex-[1_1_200px] pt-[3px] @min-[1280px]:flex-none @min-[1280px]:pt-0">
                  <h2 id={`momento-${grupo.id}`} className="font-display text-[17px] leading-[1.4] font-bold text-ink">
                    {grupo.titulo}
                    {grupo.lista.length > 0 && (
                      <span className="ml-2 font-body text-[13.5px] font-semibold text-ink-secondary">{grupo.lista.length}</span>
                    )}
                  </h2>
                  <p className="mt-0.5 text-[13.5px] text-ink-secondary">{grupo.ayuda}</p>
                </div>
                <div className="flex min-w-0 flex-[3_1_440px] flex-col items-start gap-2 max-md:basis-full @min-[1280px]:w-full @min-[1280px]:flex-none">
                  {visibles.length > 0 && (
                    <ol className="w-full rounded-md border border-line bg-card shadow-sm">
                      {visibles.map((pregunta, lugar) => (
                        <li key={pregunta.id} className={cn("flex items-center", lugar > 0 && "border-t border-line")}>
                          <button
                            type="button"
                            onClick={() => onAbrir(pregunta.id)}
                            className="flex min-h-14 min-w-0 flex-1 cursor-pointer flex-col justify-center gap-0.5 rounded-md px-4 py-2.5 text-left hover:bg-sunken"
                          >
                            <span className="font-semibold break-words text-ink">{pregunta.texto}</span>
                            <span className="w-full truncate text-[13px] text-ink-secondary @min-[1280px]:line-clamp-2 @min-[1280px]:whitespace-normal">{resumenDe(pregunta, preguntas, porId)}</span>
                          </button>
                          {!termino && grupo.lista.length > 1 && (
                            <span className="flex pr-1.5">
                              <button
                                type="button"
                                aria-label={`Subir «${pregunta.texto}»`}
                                disabled={lugar === 0}
                                onClick={() => onMover(pregunta.id, -1)}
                                className={FLECHA}
                              >
                                <Flecha d="m18 15-6-6-6 6" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Bajar «${pregunta.texto}»`}
                                disabled={lugar === grupo.lista.length - 1}
                                onClick={() => {
                                  // Si pasa a las que no se ven, se muestran todas.
                                  if (lugar + 1 >= visibles.length) alternar(grupo.id, true);
                                  onMover(pregunta.id, 1);
                                }}
                                className={FLECHA}
                              >
                                <Flecha d="m6 9 6 6 6-6" />
                              </button>
                            </span>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}
                  <div className="flex flex-wrap gap-1 @min-[1280px]:w-full @min-[1280px]:flex-col">
                    {recortable && (
                      <Button
                        variant="ghost"
                        aria-expanded={expandido}
                        aria-label={expandido ? `Ver menos: ${grupo.titulo}` : `Ver las ${grupo.lista.length}: ${grupo.titulo}`}
                        onClick={() => alternar(grupo.id, !expandido)}
                        className="min-h-11"
                      >
                        {expandido ? "Ver menos" : `Ver las ${grupo.lista.length}`}
                      </Button>
                    )}
                    {!termino && (
                      <Button
                        variant="ghost"
                        aria-label={`Agregar acá: ${grupo.titulo}`}
                        onClick={() => {
                          alternar(grupo.id, true);
                          onAgregar(grupo.id);
                        }}
                        className="min-h-11 @min-[1280px]:min-h-14 @min-[1280px]:border-dashed @min-[1280px]:border-line-strong"
                      >
                        + Agregar acá
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
