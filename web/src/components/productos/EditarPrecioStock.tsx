"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { CampoNumero } from "@/components/ui/CampoNumero";
import { cn } from "@/lib/cn";
import { leerEntero } from "@/lib/numeros";
import {
  actualizarStock,
  centavosParaInput,
  etiquetaStock,
  formatearMonto,
  leerCentavos,
  type Producto,
} from "@/lib/productos";

/** Lo que el dueño está tipeando, todavía sin guardar. */
type Borrador = { precio: string; stock: string; disponible: boolean };

type CambiosDeStock = Parameters<typeof actualizarStock>[1];

function borradorDe(producto: Producto): Borrador {
  return {
    precio: centavosParaInput(producto.precioCentavos),
    stock: producto.stock === null ? "" : String(producto.stock),
    disponible: producto.disponible,
  };
}

/**
 * Qué cambió respecto de lo guardado y si se puede mandar. Un precio o stock
 * mal tipeado no se manda: se avisa para corregirlo.
 */
function analizar(producto: Producto, borrador: Borrador) {
  const centavos = leerCentavos(borrador.precio);
  // Vacío = sin control de cantidad (a demanda).
  const stock = leerEntero(borrador.stock);
  const cambios: CambiosDeStock = {};
  if (centavos !== null && centavos !== producto.precioCentavos) cambios.precioCentavos = centavos;
  if (stock !== "invalido" && stock !== producto.stock) cambios.stock = stock;
  // "Hay / Sin stock" sólo vale cuando no se controla cantidad.
  if (stock === null && borrador.disponible !== producto.disponible) cambios.disponible = borrador.disponible;
  let error: string | null = null;
  if (centavos === null) error = "Revisá el precio.";
  else if (stock === "invalido") error = "El stock es un número entero.";
  return {
    cambios,
    error,
    precioEditado: centavos === null || centavos !== producto.precioCentavos,
    stockEditado: stock === "invalido" || stock !== producto.stock,
    sinControl: stock === null,
    // Lo que muestra el estado mientras se edita: lo tipeado si se entiende, si no lo guardado.
    vista: {
      stock: stock === "invalido" ? producto.stock : stock,
      disponible: borrador.disponible,
      stockMinimo: producto.stockMinimo,
    },
  };
}

const CAMPO =
  "h-12 w-full rounded-md border bg-card px-3 text-[17px] font-semibold text-ink outline-none focus:border-[var(--color-semantic-border-focus)] focus:ring-1 focus:ring-[var(--color-semantic-border-focus)] disabled:bg-sunken";

/**
 * Editar precio y stock de un producto sin abrir su pantalla. Nada se guarda
 * hasta "Guardar"; Cancelar o Escape lo cierran sin cambios.
 */
export function EditarPrecioStock({
  producto,
  onGuardado,
  onCerrar,
}: Readonly<{
  producto: Producto;
  onGuardado: (producto: Producto) => void;
  onCerrar: () => void;
}>) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const titulo = useId();
  const idPrecio = useId();
  const idStock = useId();
  const [borrador, setBorrador] = useState(() => borradorDe(producto));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // showModal deja el resto inerte y atrapa el foco; al cerrarse vuelve a quien lo abrió.
  useEffect(() => {
    const el = dialogo.current;
    if (el && !el.open) el.showModal();
    return () => el?.close();
  }, []);

  const analisis = analizar(producto, borrador);
  const estado = etiquetaStock(analisis.vista);
  const { nombre, moneda } = producto;
  // El final con descuento sólo se sabe del precio guardado.
  const final = producto.descuentoAplicado && !analisis.precioEditado ? producto.precioFinalCentavos : null;

  const cambiar = (cambios: Partial<Borrador>) => {
    setError(null);
    setBorrador((actual) => ({ ...actual, ...cambios }));
  };

  const cerrar = () => {
    if (!guardando) onCerrar();
  };

  const guardar = (e: React.FormEvent) => {
    e.preventDefault();
    if (guardando) return;
    if (analisis.error) {
      setError(analisis.error);
      return;
    }
    // Nada cambió (o sólo el formato, "15000" en vez de "15.000"): no hay qué mandar.
    if (Object.keys(analisis.cambios).length === 0) {
      onCerrar();
      return;
    }
    setGuardando(true);
    setError(null);
    actualizarStock(producto.id, analisis.cambios)
      .then(onGuardado)
      .catch(() => {
        setError("No se pudo guardar. Probá de nuevo.");
        setGuardando(false);
      });
  };

  return (
    <dialog
      ref={dialogo}
      aria-labelledby={titulo}
      onCancel={(e) => {
        e.preventDefault();
        cerrar();
      }}
      className={cn(
        "mt-auto mb-0 w-full max-w-none rounded-t-[20px] border-0 bg-card p-0 text-ink shadow-lg",
        "sm:m-auto sm:max-w-[440px] sm:rounded-lg",
        "backdrop:bg-[rgba(26,25,23,0.45)]",
        "open:animate-[trato-entrar_200ms_var(--motion-easing-out)] motion-reduce:animate-none",
      )}
    >
      <form onSubmit={guardar} aria-label={`Precio y stock de ${nombre}`} className="flex flex-col gap-5 px-5 pt-5 pb-7 sm:p-6">
        <div className="flex flex-col gap-1">
          <h2 id={titulo} className="font-display text-[20px] leading-[1.25] font-bold">
            Precio y stock
          </h2>
          <p className="text-[14px] text-ink-secondary">
            <span className="font-semibold text-ink">{nombre}</span> · {producto.codigo}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={idPrecio} className="text-[13px] font-semibold text-ink-secondary">
              Precio
            </label>
            <span className="relative flex items-center">
              <span aria-hidden className="pointer-events-none absolute left-3 text-[15px] text-ink-secondary">
                {moneda === "USD" ? "US$" : "$"}
              </span>
              <CampoNumero
                id={idPrecio}
                decimales
                autoFocus
                value={borrador.precio}
                disabled={guardando}
                onValueChange={(precio) => cambiar({ precio })}
                aria-label={`Precio de ${nombre}`}
                className={cn(CAMPO, moneda === "USD" ? "pl-12" : "pl-7", analisis.precioEditado ? "border-primary" : "border-line-strong")}
              />
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={idStock} className="text-[13px] font-semibold text-ink-secondary">
              Stock (unidades)
            </label>
            <CampoNumero
              id={idStock}
              value={borrador.stock}
              placeholder="Sin control"
              disabled={guardando}
              onValueChange={(stock) => cambiar({ stock })}
              aria-label={`Stock de ${nombre}`}
              className={cn(CAMPO, analisis.stockEditado ? "border-primary" : "border-line-strong")}
            />
          </div>
        </div>

        <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 rounded-md bg-sunken px-3 py-2">
          {analisis.sinControl ? (
            <>
              <span className="text-[13px] text-ink-secondary">Sin control de cantidad. ¿Hay para vender?</span>
              <button
                type="button"
                disabled={guardando}
                onClick={() => cambiar({ disponible: !borrador.disponible })}
                aria-pressed={borrador.disponible}
                aria-label={`${nombre}: ${borrador.disponible ? "hay stock" : "sin stock"}`}
                className="cursor-pointer"
              >
                <Badge tone={borrador.disponible ? "success" : "danger"}>{borrador.disponible ? "Hay stock" : "Sin stock"}</Badge>
              </button>
            </>
          ) : (
            <>
              <span className="text-[13px] text-ink-secondary">Así lo ve el asistente</span>
              <Badge tone={estado.tono}>{estado.texto}</Badge>
            </>
          )}
        </div>

        {final !== null && (
          <p className="-mt-2 text-[13px] text-ink-secondary">
            Con el descuento queda en{" "}
            <strong className="text-[var(--color-primitive-coral-700)]">{formatearMonto(final, moneda)}</strong>.
          </p>
        )}

        {error && (
          <p role="alert" className="-mt-2 text-[13px] font-semibold text-danger-text">
            {error}
          </p>
        )}

        <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <Button variant="secondary" size="lg" className="sm:px-4 sm:py-2.5 sm:text-[15px]" disabled={guardando} onClick={cerrar}>
            Cancelar
          </Button>
          <Button
            type="submit"
            size="lg"
            disabled={guardando}
            aria-label={`Guardar cambios de ${nombre}`}
            className="sm:px-[18px] sm:py-2.5 sm:text-[15px]"
          >
            {guardando ? "Guardando…" : "Guardar"}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
