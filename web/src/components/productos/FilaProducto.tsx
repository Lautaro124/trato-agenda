"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EditarPrecioStock } from "@/components/productos/EditarPrecioStock";
import { cn } from "@/lib/cn";
import { descripcionDescuento, origenDescuento } from "@/lib/descuentos";
import { urlImagenProducto } from "@/lib/imagenes";
import { etiquetaStock, formatearMonto, unidades, type Producto } from "@/lib/productos";
import { condicionesDe, periodoDe } from "@/lib/suscripcion-producto";

/** Cuánto queda a la vista el "Guardado" después de guardar. */
const MS_AVISO_GUARDADO = 3000;

/** Cómo se muestra el catálogo: tarjetas con foto o filas compactas. */
export type VistaCatalogo = "tarjetas" | "lista";

const ICONO = {
  editar: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
    </svg>
  ),
  borrar: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
    </svg>
  ),
  caja: (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 8 12 3 3 8v8l9 5 9-5z" />
      <path d="m3 8 9 5 9-5" />
      <path d="M12 13v8" />
    </svg>
  ),
  reloj: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  ),
  repetir: (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m17 2 4 4-4 4" />
      <path d="M3 11V9a3 3 0 0 1 3-3h15" />
      <path d="m7 22-4-4 4-4" />
      <path d="M21 13v2a3 3 0 0 1-3 3H3" />
    </svg>
  ),
  check: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  ),
};

const BOTON_ICONO =
  "grid size-10 flex-none cursor-pointer place-items-center rounded-md border border-line bg-card text-ink-secondary hover:bg-sunken hover:text-ink";

/** El estado de stock en una línea, con el color del badge de siempre. */
function estadoDeStock(producto: Pick<Producto, "stock" | "disponible" | "stockMinimo" | "plazoEntregaDias">) {
  const { tono } = etiquetaStock(producto);
  if (producto.stock === null) {
    if (!producto.disponible) return { tono, texto: "Sin stock", demanda: false };
    const plazo = producto.plazoEntregaDias;
    if (!plazo) return { tono, texto: "A demanda", demanda: true };
    const dias = plazo === 1 ? "1 día" : `${plazo} días`;
    const texto = "A demanda · se entrega en " + dias;
    return { tono, texto, demanda: true };
  }
  if (producto.stock === 0) return { tono, texto: "Sin stock", demanda: false };
  if (tono === "warning") return { tono, texto: `Stock bajo · quedan ${producto.stock}`, demanda: false };
  return { tono, texto: unidades(producto.stock), demanda: false };
}

const COLOR_ESTADO = {
  success: { texto: "text-success-text", punto: "bg-success" },
  warning: { texto: "text-warning-text", punto: "bg-warning" },
  danger: { texto: "text-danger-text", punto: "bg-danger" },
} as const;

function LineaStock({ producto, compacta = false }: Readonly<{ producto: Producto; compacta?: boolean }>) {
  // Una suscripción no tiene stock: en su lugar, que el asistente todavía no la vende.
  if (producto.suscripcion) {
    return (
      <span className={cn("flex items-center gap-1.5 font-semibold text-ink-secondary", compacta ? "text-[12.5px]" : "text-[13px]")}>
        <span aria-hidden className="size-2 flex-none rounded-full bg-muted" />
        Todavía no se ofrece por chat
      </span>
    );
  }
  const estado = estadoDeStock(producto);
  const color = estado.demanda ? { texto: "text-[var(--color-semantic-info-text)]", punto: "" } : COLOR_ESTADO[estado.tono];
  return (
    <span className={cn("flex items-center gap-1.5 font-semibold", compacta ? "text-[12.5px]" : "text-[13px]", color.texto)}>
      {estado.demanda ? ICONO.reloj : <span aria-hidden className={cn("size-2 flex-none rounded-full", color.punto)} />}
      {estado.texto}
    </span>
  );
}

/** "6 cuotas sin interés" / "Hasta 12 cuotas", o null si se paga en un pago. */
function textoCuotas(cuotas: Producto["cuotas"]): string | null {
  if (!cuotas || cuotas.planes.length === 0) return null;
  const planes = cuotas.modo === "recargo" ? cuotas.planes : cuotas.planes.map((plan) => plan.cuotas);
  const maximo = Math.max(...planes);
  if (maximo <= 1) return null;
  return cuotas.modo === "recargo" && cuotas.recargoPorcentaje === 0 ? `${maximo} cuotas sin interés` : `Hasta ${maximo} cuotas`;
}

/** Precio final grande; con descuento, el de lista tachado al lado; en una suscripción, cada cuánto se cobra. */
function Precio({ producto, compacto = false }: Readonly<{ producto: Producto; compacto?: boolean }>) {
  const conDescuento = producto.descuentoAplicado !== null && producto.precioFinalCentavos !== producto.precioCentavos;
  return (
    <span className={cn("flex flex-wrap items-baseline gap-x-2 gap-y-0.5", compacto && "flex-col gap-0")}>
      <span
        className={cn(
          "font-display leading-none font-extrabold tracking-[-0.02em]",
          compacto ? "text-[15px]" : "text-[21px]",
          conDescuento ? "text-primary-active" : "text-ink",
        )}
      >
        {formatearMonto(conDescuento ? producto.precioFinalCentavos : producto.precioCentavos, producto.moneda)}
      </span>
      {producto.suscripcion && (
        <span className={cn("font-semibold text-ink-secondary", compacto ? "text-[12.5px]" : "text-[13px]")}>
          {periodoDe(producto.suscripcion.frecuencia)}
        </span>
      )}
      {conDescuento && (
        <span className="text-[12.5px] text-ink-secondary line-through">
          {formatearMonto(producto.precioCentavos, producto.moneda)}
        </span>
      )}
    </span>
  );
}

function Foto({ producto, className }: Readonly<{ producto: Producto; className: string }>) {
  if (!producto.imagenActualizada) {
    return (
      <span aria-hidden className={cn("grid place-items-center bg-sunken text-[var(--color-primitive-neutral-400)]", className)}>
        {ICONO.caja}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- viene de la API con la cookie de sesión; el optimizador de Next no la tiene
    <img
      src={urlImagenProducto(producto.id, producto.imagenActualizada)}
      alt={`Foto de ${producto.nombre}`}
      loading="lazy"
      className={cn("bg-sunken object-cover", className)}
    />
  );
}

/**
 * Un producto del catálogo, como tarjeta o como fila. "Precio y stock" abre
 * un modal para cambiarlos sin entrar a la pantalla del producto; una
 * suscripción se edita siempre en su pantalla.
 */
export function FilaProducto({
  producto,
  vista = "tarjetas",
  onCambio,
  onEditar,
  onBorrar,
}: {
  producto: Producto;
  vista?: VistaCatalogo;
  onCambio: (producto: Producto) => void;
  onEditar: () => void;
  onBorrar: () => void;
}) {
  const [editando, setEditando] = useState(false);
  const [guardado, setGuardado] = useState(false);

  useEffect(() => {
    if (!guardado) return;
    const timer = setTimeout(() => setGuardado(false), MS_AVISO_GUARDADO);
    return () => clearTimeout(timer);
  }, [guardado]);

  const alGuardar = (actualizado: Producto) => {
    setEditando(false);
    onCambio(actualizado);
    setGuardado(true);
  };

  const aplicado = producto.descuentoAplicado;
  const propioInactivo = !aplicado && producto.descuento;
  const cuotas = textoCuotas(producto.cuotas);
  const { suscripcion } = producto;
  const sinStock = !suscripcion && etiquetaStock(producto).tono === "danger";
  // El asistente no la ofrece: no hay nada que preparar.
  const preparando = !producto.indexado && !suscripcion;

  const botonEdicion = suscripcion ? (
    <Button
      variant="secondary"
      size="sm"
      onClick={onEditar}
      aria-label={`Editar suscripción de ${producto.nombre}`}
      className={cn("min-h-10", vista === "tarjetas" ? "min-w-0 flex-1" : "min-w-[140px]")}
    >
      Editar suscripción
    </Button>
  ) : (
    <Button
      variant="secondary"
      size="sm"
      aria-haspopup="dialog"
      onClick={() => setEditando(true)}
      aria-label={`Precio y stock de ${producto.nombre}`}
      className={cn("min-h-10", vista === "tarjetas" ? "min-w-0 flex-1" : "min-w-[140px]")}
    >
      {sinStock && producto.stock !== null ? "Reponer stock" : "Precio y stock"}
    </Button>
  );

  const acciones = (
    <>
      <button type="button" onClick={onEditar} aria-label={`Editar ${producto.nombre}`} title="Editar" className={BOTON_ICONO}>
        {ICONO.editar}
      </button>
      <button type="button" onClick={onBorrar} aria-label={`Borrar ${producto.nombre}`} title="Borrar" className={BOTON_ICONO}>
        {ICONO.borrar}
      </button>
    </>
  );

  const avisoGuardado = guardado && (
    <output className="flex items-center gap-2 border-t border-line bg-success-subtle px-4 py-3 text-[13px] font-bold text-success-text">
      {ICONO.check}
      Guardado · vale desde el próximo mensaje
    </output>
  );

  const edicion = editando && (
    <EditarPrecioStock producto={producto} onGuardado={alGuardar} onCerrar={() => setEditando(false)} />
  );

  if (vista === "lista") {
    return (
      <li className="min-w-0 border-t border-line first:border-t-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <div className="flex min-w-0 flex-[999_1_240px] items-center gap-3">
            <Foto producto={producto} className="size-12 flex-none rounded-sm [&>svg]:size-5" />
            <div className="min-w-0">
              <p className="truncate font-semibold text-ink">{producto.nombre}</p>
              <p className="truncate text-[12.5px] text-ink-secondary">
                {producto.codigo}
                {producto.categoria ? ` · ${producto.categoria}` : ""}
                {aplicado && <span className="font-bold text-primary-active"> · {aplicado.etiqueta}</span>}
                {suscripcion && <span className="font-bold text-primary-active"> · Suscripción {suscripcion.frecuencia}</span>}
                {preparando && " · preparándolo para el asistente…"}
              </p>
            </div>
          </div>
          <div className="w-28 flex-none">
            <Precio producto={producto} compacto />
          </div>
          <div className="w-52 flex-none">
            <LineaStock producto={producto} compacta />
          </div>
          <div className="flex flex-none items-center gap-2">
            {botonEdicion}
            {acciones}
          </div>
        </div>
        {edicion}
        {avisoGuardado}
      </li>
    );
  }

  return (
    <li className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-line bg-card transition-shadow hover:shadow-lg">
      <div className="relative">
        <Foto producto={producto} className={cn("aspect-[4/3] w-full", sinStock && "opacity-60")} />
        <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
          {suscripcion && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-2 py-0.5 text-xs leading-[1.4] font-semibold text-primary-active shadow-sm">
              {ICONO.repetir}
              Suscripción {suscripcion.frecuencia}
            </span>
          )}
          {aplicado && (
            <span className="rounded-full bg-primary px-2 py-0.5 text-xs leading-[1.4] font-semibold text-primary-on">
              {descripcionDescuento(aplicado)}
            </span>
          )}
          {cuotas && (
            <span className="rounded-full bg-card px-2 py-0.5 text-xs leading-[1.4] font-semibold text-ink shadow-sm">{cuotas}</span>
          )}
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-2 px-4 pt-3.5 pb-4">
        <p className="text-[12px] text-ink-secondary">
          {producto.categoria ? `${producto.categoria} · ` : ""}
          {producto.codigo}
        </p>
        <p className="font-display text-[16px] leading-[1.3] font-bold text-ink">{producto.nombre}</p>
        {producto.descripcion && <p className="line-clamp-2 text-[13px] leading-[1.5] text-ink-secondary">{producto.descripcion}</p>}
        <div className="mt-auto flex flex-col gap-2 pt-1">
          <Precio producto={producto} />
          {suscripcion && <span className="text-[12.5px] text-ink-secondary">{condicionesDe(suscripcion)}</span>}
          {aplicado && <span className="text-[12px] text-ink-secondary">{origenDescuento(aplicado)}</span>}
          {propioInactivo && (
            <span className="self-start">
              <Badge tone="neutral">Descuento {producto.descuento?.activo ? "fuera de fecha" : "pausado"}</Badge>
            </span>
          )}
          <LineaStock producto={producto} />
          {preparando && (
            <span className="self-start">
              <Badge tone="neutral">Preparándolo para el asistente…</Badge>
            </span>
          )}
        </div>
      </div>

      {edicion}
      {avisoGuardado}

      <div className="flex gap-2 border-t border-line px-4 py-3">
        {botonEdicion}
        {acciones}
      </div>
    </li>
  );
}
