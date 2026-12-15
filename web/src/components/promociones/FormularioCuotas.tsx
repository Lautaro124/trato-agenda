"use client";

import { useId, useState } from "react";
import {
  SelectorAlcance,
  type ProductoElegido,
} from "@/components/promociones/ElegirProductos";
import { INPUT, LABEL } from "@/components/promociones/FormularioPromocion";
import { Button } from "@/components/ui/Button";
import { chip } from "@/components/ui/chip";
import { RECARGO_MAX_PORCENTAJE } from "@/lib/condiciones-pago";
import { ErrorDeApi } from "@/lib/productos";
import {
  aplicarAProductos,
  CANTIDADES_CUOTAS,
  guardarCuotasPromocion,
  problemaDeCuotasPromocion,
  tituloCuotas,
  type CuotasPromocion,
} from "@/lib/promociones";

/**
 * Cuotas de todo el catálogo, de una categoría o de los productos que se
 * eligen: las cantidades y un recargo (0 = sin interés). A los productos
 * elegidos se les guardan como cuotas propias (las mismas del editor del
 * producto), que ganan sobre las de catálogo o categoría.
 */
export function FormularioCuotas({
  cuotas,
  categorias,
  onCancelar,
  onGuardada,
}: Readonly<{
  cuotas: CuotasPromocion | null;
  categorias: string[];
  onCancelar: () => void;
  onGuardada: () => void;
}>) {
  const id = useId();
  const [categoria, setCategoria] = useState(cuotas?.categoria ?? "");
  const [planes, setPlanes] = useState<number[]>(cuotas?.planes ?? [3, 6]);
  const [recargo, setRecargo] = useState(
    cuotas ? String(cuotas.recargoPorcentaje) : "0",
  );
  const [elegidos, setElegidos] = useState<ProductoElegido[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recargoPorcentaje = /^\d{1,3}$/.test(recargo.trim())
    ? Number(recargo.trim())
    : null;

  const alternar = (cantidad: number) =>
    setPlanes((actuales) =>
      actuales.includes(cantidad)
        ? actuales.filter((plan) => plan !== cantidad)
        : [...actuales, cantidad].sort((a, b) => a - b),
    );

  const guardar = (e: React.FormEvent) => {
    e.preventDefault();
    const problema = problemaDeCuotasPromocion({ recargoPorcentaje, planes });
    if (problema || recargoPorcentaje === null) {
      setError(problema ?? "Revisá el recargo.");
      return;
    }
    const paraProductos = elegidos.length > 0;
    setGuardando(true);
    setError(null);
    (paraProductos
      ? aplicarAProductos({
          productoIds: elegidos.map((p) => p.id),
          cuotas: { modo: "recargo", recargoPorcentaje, planes },
        })
      : guardarCuotasPromocion(
          {
            categoria: categoria || null,
            recargoPorcentaje,
            planes,
            activo: cuotas?.activo ?? true,
          },
          cuotas?.id,
        )
    )
      .then(onGuardada)
      .catch((err: unknown) =>
        setError(
          err instanceof ErrorDeApi
            ? err.message
            : "No pudimos guardar las cuotas. Probá de nuevo.",
        ),
      )
      .finally(() => setGuardando(false));
  };

  return (
    <form
      onSubmit={guardar}
      aria-label={cuotas ? "Editar cuotas" : "Nuevas cuotas"}
      className="flex flex-col gap-4"
    >
      {/* Editar unas cuotas de catálogo no las pasa a productos: eso es una nueva. */}
      <SelectorAlcance
        categoria={categoria}
        onCategoria={setCategoria}
        categorias={categorias}
        permitirElegir={!cuotas}
        elegidos={elegidos}
        onElegidos={setElegidos}
        soloPesos
      />
      <fieldset
        aria-labelledby={`${id}-cantidades`}
        className="m-0 min-w-0 border-0 p-0"
      >
        <span id={`${id}-cantidades`} className={LABEL}>
          En cuántas cuotas
        </span>
        <div className="flex flex-wrap gap-2">
          {CANTIDADES_CUOTAS.map((cantidad) => (
            <button
              key={cantidad}
              type="button"
              aria-pressed={planes.includes(cantidad)}
              onClick={() => alternar(cantidad)}
              className={`${chip(planes.includes(cantidad))} min-w-11`}
            >
              {cantidad}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="w-[160px]">
        <label htmlFor={`${id}-recargo`} className={LABEL}>
          Recargo (%)
        </label>
        <input
          id={`${id}-recargo`}
          inputMode="numeric"
          value={recargo}
          onChange={(e) => setRecargo(e.target.value)}
          className={INPUT}
        />
      </div>
      <p className="text-[12.5px] leading-[1.5] text-ink-secondary">
        0 es sin interés; hasta {RECARGO_MAX_PORCENTAJE}%. Se suma sobre el
        precio con promociones. Sólo para productos en pesos.{" "}
        {elegidos.length > 0
          ? "Reemplaza las cuotas que ya tuvieran esos productos."
          : "Un producto con cuotas propias usa las suyas."}
      </p>
      {recargoPorcentaje !== null && planes.length > 0 && (
        <p className="rounded-md bg-sunken px-3 py-2 text-[14px] text-ink">
          Tu asistente ofrece: {tituloCuotas({ planes, recargoPorcentaje })}.
        </p>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-danger-text">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancelar}>
          Cancelar
        </Button>
        <Button type="submit" disabled={guardando}>
          {guardando ? "Guardando…" : "Guardar cuotas"}
        </Button>
      </div>
    </form>
  );
}
