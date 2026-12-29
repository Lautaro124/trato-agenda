"use client";

import { useEffect, useId, useRef, useState } from "react";
import { INPUT, LABEL } from "@/components/promociones/FormularioPromocion";
import { BotonVerMas, usePlegado } from "@/components/ui/VerMas";
import {
  formatearMonto,
  listarProductos,
  type Producto,
} from "@/lib/productos";
import { MAX_PRODUCTOS_A_LA_VEZ } from "@/lib/promociones";

/** Un producto elegido: lo justo para mostrarlo en las etiquetas de abajo. */
export type ProductoElegido = Pick<
  Producto,
  "id" | "nombre" | "moneda" | "categoria"
>;

const PRODUCTOS_A_LA_VISTA = 6;

/**
 * «Para», en dos selectores: Categoría (todo el catálogo o una) y Productos,
 * un desplegable con buscador y casillas (selección múltiple) que lista los de
 * la categoría elegida. Sin productos marcados vale para toda la categoría o
 * el catálogo; con alguno, sólo para esos. Lo elegido queda a la vista como
 * etiquetas que se sacan con la ×.
 */
export function SelectorAlcance({
  categoria,
  onCategoria,
  categorias,
  permitirElegir,
  elegidos,
  onElegidos,
  soloPesos = false,
}: Readonly<{
  /** "" = todo el catálogo. */
  categoria: string;
  onCategoria: (categoria: string) => void;
  categorias: string[];
  /** Si se pueden elegir productos (no al editar algo de catálogo o categoría). */
  permitirElegir: boolean;
  elegidos: ProductoElegido[];
  onElegidos: (elegidos: ProductoElegido[]) => void;
  /** Las cuotas no son para productos en dólares: esos no se pueden marcar. */
  soloPesos?: boolean;
}>) {
  const id = useId();
  // El último que se marca se ve primero.
  const plegado = usePlegado([...elegidos].reverse(), PRODUCTOS_A_LA_VISTA);
  // Una categoría que ya no tiene productos sigue apareciendo si se usa.
  const opciones =
    categoria && !categorias.includes(categoria)
      ? [...categorias, categoria]
      : categorias;

  const cambiarCategoria = (nueva: string) => {
    onCategoria(nueva);
    if (nueva) onElegidos(elegidos.filter((p) => p.categoria === nueva));
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-categoria`} className={LABEL}>
            Categoría
          </label>
          <select
            id={`${id}-categoria`}
            value={categoria}
            onChange={(e) => cambiarCategoria(e.target.value)}
            className={INPUT}
          >
            <option value="">Todo el catálogo</option>
            {opciones.map((nombre) => (
              <option key={nombre} value={nombre}>
                {nombre}
              </option>
            ))}
          </select>
        </div>
        {permitirElegir && (
          <DesplegableProductos
            categoria={categoria || null}
            elegidos={elegidos}
            onElegidos={onElegidos}
            soloPesos={soloPesos}
          />
        )}
      </div>
      {elegidos.length > 0 && (
        <fieldset
          aria-label="Productos elegidos"
          className="m-0 min-w-0 border-0 p-0 flex flex-wrap items-center gap-1.5"
        >
          <span className="text-[12.5px] text-ink-secondary">Sólo para:</span>
          {plegado.visibles.map((p) => (
            <span
              key={p.id}
              className="inline-flex items-center gap-1 rounded-full bg-primary-subtle py-0.5 pl-2.5 pr-1 text-[12.5px] text-ink"
            >
              {p.nombre}
              <button
                type="button"
                aria-label={`Sacar ${p.nombre}`}
                onClick={() =>
                  onElegidos(elegidos.filter((otro) => otro.id !== p.id))
                }
                className="grid size-5 place-items-center rounded-full text-ink-secondary hover:bg-card hover:text-ink"
              >
                ×
              </button>
            </span>
          ))}
          <BotonVerMas plegado={plegado} que="productos" />
          <button
            type="button"
            onClick={() => onElegidos([])}
            className="ml-1 text-[12.5px] text-link underline-offset-2 hover:underline"
          >
            Quitar todos
          </button>
        </fieldset>
      )}
    </div>
  );
}

/** El desplegable de productos: buscador arriba y casillas para marcar varios. */
function DesplegableProductos({
  categoria,
  elegidos,
  onElegidos,
  soloPesos,
}: Readonly<{
  categoria: string | null;
  elegidos: ProductoElegido[];
  onElegidos: (elegidos: ProductoElegido[]) => void;
  soloPesos: boolean;
}>) {
  const id = useId();
  const contenedor = useRef<HTMLDivElement>(null);
  const buscador = useRef<HTMLInputElement>(null);
  const [abierto, setAbierto] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [resultados, setResultados] = useState<Producto[] | null>(null);
  const [error, setError] = useState(false);

  // Busca sólo con el desplegable abierto, con una pausa mientras se tipea.
  useEffect(() => {
    if (!abierto) return;
    let vigente = true;
    const espera = setTimeout(() => {
      listarProductos({
        q: busqueda.trim() || undefined,
        categoria: categoria ?? undefined,
        // Una suscripción no lleva cuotas ni descuento.
        tipo: "unico",
      })
        .then((listado) => {
          if (!vigente) return;
          setResultados(listado.productos);
          setError(false);
        })
        .catch(() => vigente && setError(true));
    }, 200);
    return () => {
      vigente = false;
      clearTimeout(espera);
    };
  }, [abierto, busqueda, categoria]);

  // Se cierra al tocar afuera o con Escape.
  useEffect(() => {
    if (!abierto) return;
    const afuera = (e: PointerEvent) => {
      if (!contenedor.current?.contains(e.target as Node)) setAbierto(false);
    };
    const escape = (e: KeyboardEvent) =>
      e.key === "Escape" && setAbierto(false);
    document.addEventListener("pointerdown", afuera);
    document.addEventListener("keydown", escape);
    buscador.current?.focus();
    return () => {
      document.removeEventListener("pointerdown", afuera);
      document.removeEventListener("keydown", escape);
    };
  }, [abierto]);

  const idsElegidos = new Set(elegidos.map((p) => p.id));
  const lleno = elegidos.length >= MAX_PRODUCTOS_A_LA_VEZ;
  const alternar = (producto: Producto) =>
    onElegidos(
      idsElegidos.has(producto.id)
        ? elegidos.filter((p) => p.id !== producto.id)
        : [
            ...elegidos,
            {
              id: producto.id,
              nombre: producto.nombre,
              moneda: producto.moneda,
              categoria: producto.categoria,
            },
          ],
    );

  const resumen = resumenDeElegidos(elegidos, categoria);

  return (
    <div ref={contenedor} className="relative">
      <span id={`${id}-etiqueta`} className={LABEL}>
        Productos
      </span>
      <button
        type="button"
        aria-labelledby={`${id}-etiqueta ${id}-valor`}
        aria-haspopup="dialog"
        aria-expanded={abierto}
        onClick={() => setAbierto((actual) => !actual)}
        className={`${INPUT} flex items-center justify-between gap-2 text-left`}
      >
        <span id={`${id}-valor`} className="truncate">
          {resumen}
        </span>
        <span aria-hidden className="text-ink-secondary">
          ▾
        </span>
      </button>
      {abierto && (
        <dialog
          open
          aria-label="Elegir productos"
          className="m-0 mt-1 w-auto p-0 text-ink absolute left-0 right-0 z-20 flex flex-col rounded-md border border-line bg-card shadow-md"
        >
          <div className="border-b border-line p-2">
            <input
              ref={buscador}
              type="search"
              aria-label="Buscar productos"
              placeholder="Buscar por nombre o código"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className={INPUT}
            />
          </div>
          <ul
            className="max-h-[260px] overflow-y-auto py-1"
            aria-label="Productos para elegir"
          >
            {(resultados ?? []).map((producto) => {
              const marcado = idsElegidos.has(producto.id);
              const enDolares = soloPesos && producto.moneda !== "ARS";
              const bloqueado = !marcado && (lleno || enDolares);
              return (
                <li key={producto.id}>
                  <label
                    className={`flex cursor-pointer items-center gap-3 px-3 py-1.5 text-[14px] hover:bg-sunken ${
                      bloqueado ? "cursor-not-allowed opacity-60" : ""
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={marcado}
                      disabled={bloqueado}
                      onChange={() => alternar(producto)}
                    />
                    <span className="min-w-0 flex-1 truncate text-ink">
                      {producto.nombre}
                    </span>
                    <span className="shrink-0 text-[12.5px] text-ink-secondary">
                      {enDolares
                        ? "en dólares, sin cuotas"
                        : formatearMonto(
                            producto.precioCentavos,
                            producto.moneda,
                          )}
                    </span>
                  </label>
                </li>
              );
            })}
            {resultados !== null && resultados.length === 0 && (
              <li className="px-3 py-2 text-[13px] text-ink-secondary">
                No hay productos con esa búsqueda.
              </li>
            )}
            {resultados === null && !error && (
              <li className="px-3 py-2 text-[13px] text-ink-secondary">
                Cargando productos…
              </li>
            )}
            {error && (
              <li
                role="alert"
                className="px-3 py-2 text-[13px] text-danger-text"
              >
                No pudimos cargar los productos.
              </li>
            )}
          </ul>
          <div className="flex items-center justify-between border-t border-line px-3 py-2 text-[12.5px] text-ink-secondary">
            <span>
              {elegidos.length} elegido{elegidos.length === 1 ? "" : "s"}
            </span>
            <button
              type="button"
              onClick={() => setAbierto(false)}
              className="font-semibold text-link hover:underline"
            >
              Listo
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
}

/** Lo que dice el desplegable cerrado: todos, el producto elegido o cuántos. */
function resumenDeElegidos(
  elegidos: ProductoElegido[],
  categoria: string | null,
): string {
  if (elegidos.length === 0)
    return categoria ? "Todos los de la categoría" : "Todos los productos";
  if (elegidos.length === 1) return elegidos[0].nombre;
  return `${elegidos.length} productos`;
}
