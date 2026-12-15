"use client";

import { useId, useState } from "react";
import {
  SelectorAlcance,
  type ProductoElegido,
} from "@/components/promociones/ElegirProductos";
import { Button } from "@/components/ui/Button";
import { CampoNumero } from "@/components/ui/CampoNumero";
import { cn } from "@/lib/cn";
import {
  guardarPromocion,
  leerValorDescuento,
  LLEVA_MAX,
  problemaDeDescuento,
  type Descuento,
  type TipoPromocion,
} from "@/lib/descuentos";
import { centavosParaInput, ErrorDeApi } from "@/lib/productos";
import { aplicarAProductos } from "@/lib/promociones";

export const INPUT =
  "w-full rounded-md border border-line bg-card px-3 py-2 text-[14px] text-ink outline-none focus:border-[var(--color-semantic-border-focus)]";
export const LABEL =
  "mb-1 block text-[12.5px] font-semibold text-ink-secondary";

/** Lo que se tipea en el formulario de una promo. */
type Borrador = {
  nombre: string;
  categoria: string;
  tipo: TipoPromocion;
  valor: string;
  lleva: string;
  desde: string;
  hasta: string;
  activo: boolean;
};

function borradorDe(promo: Descuento | null, llevaPaga: boolean): Borrador {
  if (!promo) {
    return {
      nombre: "",
      categoria: "",
      tipo: llevaPaga ? "lleva_paga" : "porcentaje",
      valor: llevaPaga ? "2" : "",
      lleva: llevaPaga ? "3" : "",
      desde: "",
      hasta: "",
      activo: true,
    };
  }
  return {
    nombre: promo.nombre,
    categoria: promo.categoria ?? "",
    tipo: promo.tipo,
    valor:
      promo.tipo === "monto"
        ? centavosParaInput(promo.valor)
        : String(promo.valor),
    lleva: promo.lleva === null ? "" : String(promo.lleva),
    desde: promo.desde ?? "",
    hasta: promo.hasta ?? "",
    activo: promo.activo,
  };
}

function entero(texto: string): number | null {
  return /^\d{1,3}$/.test(texto.trim()) ? Number(texto.trim()) : null;
}

/**
 * Una promo de todo el catálogo o de una categoría: un descuento (porcentaje o
 * monto fijo) o un "llevá X, pagá Y" (`llevaPaga`). Un descuento también se
 * puede poner a los productos que se eligen: se guarda como el descuento
 * propio de cada uno, el mismo de su editor.
 */
export function FormularioPromocion({
  promo,
  llevaPaga,
  categorias,
  onCancelar,
  onGuardada,
}: Readonly<{
  promo: Descuento | null;
  llevaPaga: boolean;
  categorias: string[];
  onCancelar: () => void;
  onGuardada: () => void;
}>) {
  const id = useId();
  const [borrador, setBorrador] = useState<Borrador>(() =>
    borradorDe(promo, llevaPaga),
  );
  const [elegidos, setElegidos] = useState<ProductoElegido[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cambiar = (cambios: Partial<Borrador>) =>
    setBorrador((actual) => ({ ...actual, ...cambios }));

  const paraProductos = elegidos.length > 0;
  // "Llevá X, pagá Y" es sólo de catálogo o categoría; editar una promo no la pasa a productos.
  const admiteProductos = !promo && !llevaPaga;

  const guardar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!paraProductos && borrador.nombre.trim().length < 2) {
      setError("Poné un nombre para la promoción.");
      return;
    }
    const esLlevaPaga = borrador.tipo === "lleva_paga";
    const valor = esLlevaPaga
      ? entero(borrador.valor)
      : leerValorDescuento(
          borrador.tipo as "porcentaje" | "monto",
          borrador.valor,
        );
    const lleva = esLlevaPaga ? entero(borrador.lleva) : null;
    const problema = problemaDeDescuento({
      tipo: borrador.tipo,
      valor,
      lleva,
      desde: borrador.desde,
      hasta: borrador.hasta,
    });
    if (problema || valor === null) {
      setError(problema ?? "Revisá el descuento.");
      return;
    }
    if (
      paraProductos &&
      borrador.tipo === "monto" &&
      new Set(elegidos.map((p) => p.moneda)).size > 1
    ) {
      setError(
        "Un monto fijo es de una sola moneda: elegí productos en pesos o en dólares, o usá un porcentaje.",
      );
      return;
    }
    setGuardando(true);
    setError(null);
    (paraProductos
      ? aplicarAProductos({
          productoIds: elegidos.map((p) => p.id),
          descuento: {
            tipo: borrador.tipo === "monto" ? "monto" : "porcentaje",
            valor,
            activo: borrador.activo,
            desde: borrador.desde || null,
            hasta: borrador.hasta || null,
          },
        })
      : guardarPromocion(
          {
            nombre: borrador.nombre.trim(),
            categoria: borrador.categoria || null,
            tipo: borrador.tipo,
            valor,
            lleva,
            activo: borrador.activo,
            desde: borrador.desde || null,
            hasta: borrador.hasta || null,
          },
          promo?.id,
        )
    )
      .then(onGuardada)
      .catch((err: unknown) =>
        setError(
          err instanceof ErrorDeApi
            ? err.message
            : "No pudimos guardar la promoción. Probá de nuevo.",
        ),
      )
      .finally(() => setGuardando(false));
  };

  return (
    <form
      onSubmit={guardar}
      aria-label={
        promo ? `Editar promoción ${promo.nombre}` : "Nueva promoción"
      }
      className="flex flex-col gap-4"
    >
      <div className={paraProductos ? "hidden" : "sm:max-w-[320px]"}>
        <label htmlFor={`${id}-nombre`} className={LABEL}>
          Nombre
        </label>
        <input
          id={`${id}-nombre`}
          value={borrador.nombre}
          maxLength={60}
          placeholder={llevaPaga ? "Tres por dos en yerbas" : "Semana del mate"}
          onChange={(e) => cambiar({ nombre: e.target.value })}
          className={INPUT}
        />
      </div>
      <SelectorAlcance
        categoria={borrador.categoria}
        onCategoria={(categoria) => cambiar({ categoria })}
        categorias={categorias}
        permitirElegir={admiteProductos}
        elegidos={elegidos}
        onElegidos={setElegidos}
      />
      {paraProductos && (
        <p className="text-[12.5px] leading-[1.5] text-ink-secondary">
          Queda como el descuento propio de cada producto (reemplaza el que
          tuviera) y lo ves en «En productos puntuales».
        </p>
      )}

      {borrador.tipo === "lleva_paga" ? (
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-[120px]">
            <label htmlFor={`${id}-lleva`} className={LABEL}>
              Lleva (unidades)
            </label>
            <CampoNumero
              id={`${id}-lleva`}
              value={borrador.lleva}
              placeholder="3"
              onValueChange={(lleva) => cambiar({ lleva })}
              className={INPUT}
            />
          </div>
          <div className="w-[120px]">
            <label htmlFor={`${id}-paga`} className={LABEL}>
              Paga (unidades)
            </label>
            <CampoNumero
              id={`${id}-paga`}
              value={borrador.valor}
              placeholder="2"
              onValueChange={(valor) => cambiar({ valor })}
              className={INPUT}
            />
          </div>
          <p className="basis-full text-[12.5px] leading-[1.5] text-ink-secondary">
            Del mismo producto: de cada {borrador.lleva || "X"} unidades, el
            cliente paga {borrador.valor || "Y"}. Hasta {LLEVA_MAX} unidades por
            grupo.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_110px] items-end gap-3 sm:max-w-[420px]">
          <div role="radiogroup" aria-label="Tipo de descuento de la promoción">
            <span className={LABEL} aria-hidden="true">
              Tipo
            </span>
            <div className="flex gap-1 rounded-md border border-line bg-card p-1">
              {(
                [
                  ["porcentaje", "Porcentaje"],
                  ["monto", "Monto fijo"],
                ] as const
              ).map(([tipo, texto]) => (
                <label
                  key={tipo}
                  className={cn(
                    "flex-1 cursor-pointer rounded-sm px-2 py-1.5 text-center text-[13px] font-semibold has-focus-visible:outline-2 has-focus-visible:outline-[var(--color-semantic-border-focus)]",
                    borrador.tipo === tipo
                      ? "bg-primary-subtle text-ink"
                      : "text-ink-secondary",
                  )}
                >
                  <input
                    type="radio"
                    name={`${id}-tipo`}
                    value={tipo}
                    checked={borrador.tipo === tipo}
                    onChange={() => cambiar({ tipo, valor: "" })}
                    className="sr-only"
                  />
                  {texto}
                </label>
              ))}
            </div>
          </div>
          <div>
            <label htmlFor={`${id}-valor`} className={LABEL}>
              {borrador.tipo === "porcentaje" ? "%" : "$"}
            </label>
            <CampoNumero
              id={`${id}-valor`}
              decimales={borrador.tipo === "monto"}
              value={borrador.valor}
              placeholder={borrador.tipo === "porcentaje" ? "10" : "500"}
              onValueChange={(valor) => cambiar({ valor })}
              className={INPUT}
            />
          </div>
          {borrador.tipo === "monto" && (
            <p className="col-span-2 text-[12.5px] text-ink-secondary">
              El monto fijo es en pesos: no se aplica a los productos en
              dólares.
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:max-w-[420px]">
        <div>
          <label htmlFor={`${id}-desde`} className={LABEL}>
            Desde
          </label>
          <input
            id={`${id}-desde`}
            type="date"
            value={borrador.desde}
            onChange={(e) => cambiar({ desde: e.target.value })}
            className={INPUT}
          />
        </div>
        <div>
          <label htmlFor={`${id}-hasta`} className={LABEL}>
            Hasta
          </label>
          <input
            id={`${id}-hasta`}
            type="date"
            value={borrador.hasta}
            min={borrador.desde || undefined}
            onChange={(e) => cambiar({ hasta: e.target.value })}
            className={INPUT}
          />
        </div>
      </div>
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
          {guardando ? "Guardando…" : "Guardar promoción"}
        </Button>
      </div>
    </form>
  );
}
