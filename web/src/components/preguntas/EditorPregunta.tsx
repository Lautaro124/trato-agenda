"use client";

import { useId, useState, type ReactNode } from "react";
import { INPUT, LABEL } from "@/components/productos/EditorProducto";
import { Button } from "@/components/ui/Button";
import { chip } from "@/components/ui/chip";
import { FilaInterruptor } from "@/components/ui/FilaInterruptor";
import { BotonVerMas, usePlegado } from "@/components/ui/VerMas";
import { cn } from "@/lib/cn";
import {
  ETIQUETA_OTRA_POR_DEFECTO,
  LARGOS,
  MAX_OPCIONES_POR_RAMA,
  MOMENTOS,
  opcionesDeRama,
  opcionNueva,
  posiblesAnteriores,
  posiblesSiguientes,
  type OpcionPregunta,
  type PreguntaPedido,
} from "@/lib/preguntas";
import { QuePasa, resumenDeReaccion, type OpcionesDeAccion } from "./QuePasa";
import { SEGMENTO } from "./segmento";
import { SlotImagen } from "./SlotImagen";
import { useFocoAlAbrir } from "./useFocoAlAbrir";

export type ProductoElegible = { id: string; nombre: string };

const ICONO = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

const PRODUCTOS_A_LA_VISTA = 6;

/** Elige productos del catálogo por nombre. El último que se agrega se ve primero. */
export function ElegirProductos({
  elegidos,
  productos,
  onCambio,
}: Readonly<{ elegidos: string[]; productos: ProductoElegible[]; onCambio: (ids: string[]) => void }>) {
  const id = useId();
  const [busqueda, setBusqueda] = useState("");
  const plegado = usePlegado([...elegidos].reverse(), PRODUCTOS_A_LA_VISTA);
  const porId = new Map(productos.map((producto) => [producto.id, producto]));
  const termino = busqueda.trim().toLocaleLowerCase("es");
  const sugeridos = termino
    ? productos.filter((producto) => !elegidos.includes(producto.id) && producto.nombre.toLocaleLowerCase("es").includes(termino)).slice(0, 8)
    : [];

  return (
    <div className="flex flex-col gap-2.5">
      {elegidos.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Productos elegidos">
          {plegado.visibles.map((productoId) => {
            const nombre = porId.get(productoId)?.nombre ?? "Producto que ya no está";
            return (
              <li
                key={productoId}
                className="flex min-h-9 items-center gap-0.5 rounded-full border border-line bg-card pr-1 pl-3 text-[13.5px] font-semibold text-ink"
              >
                {nombre}
                <button
                  type="button"
                  aria-label={`Quitar ${nombre}`}
                  onClick={() => onCambio(elegidos.filter((otro) => otro !== productoId))}
                  className="grid size-8 place-items-center rounded-full text-ink-secondary hover:bg-sunken"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" {...ICONO} strokeWidth={2.4}>
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </li>
            );
          })}
          {plegado.ocultos > 0 && (
            <li>
              <BotonVerMas plegado={plegado} que="productos" />
            </li>
          )}
        </ul>
      )}
      <div>
        <label htmlFor={`${id}-buscar`} className={LABEL}>
          Agregar producto
        </label>
        <input
          id={`${id}-buscar`}
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Buscá por nombre"
          className={INPUT}
          autoComplete="off"
        />
      </div>
      {termino && (
        <ul className="flex flex-col gap-1" aria-label="Productos que coinciden">
          {sugeridos.length === 0 ? (
            <li className="text-[13px] text-ink-secondary">No hay productos con ese nombre.</li>
          ) : (
            sugeridos.map((producto) => (
              <li key={producto.id}>
                <button
                  type="button"
                  onClick={() => {
                    onCambio([...elegidos, producto.id]);
                    setBusqueda("");
                  }}
                  className="min-h-10 w-full rounded-sm px-3 text-left text-[14px] text-ink hover:bg-sunken"
                >
                  + {producto.nombre}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

const PANEL = "flex min-w-0 flex-col gap-6 rounded-lg border border-line bg-card p-4 shadow-md md:p-6";

/** Una opción: plegada dice qué pasa; abierta se edita. */
function FilaOpcion({
  opcion,
  abierta,
  enfocar,
  enTodas,
  siguientes,
  opcionesDeAccion,
  onAlternar,
  onCambio,
  onQuitar,
  onOtra,
}: Readonly<{
  opcion: OpcionPregunta;
  abierta: boolean;
  /** Recién agregada: el cursor va directo al nombre. */
  enfocar: boolean;
  enTodas: boolean;
  siguientes: PreguntaPedido[];
  opcionesDeAccion: OpcionesDeAccion;
  onAlternar: () => void;
  onCambio: (opcion: OpcionPregunta) => void;
  onQuitar: () => void;
  onOtra: () => void;
}>) {
  const id = useId();
  const campoNombre = useFocoAlAbrir(abierta && enfocar);
  const nombre = opcion.texto.trim() || "Opción sin nombre";
  return (
    <li className={cn("rounded-md border", abierta ? "border-line-strong" : "border-line")}>
      <div className="flex items-center gap-1 pr-3">
        <button
          type="button"
          aria-expanded={abierta}
          aria-controls={`${id}-panel`}
          onClick={onAlternar}
          className="flex min-h-[74px] min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md px-4 py-2.5 text-left hover:bg-sunken"
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-semibold break-words text-ink">{nombre}</span>
            <span className="text-[13px] text-ink-secondary">{resumenDeReaccion(opcion.reaccion, opcionesDeAccion.etiquetas)}</span>
          </span>
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" {...ICONO} strokeWidth={2.4} className="flex-none">
            <path d={abierta ? "m18 15-6-6-6 6" : "m6 9 6 6 6-6"} />
          </svg>
        </button>
        <SlotImagen imagenId={opcion.imagenId} descripcion={nombre} onCambio={(imagenId) => onCambio({ ...opcion, imagenId })} />
      </div>
      {abierta && (
        <div id={`${id}-panel`} className="flex flex-col gap-[18px] px-4 pt-2 pb-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-[1_1_200px]">
              <label htmlFor={`${id}-nombre`} className={LABEL}>
                Opción
              </label>
              <input
                ref={campoNombre}
                id={`${id}-nombre`}
                value={opcion.texto}
                maxLength={LARGOS.opcion}
                onChange={(e) => onCambio({ ...opcion, texto: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || !opcion.texto.trim()) return;
                  e.preventDefault();
                  onOtra();
                }}
                className={INPUT}
              />
            </div>
            <button
              type="button"
              aria-label={`Quitar ${nombre}`}
              onClick={onQuitar}
              className="grid size-11 flex-none cursor-pointer place-items-center rounded-md text-ink-secondary hover:bg-sunken"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" {...ICONO}>
                <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
              </svg>
            </button>
          </div>
          {enTodas && <p className="text-[13px] text-ink-secondary">Se ofrece en todas las respuestas anteriores.</p>}
          <QuePasa
            reaccion={opcion.reaccion}
            siguientes={siguientes}
            opciones={opcionesDeAccion}
            onCambio={(reaccion) => onCambio({ ...opcion, reaccion })}
          />
        </div>
      )}
    </li>
  );
}

function resumenDeAjustes(pregunta: PreguntaPedido): string {
  const cuantos = pregunta.productos.length;
  const productos = pregunta.alcance === "global" ? "Todos los productos" : cuantos === 1 ? "1 producto" : `${cuantos} productos`;
  return [productos, pregunta.dependeDe && "Depende de otra", pregunta.obligatoria ? "Obligatoria" : "Opcional", pregunta.otra && "Acepta otra respuesta"]
    .filter(Boolean)
    .join(" · ");
}

/** El editor de una pregunta. `todas` incluye la que se edita, con los cambios sin guardar. */
export function EditorPregunta({
  pregunta,
  todas,
  productos,
  opcionesDeAccion,
  onCambio,
  pie,
}: Readonly<{
  pregunta: PreguntaPedido;
  todas: PreguntaPedido[];
  productos: ProductoElegible[];
  opcionesDeAccion: OpcionesDeAccion;
  onCambio: (pregunta: PreguntaPedido) => void;
  /** Lo que va al final, debajo de los ajustes. */
  pie?: ReactNode;
}>) {
  const id = useId();
  const [rama, setRama] = useState<string | null>(null);
  // Una pregunta nueva arranca con su primera opción abierta.
  const [abierta, setAbierta] = useState<string | null>(() => pregunta.opciones.find((opcion) => !opcion.texto)?.id ?? null);
  const [agregada, setAgregada] = useState<string | null>(null);
  const [nacioVacia] = useState(!pregunta.texto);
  const campoTexto = useFocoAlAbrir(nacioVacia);
  const cambiar = (cambios: Partial<PreguntaPedido>) => onCambio({ ...pregunta, ...cambios });

  const posibles = posiblesAnteriores(pregunta, todas);
  const padre = pregunta.dependeDe ? posibles.find((anterior) => anterior.id === pregunta.dependeDe?.preguntaId) : undefined;
  const ramas = padre
    ? padre.opciones.filter(
        (opcion) => pregunta.dependeDe?.siRespuestas.length === 0 || pregunta.dependeDe?.siRespuestas.includes(opcion.id),
      )
    : [];
  const ramaActiva = padre ? (ramas.find((opcion) => opcion.id === rama) ?? ramas[0] ?? null) : null;
  const visibles = padre ? (ramaActiva ? opcionesDeRama(pregunta.opciones, ramaActiva.id) : []) : pregunta.opciones;
  const alInicio = pregunta.momento === "inicio";

  const agregarOpcion = () => {
    // Si quedó una sin nombre, se completa esa.
    const vacia = visibles.find((opcion) => !opcion.texto.trim());
    if (vacia) {
      setAbierta(vacia.id);
      return;
    }
    if (visibles.length >= MAX_OPCIONES_POR_RAMA) return;
    const nueva = opcionNueva(ramaActiva ? [ramaActiva.id] : []);
    cambiar({ opciones: [...pregunta.opciones, nueva] });
    setAbierta(nueva.id);
    setAgregada(nueva.id);
  };

  const cambiarOpcion = (opcion: OpcionPregunta) =>
    cambiar({ opciones: pregunta.opciones.map((otra) => (otra.id === opcion.id ? opcion : otra)) });

  // Quitar en una rama: si la opción vale en varias, sólo se saca de ésta.
  const quitarOpcion = (opcion: OpcionPregunta) => {
    if (ramaActiva && opcion.soloSi.length > 1) {
      cambiarOpcion({ ...opcion, soloSi: opcion.soloSi.filter((idRama) => idRama !== ramaActiva.id) });
      return;
    }
    cambiar({ opciones: pregunta.opciones.filter((otra) => otra.id !== opcion.id) });
  };

  // Con lugar (el contenedor lo pone la página), la pregunta y sus ajustes van a
  // la izquierda y las respuestas a la derecha. La última fila se lleva lo que sobra.
  return (
    <div className="flex min-w-0 flex-col gap-4 @min-[1040px]:grid @min-[1040px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] @min-[1040px]:grid-rows-[auto_auto_1fr] @min-[1040px]:items-start @min-[1040px]:gap-x-6">
      <section aria-label="La pregunta" className={PANEL}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-[1_1_240px]">
            <label htmlFor={`${id}-texto`} className={LABEL}>
              Qué pregunta
            </label>
            <input
              ref={campoTexto}
              id={`${id}-texto`}
              value={pregunta.texto}
              maxLength={LARGOS.texto}
              placeholder="¿Qué color querés?"
              onChange={(e) => cambiar({ texto: e.target.value })}
              className={cn(INPUT, "font-semibold")}
            />
          </div>
          <SlotImagen
            imagenId={pregunta.imagenId}
            descripcion="la pregunta"
            onCambio={(imagenId) => cambiar({ imagenId })}
          />
        </div>
        <fieldset className="min-w-0">
          <legend className={LABEL}>En qué momento</legend>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2 @min-[1040px]:grid-cols-2">
            {MOMENTOS.map((momento) => {
              const antes = padre !== undefined && MOMENTOS.findIndex((m) => m.id === padre.momento) > MOMENTOS.findIndex((m) => m.id === momento.id);
              return (
                <label key={momento.id} className={cn(SEGMENTO, "flex-col items-start! gap-0.5! py-3 has-disabled:cursor-not-allowed has-disabled:opacity-50")}>
                  <input
                    type="radio"
                    name={`${id}-momento`}
                    checked={pregunta.momento === momento.id}
                    disabled={antes}
                    onChange={() => cambiar({ momento: momento.id })}
                    className="sr-only"
                  />
                  {momento.titulo}
                  <span className="text-[13px] leading-[1.4] font-normal text-ink-secondary">{momento.ayuda}</span>
                </label>
              );
            })}
          </div>
          {padre && (
            <p className="mt-2 text-[13px] text-ink-secondary">
              Va después de «{padre.texto.trim() || "pregunta sin texto"}», así que no puede ser de un momento anterior.
            </p>
          )}
        </fieldset>
      </section>

      <section aria-label="Las respuestas" className={cn(PANEL, "@min-[1040px]:col-start-2 @min-[1040px]:row-span-3 @min-[1040px]:row-start-1")}>
        <fieldset className="min-w-0">
          <legend className={LABEL}>Cómo contesta el cliente</legend>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["opciones", "Elige una opción"],
                ["texto", "Con sus palabras"],
              ] as const
            ).map(([tipo, titulo]) => (
              <label key={tipo} className={SEGMENTO}>
                <input
                  type="radio"
                  name={`${id}-tipo`}
                  checked={pregunta.tipo === tipo}
                  onChange={() => cambiar({ tipo, ...(tipo === "texto" ? { otra: null } : { ayuda: null }) })}
                  className="sr-only"
                />
                {titulo}
              </label>
            ))}
          </div>
        </fieldset>

        {pregunta.tipo === "opciones" ? (
          <div className="flex flex-col gap-2">
            <h2 className="text-[13px] font-semibold text-ink-secondary">Opciones y qué pasa con cada una</h2>
            <p className="text-[13px] text-ink-secondary">La imagen de cada opción sale cuando el asistente hace la pregunta.</p>
            {padre && (
              <div role="group" aria-label="Respuesta anterior" className="flex flex-wrap items-center gap-1.5 pb-1">
                <span className="mr-1 text-[13px] text-ink-secondary">Si eligió</span>
                {ramas.map((opcion) => (
                  <button
                    key={opcion.id}
                    type="button"
                    aria-pressed={ramaActiva?.id === opcion.id}
                    onClick={() => setRama(opcion.id)}
                    className={chip(ramaActiva?.id === opcion.id)}
                  >
                    {opcion.texto || "Opción sin nombre"}
                  </button>
                ))}
              </div>
            )}
            <ul className="flex flex-col gap-2">
              {visibles.map((opcion) => (
                <FilaOpcion
                  key={opcion.id}
                  opcion={opcion}
                  abierta={abierta === opcion.id}
                  enfocar={agregada === opcion.id}
                  enTodas={padre !== undefined && opcion.soloSi.length === 0}
                  siguientes={posiblesSiguientes(pregunta, opcion.id, todas)}
                  opcionesDeAccion={opcionesDeAccion}
                  onAlternar={() => setAbierta(abierta === opcion.id ? null : opcion.id)}
                  onCambio={cambiarOpcion}
                  onQuitar={() => quitarOpcion(opcion)}
                  onOtra={agregarOpcion}
                />
              ))}
            </ul>
            {visibles.length < MAX_OPCIONES_POR_RAMA && (
              <Button variant="ghost" onClick={agregarOpcion} className="min-h-11 self-start">
                + Agregar opción
              </Button>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-[18px]">
            <h2 className="-mb-2 text-[13px] font-semibold text-ink-secondary">Qué pasa cuando contesta</h2>
            <QuePasa
              reaccion={pregunta.reaccion}
              siguientes={posiblesSiguientes(pregunta, null, todas)}
              opciones={{ ...opcionesDeAccion, asistentes: [] }}
              onCambio={(reaccion) => cambiar({ reaccion })}
            />
          </div>
        )}
      </section>

      <details className="rounded-lg border border-line bg-card @min-[1040px]:col-start-1">
        <summary className="cursor-pointer rounded-lg px-4 py-4 font-semibold text-ink md:px-6">
          Más ajustes <span className="ml-1.5 text-[13px] font-normal text-ink-secondary">{resumenDeAjustes(pregunta)}</span>
        </summary>
        <div className="flex flex-col gap-5 px-4 pt-1 pb-5 md:px-6">
          <fieldset className="flex min-w-0 flex-col gap-2.5">
            <legend className={LABEL}>Con qué productos</legend>
            {padre && (
              <p className="text-[14px] text-ink">En los mismos que «{padre.texto.trim() || "la pregunta de la que depende"}».</p>
            )}
            {!padre && alInicio && (
              <p className="text-[14px] text-ink">Con todos: al empezar, el cliente todavía no eligió nada.</p>
            )}
            {!padre && !alInicio && (
              <>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ["global", "Todos, una sola vez"],
                      ["producto", "Sólo con algunos"],
                    ] as const
                  ).map(([alcance, titulo]) => (
                    <label key={alcance} className={SEGMENTO}>
                      <input
                        type="radio"
                        name={`${id}-alcance`}
                        checked={pregunta.alcance === alcance}
                        onChange={() => cambiar({ alcance })}
                        className="sr-only"
                      />
                      {titulo}
                    </label>
                  ))}
                </div>
                {pregunta.alcance === "producto" && (
                  <>
                    <p className="text-[13px] text-ink-secondary">
                      Se hace por cada uno de estos productos y la respuesta queda en ese producto del pedido.
                    </p>
                    <ElegirProductos elegidos={pregunta.productos} productos={productos} onCambio={(ids) => cambiar({ productos: ids })} />
                  </>
                )}
              </>
            )}
          </fieldset>

          {posibles.length > 0 && (
            <div className="flex flex-col gap-2.5">
              <div>
                <label htmlFor={`${id}-depende`} className={LABEL}>
                  Depende de otra pregunta
                </label>
                <select
                  id={`${id}-depende`}
                  value={padre?.id ?? ""}
                  onChange={(e) =>
                    cambiar({
                      dependeDe: e.target.value ? { preguntaId: e.target.value, siRespuestas: [] } : null,
                      // Las que quedaron sin nombre se van: con una pregunta anterior, se cargan para cada respuesta.
                      opciones: pregunta.opciones
                        .filter((opcion) => !e.target.value || opcion.texto.trim() || opcion.reaccion || opcion.imagenId)
                        .map((opcion) => ({ ...opcion, soloSi: [] })),
                    })
                  }
                  className={INPUT}
                >
                  <option value="">No, se hace siempre</option>
                  {posibles.map((anterior) => (
                    <option key={anterior.id} value={anterior.id}>
                      {anterior.texto.trim() || "Pregunta sin texto"}
                    </option>
                  ))}
                </select>
              </div>
              {padre && (
                <fieldset className="flex min-w-0 flex-col gap-2">
                  <legend className="mb-2 text-[13px] text-ink-secondary">
                    Se hace sólo si eligió (sin marcar ninguna, con cualquiera):
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {padre.opciones.map((opcion) => {
                      const elegidas = pregunta.dependeDe?.siRespuestas ?? [];
                      const marcada = elegidas.includes(opcion.id);
                      return (
                        <label key={opcion.id} className={SEGMENTO}>
                          <input
                            type="checkbox"
                            checked={marcada}
                            onChange={() =>
                              cambiar({
                                dependeDe: {
                                  preguntaId: padre.id,
                                  siRespuestas: marcada ? elegidas.filter((otra) => otra !== opcion.id) : [...elegidas, opcion.id],
                                },
                              })
                            }
                            className="size-4 accent-[var(--color-semantic-primary-default)]"
                          />
                          {opcion.texto || "Opción sin nombre"}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              )}
            </div>
          )}

          {pregunta.tipo === "texto" && (
            <div>
              <label htmlFor={`${id}-ayuda`} className={LABEL}>
                Ayuda para el cliente (opcional)
              </label>
              <input
                id={`${id}-ayuda`}
                value={pregunta.ayuda ?? ""}
                maxLength={LARGOS.ayuda}
                placeholder="Ej.: medidas, dedicatoria, horario para recibirlo"
                onChange={(e) => cambiar({ ayuda: e.target.value })}
                className={INPUT}
              />
            </div>
          )}
          <FilaInterruptor
            titulo="Obligatoria"
            ayuda="El pedido no se crea sin esta respuesta."
            checked={pregunta.obligatoria}
            onChange={(obligatoria) => cambiar({ obligatoria })}
          />
          {pregunta.tipo === "opciones" && (
            <FilaInterruptor
              titulo="Aceptar otra respuesta"
              ayuda="Si pide algo fuera de la lista, queda como nota en el pedido. No se le confirma."
              checked={pregunta.otra !== null}
              onChange={(activa) => cambiar({ otra: activa ? { etiqueta: "Personalizar" } : null })}
            />
          )}
          {pregunta.otra && (
            <div>
              <label htmlFor={`${id}-otra`} className={LABEL}>
                Cómo se llama esa opción
              </label>
              <input
                id={`${id}-otra`}
                value={pregunta.otra.etiqueta}
                maxLength={LARGOS.etiqueta}
                placeholder={ETIQUETA_OTRA_POR_DEFECTO}
                onChange={(e) => cambiar({ otra: { etiqueta: e.target.value } })}
                className={cn(INPUT, "max-w-72")}
              />
            </div>
          )}
        </div>
      </details>
      {pie && <div className="@min-[1040px]:col-start-1">{pie}</div>}
    </div>
  );
}
