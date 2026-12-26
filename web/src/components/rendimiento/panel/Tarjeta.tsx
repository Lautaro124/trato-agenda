"use client";

import type { DragEvent, ReactNode } from "react";
import { cn } from "@/lib/cn";
import type { FiltroZona, Performance } from "@/lib/performance";
import {
  cambioEntre,
  DATOS,
  esDeSoporte,
  menosEsMejor,
  resolverTarjeta,
  valoresDe,
  type CompararPanel,
  type Item,
  type RangoDias,
  type Tarjeta as TipoTarjeta,
  type Tamano,
  type Valores,
} from "@/lib/panel-rendimiento";
import type { Moneda } from "@/lib/productos";
import { usePerformance } from "@/lib/usePerformance";
import { claveDia, diaCorto } from "@/lib/ventas";
import {
  BarrasProductos,
  GraficoBarras,
  GraficoCalor,
  GraficoColumnasItems,
  GraficoDona,
  GraficoEmbudo,
  GraficoNumero,
  GraficoSerie,
  Leyenda,
  TablaItems,
  TablaProductos,
  TablaTickets,
} from "./Graficos";

/** Lo del panel que hereda cada tarjeta. */
export type ContextoPanel = { rango: RangoDias; comparar: CompararPanel; zona: FiltroZona | ""; moneda: Moneda };

/** Cuántas columnas ocupa cada tamaño: 6 columnas desde tablet, 12 en pantallas anchas. */
export const COLUMNAS: Record<Tamano, string> = {
  chico: "md:col-span-3 xl:col-span-3",
  mediano: "md:col-span-3 xl:col-span-4",
  ancho: "md:col-span-6 xl:col-span-8",
};

function textoRango(rango: RangoDias): string {
  return rango.desde === rango.hasta ? diaCorto(rango.desde) : `${diaCorto(rango.desde)} al ${diaCorto(rango.hasta)}`;
}

function aMapa(items: Item[]): Map<string, number> {
  return new Map(items.map((i) => [i.clave, i.valor]));
}

function Aviso({ children }: Readonly<{ children: ReactNode }>) {
  return <p className="flex flex-1 items-center justify-center py-6 text-center text-[13.5px] text-muted">{children}</p>;
}

const TIPO_SERIE: Partial<Record<TipoTarjeta["grafico"], "lineas" | "area" | "columnas">> = { area: "area", columnas: "columnas" };

/** El gráfico de una tarjeta con sus datos (y los de la comparación, si hay). */
function Grafico({
  tarjeta,
  titulo,
  actual,
  antes,
  datos,
  contraTexto,
  moneda,
}: Readonly<{
  tarjeta: TipoTarjeta;
  titulo: string;
  actual: Valores;
  antes: Valores | null;
  datos: Performance;
  contraTexto: string | null;
  moneda: string;
}>) {
  const comunes = { titulo, formato: actual.formato, moneda };
  if (tarjeta.dato === "envio" && !datos.envio) return <Aviso>Tu cuenta no hace envíos.</Aviso>;

  if (actual.forma === "serie") {
    const previo = antes?.forma === "serie" ? antes : null;
    if (tarjeta.grafico === "numero") {
      return (
        <GraficoNumero
          {...comunes}
          total={actual.total}
          antes={previo ? previo.total : undefined}
          cambio={previo ? cambioEntre(actual.total, previo.total, actual.formato, contraTexto ?? "antes", menosEsMejor(tarjeta.dato)) : undefined}
          contraTexto={contraTexto}
          puntos={actual.puntos}
        />
      );
    }
    if (actual.puntos.length === 0) return <Aviso>Todavía no pasó ninguna hora de hoy.</Aviso>;
    if ([...actual.puntos, ...(previo?.puntos ?? [])].every((p) => !p.valor)) return <Aviso>Nada todavía en este período.</Aviso>;
    return (
      <GraficoSerie
        {...comunes}
        tipo={TIPO_SERIE[tarjeta.grafico] ?? "lineas"}
        puntos={actual.puntos}
        antes={previo ? previo.puntos : null}
      />
    );
  }

  if (actual.forma === "calor") {
    if (actual.porHora.every((n) => n === 0)) return <Aviso>Todavía no hay chats en este período.</Aviso>;
    if (tarjeta.grafico === "columnas") {
      return (
        <GraficoSerie {...comunes} tipo="columnas" puntos={actual.porHora.map((valor, h) => ({ etiqueta: `${h} h`, valor }))} antes={null} />
      );
    }
    return <GraficoCalor titulo={titulo} tabla={actual.tabla} />;
  }

  if (actual.forma === "tabla") {
    if (actual.productos.length === 0) return <Aviso>Todavía no hay productos vistos en este período.</Aviso>;
    const previo =
      antes?.forma === "tabla" ? new Map(antes.productos.map((p) => [p.productoId, p.cobradoCentavos])) : null;
    if (tarjeta.grafico === "barras") return <BarrasProductos titulo={titulo} productos={actual.productos} moneda={moneda} />;
    return <TablaProductos titulo={titulo} productos={actual.productos} antes={previo} moneda={moneda} />;
  }

  if (actual.forma === "tickets") {
    const { filas, nota } = actual;
    const previo = antes?.forma === "tickets" ? new Map(antes.filas.map((f) => [f.clave, f.cantidad])) : null;
    return (
      <>
        {filas.length === 0 && <Aviso>Todavía no hay datos para este período.</Aviso>}
        {filas.length > 0 && tarjeta.grafico === "barras" && (
          <GraficoBarras {...comunes} items={filas.map((f) => ({ clave: f.clave, nombre: f.nombre, valor: f.cantidad }))} antes={previo} />
        )}
        {filas.length > 0 && tarjeta.grafico !== "barras" && <TablaTickets titulo={titulo} columnas={actual.columnas} filas={filas} antes={previo} />}
        {nota && <p className="text-xs text-muted">{nota}</p>}
      </>
    );
  }

  const items = actual.items;
  if (items.every((i) => i.valor === 0)) return <Aviso>Todavía no hay datos para este período.</Aviso>;
  const previo = antes && (antes.forma === "categorias" || antes.forma === "embudo") ? aMapa(antes.items) : null;
  const props = { ...comunes, items, antes: previo };
  switch (tarjeta.grafico) {
    case "embudo":
      return <GraficoEmbudo {...props} />;
    case "dona":
      return <GraficoDona {...props} />;
    case "columnas":
      return <GraficoColumnasItems {...props} />;
    case "tabla":
      return <TablaItems {...props} />;
    default:
      return <GraficoBarras {...props} />;
  }
}

/** Por qué una tarjeta no tiene nada que mostrar, o null. Los tickets no dependen de los chats de ventas. */
function sinDatos(dato: TipoTarjeta["dato"], datos: Performance): string | null {
  if (!esDeSoporte(dato)) return datos.datos === "sin_datos" ? "No hay datos de este período: empezamos a medir con el primer chat." : null;
  if (!datos.soporte) return "Prendé Soporte en Tus asistentes para ver los tickets.";
  if (dato === "preguntasSoporte") return datos.soporte.preguntas.chats === 0 ? "Todavía no hay chats de Soporte en este período." : null;
  return datos.soporte.datos === "sin_datos" ? "Todavía no hay tickets en este período." : null;
}

/** El contenido de una tarjeta: título, período y gráfico. La usan el panel y la vista previa del editor. */
export function ContenidoTarjeta({ tarjeta, contexto }: Readonly<{ tarjeta: TipoTarjeta; contexto: ContextoPanel }>) {
  const dato = DATOS[tarjeta.dato];
  const resuelto = resolverTarjeta(tarjeta, contexto);
  const usaComparacion = resuelto.comparacion !== null && dato.forma !== "calor";
  const principal = usePerformance({ ...resuelto.rango, moneda: contexto.moneda, zona: contexto.zona });
  const comparacion = usePerformance(usaComparacion && resuelto.comparacion ? { ...resuelto.comparacion, moneda: contexto.moneda, zona: contexto.zona } : null);
  const hoy = claveDia(new Date());
  const incluyeHoy = resuelto.rango.hasta >= hoy;
  const unDia = resuelto.rango.desde === resuelto.rango.hasta;
  const titulo = dato.nombre;

  const datos = principal.datos;
  const sinDatosAntes = comparacion.datos !== null && sinDatos(tarjeta.dato, comparacion.datos) !== null;
  const actual = datos ? valoresDe(tarjeta.dato, datos, resuelto.hastaHora) : null;
  const antes = usaComparacion && comparacion.datos && !sinDatosAntes ? valoresDe(tarjeta.dato, comparacion.datos, resuelto.hastaHora) : null;
  const periodo = unDia && incluyeHoy ? "Hoy" : textoRango(resuelto.rango);
  let aviso: string | null = null;
  if (principal.error) aviso = principal.error;
  else if (!datos || !actual) aviso = "Cargando…";
  else aviso = sinDatos(tarjeta.dato, datos);

  return (
    <>
      <div className="flex flex-col gap-1">
        <h2 className="font-display text-[16px] leading-tight font-bold text-ink">{dato.nombre}</h2>
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12.5px] text-ink-secondary">
          {incluyeHoy && unDia && (
            <span className="inline-flex items-center gap-1 rounded-full bg-success-subtle px-2 py-px font-bold text-success-text">
              <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-success motion-reduce:animate-none" />{" "}
              En vivo
            </span>
          )}
          <span>{periodo}</span>
        </p>
        {usaComparacion && resuelto.comparacionTexto && resuelto.comparacion && (
          <p className="text-[12px] text-muted">
            Contra {resuelto.comparacionTexto} ({textoRango(resuelto.comparacion)})
          </p>
        )}
      </div>
      {aviso && <Aviso>{aviso}</Aviso>}
      {!aviso && datos && actual && (
        <>
          {actual.forma === "serie" && tarjeta.grafico !== "numero" && (
            <Leyenda actual={periodo} antes={antes && resuelto.comparacion ? textoRango(resuelto.comparacion) : null} />
          )}
          <Grafico
            tarjeta={tarjeta}
            titulo={`${titulo}, ${periodo}`}
            actual={actual}
            antes={antes}
            datos={datos}
            contraTexto={resuelto.comparacionTexto}
            moneda={contexto.moneda}
          />
          {usaComparacion && sinDatosAntes && resuelto.comparacion && (
            <p className="text-xs text-muted">No hay datos del {textoRango(resuelto.comparacion)} para comparar.</p>
          )}
        </>
      )}
      <p className="sr-only">{dato.descripcion}</p>
    </>
  );
}

export type ControlesEdicion = {
  primera: boolean;
  ultima: boolean;
  onMover: (paso: -1 | 1) => void;
  onEditar: () => void;
  onQuitar: () => void;
  onArrastrar: (e: DragEvent<HTMLElement>) => void;
  onSoltar: (e: DragEvent<HTMLElement>) => void;
};

function BotonIcono({ etiqueta, onClick, disabled, peligro, children }: Readonly<{ etiqueta: string; onClick: () => void; disabled?: boolean; peligro?: boolean; children: ReactNode }>) {
  return (
    <button
      type="button"
      aria-label={etiqueta}
      title={etiqueta}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "grid size-9 cursor-pointer place-items-center rounded-sm border border-line bg-card disabled:cursor-default disabled:opacity-40",
        peligro ? "text-danger-text hover:bg-danger-subtle" : "text-ink-secondary hover:bg-sunken hover:text-ink",
      )}
    >
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
    </button>
  );
}

/** Una tarjeta del panel. En modo edición se arrastra, se mueve con botones, se edita y se quita. */
export function Tarjeta({
  tarjeta,
  contexto,
  edicion,
}: Readonly<{ tarjeta: TipoTarjeta; contexto: ContextoPanel; edicion: ControlesEdicion | null }>) {
  const nombre = DATOS[tarjeta.dato].nombre;
  return (
    <section
      aria-label={nombre}
      draggable={edicion !== null}
      onDragStart={edicion?.onArrastrar}
      onDragOver={edicion ? (e) => e.preventDefault() : undefined}
      onDrop={edicion?.onSoltar}
      className={cn(
        "relative col-span-1 flex min-w-0 flex-col gap-3 rounded-lg bg-card p-5 shadow-sm",
        COLUMNAS[tarjeta.tamano],
        edicion ? "cursor-grab border-2 border-dashed border-primary" : "border border-line",
      )}
    >
      {edicion && (
        <div className="-mt-1 flex flex-wrap items-center justify-end gap-1.5">
          <BotonIcono etiqueta={`Mover antes: ${nombre}`} onClick={() => edicion.onMover(-1)} disabled={edicion.primera}>
            <path d="m15 18-6-6 6-6" />
          </BotonIcono>
          <BotonIcono etiqueta={`Mover después: ${nombre}`} onClick={() => edicion.onMover(1)} disabled={edicion.ultima}>
            <path d="m9 18 6-6-6-6" />
          </BotonIcono>
          <BotonIcono etiqueta={`Cambiar: ${nombre}`} onClick={edicion.onEditar}>
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
          </BotonIcono>
          <BotonIcono etiqueta={`Quitar: ${nombre}`} onClick={edicion.onQuitar} peligro>
            <path d="M3 6h18" />
            <path d="M8 6V4h8v2" />
            <path d="M19 6l-1 14H6L5 6" />
          </BotonIcono>
        </div>
      )}
      <ContenidoTarjeta tarjeta={tarjeta} contexto={contexto} />
    </section>
  );
}
