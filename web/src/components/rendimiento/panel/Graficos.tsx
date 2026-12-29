"use client";

import { useId } from "react";
import { cn } from "@/lib/cn";
import { ETIQUETA_ETAPA, type ProductoPerformance } from "@/lib/performance";
import { formatear, type Cambio, type FilaTickets, type Formato, type Item, type Punto } from "@/lib/panel-rendimiento";

/**
 * Los gráficos del panel de rendimiento. El período actual va en coral y la
 * comparación en gris (y punteada en las líneas): se distinguen por la luz y
 * por la forma, no sólo por el color. Cada gráfico tiene su tabla para
 * lectores de pantalla.
 */

const ACTUAL = "var(--color-semantic-primary-default)";
const ANTES = "var(--color-primitive-neutral-400)";
/** Colores de las categorías: alternan claro y oscuro para que dos vecinas se distingan sin color. */
const PALETA = [
  "var(--color-semantic-primary-default)",
  "var(--color-semantic-info-default)",
  "var(--color-semantic-accent-default)",
  "var(--color-semantic-warning-default)",
  "var(--color-primitive-neutral-500)",
  "var(--color-primitive-coral-700)",
  "var(--color-semantic-info-text)",
  "var(--color-primitive-neutral-300)",
];

type Comunes = { formato: Formato; moneda: string };

const TONO: Record<Cambio["tono"], string> = {
  mejor: "bg-success-subtle text-success-text",
  peor: "bg-danger-subtle text-danger-text",
  igual: "bg-sunken text-ink-secondary",
  nuevo: "bg-[var(--color-semantic-info-subtle)] text-[var(--color-semantic-info-text)]",
};

/** "▲ 18 %", con la descripción completa para lectores de pantalla. */
export function EtiquetaCambio({ cambio }: Readonly<{ cambio: Cambio | null }>) {
  const base = "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[12.5px] font-bold whitespace-nowrap";
  if (!cambio) return <span className={cn(base, "bg-sunken font-semibold text-ink-secondary")}>Sin comparación</span>;
  return (
    <span className={cn(base, TONO[cambio.tono])}>
      <span aria-hidden="true">{cambio.texto}</span>
      <span className="sr-only">{cambio.descripcion}</span>
    </span>
  );
}

/** La leyenda: qué es coral y qué es gris. */
export function Leyenda({ actual, antes }: Readonly<{ actual: string; antes: string | null }>) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-ink-secondary">
      <span className="flex items-center gap-1.5">
        <span aria-hidden="true" className="h-[3px] w-3.5 rounded-full bg-primary" />
        {actual}
      </span>
      {antes && (
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="w-3.5 border-t-2 border-dashed border-[var(--color-primitive-neutral-500)]" />
          {antes}
        </span>
      )}
    </div>
  );
}

function TablaOculta({ titulo, filas }: Readonly<{ titulo: string; filas: Array<[string, string, string?]> }>) {
  const conAntes = filas.some((f) => f[2] !== undefined);
  return (
    <table className="sr-only">
      <caption>{titulo}</caption>
      <thead>
        <tr>
          <th scope="col">Qué</th>
          <th scope="col">Valor</th>
          {conAntes && <th scope="col">Antes</th>}
        </tr>
      </thead>
      <tbody>
        {filas.map(([nombre, valor, antes], i) => (
          // Dos productos pueden llamarse igual: el nombre solo no alcanza como clave.
          <tr key={`${nombre}-${i}`}>
            <th scope="row">{nombre}</th>
            <td>{valor}</td>
            {conAntes && <td>{antes ?? "—"}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// --- Número -----------------------------------------------------------------------

export function GraficoNumero({
  total,
  antes,
  cambio,
  contraTexto,
  puntos,
  formato,
  moneda,
}: Readonly<Comunes & { total: number | null; antes: number | null | undefined; cambio: Cambio | null | undefined; contraTexto: string | null; puntos: Punto[] }>) {
  const valores = puntos.map((p) => p.valor ?? 0);
  const max = Math.max(...valores, 0);
  const linea =
    puntos.length > 1 && max > 0
      ? valores.map((v, i) => `${((i / (valores.length - 1)) * 200).toFixed(1)},${(42 - (v / max) * 38).toFixed(1)}`).join(" ")
      : null;
  return (
    <div className="flex flex-1 flex-col justify-end gap-2">
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span className="font-display text-[30px] leading-none font-bold tracking-[-0.02em] text-ink tabular-nums">
          {formatear(total, formato, moneda)}
        </span>
        {cambio !== undefined && <EtiquetaCambio cambio={cambio} />}
      </div>
      {linea && (
        <svg aria-hidden="true" viewBox="0 0 200 44" preserveAspectRatio="none" className="h-10 w-full">
          <polygon points={`0,44 ${linea} 200,44`} fill="var(--color-semantic-primary-subtle)" />
          <polyline points={linea} fill="none" stroke={ACTUAL} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      {antes !== undefined && contraTexto && (
        <p className="text-xs text-ink-secondary">
          Antes {formatear(antes, formato, moneda)} · {contraTexto}
        </p>
      )}
    </div>
  );
}

// --- Serie: líneas, área o columnas ---------------------------------------------------------

const ANCHO = 600;
const ALTO = 200;

function escala(valores: number[]): number {
  const max = Math.max(...valores, 0);
  if (max <= 0) return 1;
  const potencia = 10 ** Math.floor(Math.log10(max));
  return ([1, 2, 2.5, 5, 10].find((m) => m * potencia >= max) ?? 10) * potencia;
}

/** Dónde va la etiqueta del punto i, de 0 a 1: al centro de su columna o sobre el punto de la línea. */
function posicionX(tipo: "lineas" | "area" | "columnas", i: number, n: number): number {
  if (tipo === "columnas") return (i + 0.5) / n;
  return n === 1 ? 0.5 : i / (n - 1);
}

export function GraficoSerie({
  tipo,
  titulo,
  puntos,
  antes,
  formato,
  moneda,
}: Readonly<Comunes & { tipo: "lineas" | "area" | "columnas"; titulo: string; puntos: Punto[]; antes: Punto[] | null }>) {
  const todos = [...puntos, ...(antes ?? [])].map((p) => p.valor ?? 0);
  const max = escala(todos);
  const n = Math.max(puntos.length, antes?.length ?? 0, 1);
  const y = (v: number) => ALTO - (v / max) * ALTO;
  const x = (i: number) => (n === 1 ? ANCHO / 2 : (i / (n - 1)) * ANCHO);
  const linea = (lista: Punto[]) =>
    lista
      .map((p, i) => (p.valor === null ? null : `${x(i).toFixed(1)},${y(p.valor).toFixed(1)}`))
      .filter(Boolean)
      .join(" ");
  // Cinco etiquetas del eje X como mucho, repartidas.
  const marcas = puntos.length <= 6 ? puntos.map((_, i) => i) : [0, 1, 2, 3, 4].map((k) => Math.round((k / 4) * (puntos.length - 1)));
  const ancho = ANCHO / n;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="flex min-h-0 flex-1 gap-2">
        <div aria-hidden="true" className="flex w-12 flex-none flex-col justify-between pb-0.5 text-right text-[11px] text-muted tabular-nums">
          {[1, 0.5, 0].map((k) => (
            <span key={k}>{formatear(max * k, formato === "tasa" ? "tasa" : formato, moneda, true)}</span>
          ))}
        </div>
        <svg role="img" aria-label={titulo} viewBox={`0 0 ${ANCHO} ${ALTO}`} preserveAspectRatio="none" className="h-[200px] min-w-0 flex-1">
          {[0, 0.5, 1].map((k) => (
            <line key={k} x1="0" x2={ANCHO} y1={y(max * k)} y2={y(max * k)} stroke="var(--color-primitive-neutral-200)" vectorEffect="non-scaling-stroke" />
          ))}
          {tipo === "columnas" ? (
            puntos.map((p, i) => {
              const a = antes?.[i]?.valor ?? null;
              const conAntes = antes !== null;
              const w = ancho * (conAntes ? 0.36 : 0.66);
              return (
                <g key={`${p.etiqueta}-${i}`}>
                  {conAntes && a !== null && a > 0 && <rect x={i * ancho + ancho * 0.12} y={y(a)} width={w} height={ALTO - y(a)} rx="2" fill={ANTES} />}
                  {p.valor !== null && p.valor > 0 && (
                    <rect x={i * ancho + (conAntes ? ancho * 0.52 : ancho * 0.17)} y={y(p.valor)} width={w} height={ALTO - y(p.valor)} rx="2" fill={ACTUAL} />
                  )}
                </g>
              );
            })
          ) : (
            <>
              {antes && (
                <polyline points={linea(antes)} fill="none" stroke="var(--color-primitive-neutral-500)" strokeWidth="2" strokeDasharray="6 5" vectorEffect="non-scaling-stroke" />
              )}
              {tipo === "area" && puntos.length > 1 && (
                <polygon points={`${x(0)},${ALTO} ${linea(puntos)} ${x(puntos.length - 1)},${ALTO}`} fill="var(--color-semantic-primary-subtle)" />
              )}
              <polyline points={linea(puntos)} fill="none" stroke={ACTUAL} strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </>
          )}
        </svg>
      </div>
      <div aria-hidden="true" className="relative ml-14 h-4 text-[11px] text-muted">
        {marcas.map((i) => (
          <span
            key={i}
            className="absolute whitespace-nowrap"
            style={{ left: `${posicionX(tipo, i, n) * 100}%`, transform: "translateX(-50%)" }}
          >
            {puntos[i]?.etiqueta}
          </span>
        ))}
      </div>
      <TablaOculta
        titulo={titulo}
        filas={puntos.map((p, i) => [
          p.etiqueta,
          formatear(p.valor, formato, moneda),
          antes ? formatear(antes[i]?.valor ?? null, formato, moneda) : undefined,
        ])}
      />
    </div>
  );
}

// --- Categorías ---------------------------------------------------------------------------

type DeItems = Readonly<Comunes & { titulo: string; items: Item[]; antes: Map<string, number> | null }>;

export function GraficoBarras({ titulo, items, antes, formato, moneda }: DeItems) {
  const max = Math.max(...items.map((i) => i.valor), ...(antes ? [...antes.values()] : []), 1);
  return (
    <ul aria-label={titulo} className="flex flex-col gap-2.5">
      {items.map((item) => {
        const previo = antes?.get(item.clave) ?? (antes ? 0 : null);
        return (
          <li key={item.clave} className="grid grid-cols-[minmax(0,7.5rem)_1fr_auto] items-center gap-2.5 text-[13px]">
            <span className="truncate font-semibold text-ink" title={item.nombre}>
              {item.nombre}
            </span>
            <span aria-hidden="true" className="flex flex-col gap-1">
              <span className="h-3 rounded-full bg-sunken">
                <span className="block h-3 rounded-full bg-primary" style={{ width: `${(item.valor / max) * 100}%` }} />
              </span>
              {previo !== null && (
                <span className="h-1.5 rounded-full bg-sunken">
                  <span className="block h-1.5 rounded-full bg-[var(--color-primitive-neutral-400)]" style={{ width: `${(previo / max) * 100}%` }} />
                </span>
              )}
            </span>
            <span className="text-right font-bold text-ink tabular-nums">
              {formatear(item.valor, formato, moneda, true)}
              {previo !== null && <span className="sr-only"> (antes {formatear(previo, formato, moneda)})</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function GraficoColumnasItems({ titulo, items, antes, formato, moneda }: DeItems) {
  const max = Math.max(...items.map((i) => i.valor), ...(antes ? [...antes.values()] : []), 1);
  return (
    <div className="flex flex-1 flex-col gap-1.5">
      <div aria-hidden="true" className="flex h-44 items-end gap-2 border-b border-line">
        {items.map((item) => {
          const previo = antes?.get(item.clave) ?? (antes ? 0 : null);
          return (
            <div key={item.clave} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
              <span className="text-[11px] font-bold text-ink tabular-nums">{formatear(item.valor, formato, moneda, true)}</span>
              <div className="flex w-full flex-1 items-end justify-center gap-0.5">
                {previo !== null && <div className="w-[38%] max-w-6 rounded-t-[4px] bg-[var(--color-primitive-neutral-400)]" style={{ height: `${(previo / max) * 100}%` }} />}
                <div className="w-[38%] max-w-6 rounded-t-[4px] bg-primary" style={{ height: `${(item.valor / max) * 100}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      <div aria-hidden="true" className="flex gap-2 text-[11px] text-ink-secondary">
        {items.map((item) => (
          <span key={item.clave} className="min-w-0 flex-1 truncate text-center" title={item.nombre}>
            {item.nombre}
          </span>
        ))}
      </div>
      <TablaOculta
        titulo={titulo}
        filas={items.map((i) => [i.nombre, formatear(i.valor, formato, moneda), antes ? formatear(antes.get(i.clave) ?? 0, formato, moneda) : undefined])}
      />
    </div>
  );
}

export function GraficoDona({ titulo, items, formato, moneda }: DeItems) {
  const total = items.reduce((s, i) => s + i.valor, 0);
  const partes = items.map((item) => (total > 0 ? (item.valor / total) * 100 : 0));
  const inicios = partes.map((_, i) => partes.slice(0, i).reduce((s, p) => s + p, 0));
  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="relative size-36 flex-none">
        <svg role="img" aria-label={titulo} viewBox="0 0 42 42" className="size-36 -rotate-90">
          <circle cx="21" cy="21" r="15.9155" fill="none" stroke="var(--color-semantic-surface-sunken)" strokeWidth="6" />
          {items.map((item, i) => (
            <circle
              key={item.clave}
              cx="21"
              cy="21"
              r="15.9155"
              fill="none"
              stroke={PALETA[i % PALETA.length]}
              strokeWidth="6"
              strokeDasharray={`${partes[i]} ${100 - partes[i]}`}
              strokeDashoffset={-inicios[i]}
            />
          ))}
        </svg>
        <div aria-hidden="true" className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display text-[22px] font-bold text-ink">{formatear(total, formato, moneda, true)}</span>
          <span className="text-[11px] text-ink-secondary">en total</span>
        </div>
      </div>
      <ul className="flex min-w-[9rem] flex-1 flex-col gap-1.5 text-[13px]">
        {items.map((item, i) => (
          <li key={item.clave} className="flex items-center gap-2">
            <span aria-hidden="true" className="size-2.5 flex-none rounded-[3px]" style={{ background: PALETA[i % PALETA.length] }} />
            <span className="min-w-0 flex-1 truncate text-ink">{item.nombre}</span>
            <strong className="text-ink tabular-nums">{total > 0 ? `${Math.round((item.valor / total) * 100)} %` : "—"}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function GraficoEmbudo({ titulo, items, antes, formato, moneda }: DeItems) {
  const primero = items[0]?.valor ?? 0;
  const primeroAntes = antes && items[0] ? (antes.get(items[0].clave) ?? 0) : 0;
  return (
    <ol aria-label={titulo} className="flex flex-col gap-2">
      {items.map((item) => {
        const parte = primero > 0 ? item.valor / primero : 0;
        const previo = antes ? (antes.get(item.clave) ?? 0) : null;
        const parteAntes = previo !== null && primeroAntes > 0 ? previo / primeroAntes : null;
        return (
          <li key={item.clave} className="flex flex-col gap-1">
            <div className="flex justify-between gap-2 text-[13px]">
              <span className="font-semibold text-ink">{item.nombre}</span>
              <span className="text-ink-secondary tabular-nums">
                <strong className="text-ink">{formatear(item.valor, formato, moneda)}</strong> · {primero > 0 ? `${Math.round(parte * 100)} %` : "—"}
              </span>
            </div>
            <div aria-hidden="true" className="relative h-3.5 rounded-md bg-sunken">
              <div className="h-3.5 rounded-md bg-primary" style={{ width: `${parte * 100}%` }} />
              {parteAntes !== null && <div className="absolute -top-[3px] h-5 w-0.5 bg-ink" style={{ left: `${Math.min(parteAntes, 1) * 100}%` }} />}
            </div>
            {parteAntes !== null && <span className="sr-only">Antes {Math.round(parteAntes * 100)} %</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function TablaItems({ titulo, items, antes, formato, moneda }: DeItems) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-[13.5px]">
        <caption className="sr-only">{titulo}</caption>
        <thead>
          <tr className="border-b border-line text-left text-xs text-ink-secondary">
            <th scope="col" className="py-2 pr-3 font-semibold">
              Qué
            </th>
            <th scope="col" className="py-2 pr-3 text-right font-semibold">
              Ahora
            </th>
            {antes && (
              <th scope="col" className="py-2 text-right font-semibold">
                Antes
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.clave} className="border-b border-line last:border-b-0">
              <th scope="row" className="py-2 pr-3 text-left font-semibold text-ink">
                {item.nombre}
              </th>
              <td className="py-2 pr-3 text-right text-ink tabular-nums">{formatear(item.valor, formato, moneda)}</td>
              {antes && <td className="py-2 text-right text-ink-secondary tabular-nums">{formatear(antes.get(item.clave) ?? 0, formato, moneda)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// --- Productos ---------------------------------------------------------------------------

export function TablaProductos({
  titulo,
  productos,
  antes,
  moneda,
}: Readonly<{ titulo: string; productos: ProductoPerformance[]; antes: Map<string, number> | null; moneda: string }>) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[560px] text-[13.5px]">
        <caption className="sr-only">{titulo}</caption>
        <thead>
          <tr className="border-b border-line bg-page text-left text-xs text-ink-secondary">
            <th scope="col" className="px-2.5 py-2 font-semibold">Producto</th>
            <th scope="col" className="px-2.5 py-2 text-right font-semibold">Vieron</th>
            <th scope="col" className="px-2.5 py-2 text-right font-semibold">Pidieron</th>
            <th scope="col" className="px-2.5 py-2 text-right font-semibold">Pagaron</th>
            <th scope="col" className="px-2.5 py-2 text-right font-semibold">Cobrado</th>
            {antes && <th scope="col" className="px-2.5 py-2 text-right font-semibold">Antes</th>}
            <th scope="col" className="px-2.5 py-2 font-semibold">Se quedan en</th>
          </tr>
        </thead>
        <tbody>
          {productos.map((p) => (
            <tr key={p.productoId} className="border-b border-line last:border-b-0">
              <th scope="row" className="max-w-[14rem] truncate px-2.5 py-2 text-left font-semibold text-ink">
                {p.nombre}
              </th>
              <td className="px-2.5 py-2 text-right tabular-nums">{p.vieron}</td>
              <td className="px-2.5 py-2 text-right tabular-nums">{p.pidieron}</td>
              <td className="px-2.5 py-2 text-right tabular-nums">{p.pagaron}</td>
              <td className="px-2.5 py-2 text-right font-bold tabular-nums">{formatear(p.cobradoCentavos, "monto", moneda)}</td>
              {antes && <td className="px-2.5 py-2 text-right text-ink-secondary tabular-nums">{formatear(antes.get(p.productoId) ?? 0, "monto", moneda)}</td>}
              <td className="px-2.5 py-2 text-ink-secondary">{p.cortanEn ? ETIQUETA_ETAPA[p.cortanEn] : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function BarrasProductos({ titulo, productos, moneda }: Readonly<{ titulo: string; productos: ProductoPerformance[]; moneda: string }>) {
  return (
    <GraficoBarras
      titulo={titulo}
      items={productos.map((p) => ({ clave: p.productoId, nombre: p.nombre, valor: p.cobradoCentavos }))}
      antes={null}
      formato="monto"
      moneda={moneda}
    />
  );
}

// --- Tickets de soporte --------------------------------------------------------------------

export function TablaTickets({
  titulo,
  columnas,
  filas,
  antes,
}: Readonly<{ titulo: string; columnas: [string, string, string, string]; filas: FilaTickets[]; antes: Map<string, number> | null }>) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-[13.5px] sm:min-w-[480px]">
        <caption className="sr-only">{titulo}</caption>
        <thead>
          <tr className="border-b border-line bg-page text-left text-xs text-ink-secondary">
            <th scope="col" className="px-2.5 py-2 font-semibold">{columnas[0]}</th>
            <th scope="col" className="px-2.5 py-2 text-right font-semibold">{columnas[1]}</th>
            {antes && <th scope="col" className="px-2.5 py-2 text-right font-semibold">Antes</th>}
            <th scope="col" className="px-2.5 py-2 text-right font-semibold">{columnas[2]}</th>
            <th scope="col" className="hidden px-2.5 py-2 font-semibold sm:table-cell">{columnas[3]}</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.clave} className="border-b border-line last:border-b-0">
              <th scope="row" className="max-w-[16rem] px-2.5 py-2 text-left font-semibold text-ink" title={f.nombre}>
                <span className="block sm:truncate">{f.nombre}</span>
                {/* En el celular la última columna no entra: va debajo del nombre. */}
                <span className="mt-0.5 block text-xs font-normal text-ink-secondary sm:hidden">
                  {columnas[3]}: {f.detalle}
                </span>
              </th>
              <td className="px-2.5 py-2 text-right font-bold tabular-nums">{f.cantidad}</td>
              {antes && <td className="px-2.5 py-2 text-right text-ink-secondary tabular-nums">{antes.get(f.clave) ?? 0}</td>}
              <td className="px-2.5 py-2 text-right tabular-nums">{f.sinResolver}</td>
              <td className="hidden px-2.5 py-2 text-ink-secondary sm:table-cell">{f.detalle}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// --- Cuándo escriben -------------------------------------------------------------------------

const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

export function GraficoCalor({ titulo, tabla }: Readonly<{ titulo: string; tabla: number[][] }>) {
  const max = Math.max(...tabla.flat(), 1);
  const id = useId();
  return (
    <div className="relative overflow-x-auto">
      <table aria-describedby={id} className="w-full min-w-[520px] table-fixed border-separate border-spacing-[3px] text-[11px]">
        <caption className="sr-only">{titulo}</caption>
        <thead>
          <tr>
            <th scope="col" className="w-9">
              <span className="sr-only">Día</span>
            </th>
            {Array.from({ length: 24 }, (_, h) => (
              <th key={h} scope="col" className="font-normal text-muted">
                <span aria-hidden={h % 3 !== 0}>{h % 3 === 0 ? h : ""}</span>
                <span className="sr-only">{h} h</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {tabla.map((fila, d) => (
            <tr key={DIAS[d]}>
              <th scope="row" className="pr-1 text-left font-semibold text-ink-secondary">
                {DIAS[d]}
              </th>
              {fila.map((valor, h) => (
                <td
                  key={h}
                  className="h-5 rounded-[4px] text-center"
                  style={{ background: valor > 0 ? `color-mix(in srgb, var(--color-semantic-primary-default) ${Math.round(12 + (valor / max) * 88)}%, white)` : "var(--color-semantic-surface-sunken)" }}
                >
                  <span className="sr-only">{valor}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p id={id} className="mt-1 text-xs text-ink-secondary">
        Más oscuro, más chats nuevos a esa hora.
      </p>
    </div>
  );
}
