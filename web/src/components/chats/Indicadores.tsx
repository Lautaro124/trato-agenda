import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import type { IndicadoresChats } from "@/lib/chats";
import { vendeServicios } from "@/lib/rubro";
import { useSession } from "@/lib/session";

export type AtajoIndicador = "nuevos" | "intervenciones" | "convertidos";

function porcentaje(parte: number, total: number): string {
  // Sin chats nuevos no hay tasa: "sin datos" no es 0 %.
  return total > 0 ? `${Math.round((parte / total) * 100)} %` : "–";
}

/**
 * Los indicadores rápidos de Inicio. Cada uno es un atajo: filtra la lista de
 * chats a lo que cuenta. El de conversión filtra sólo si se prendió en la
 * configuración de etiquetas; si no, es un dato y nada más. En el celular van
 * compactos arriba de la lista; con columnas, en grande donde se abre el chat.
 */
export function Indicadores({
  indicadores,
  teEsperan,
  activo,
  onElegir,
  convertidosFiltra,
  compactos,
}: Readonly<{
  compactos: boolean;
  indicadores: IndicadoresChats | null;
  /** Chats que atendés vos y esperan respuesta, de la lista. */
  teEsperan: number;
  activo: AtajoIndicador | null;
  onElegir: (atajo: AtajoIndicador) => void;
  convertidosFiltra: boolean;
}>) {
  const i = indicadores;
  // En una cuenta de servicios el cliente no compra: contrata.
  const servicios = vendeServicios(useSession().user);
  const periodo = i ? `en los últimos ${i.dias} días` : "";
  return (
    <section aria-label="Indicadores rápidos" data-tutorial="indicadores" className={cn(
        "grid",
        // "intervenciones" es la palabra más larga: su columna es un poco más ancha para que entre a 360 px.
        compactos
          ? "grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1fr)] gap-1 px-4 pt-0.5 pb-2"
          : "w-full max-w-[460px] grid-cols-3 gap-2",
      )}>
      <Atajo
        compacto={compactos}
        activo={activo === "nuevos"}
        onClick={() => onElegir("nuevos")}
        valor={i?.nuevos ?? "–"}
        label="chats nuevos"
        titulo={`Chats que te escribieron por primera vez ${periodo}`}
      />
      <Atajo
        compacto={compactos}
        activo={activo === "intervenciones"}
        onClick={() => onElegir("intervenciones")}
        valor={i?.intervenciones ?? "–"}
        label="intervenciones"
        titulo={`Chats en los que tomaste el control ${periodo}`}
        extra={
          teEsperan > 0 && (
            <span className="order-2 text-[11.5px] font-bold whitespace-nowrap text-danger-text">
              {teEsperan} te {teEsperan === 1 ? "espera" : "esperan"}
            </span>
          )
        }
      />
      <Atajo
        compacto={compactos}
        activo={activo === "convertidos"}
        onClick={convertidosFiltra ? () => onElegir("convertidos") : undefined}
        valor={i ? porcentaje(i.convertidos, i.nuevos) : "–"}
        label={i?.conversionA === "turno" ? "chat a turno" : servicios ? "contrataron" : "chat a venta"}
        titulo={
          i
            ? `${i.convertidos} de ${i.nuevos} chats nuevos ${periodo} ${i.conversionA === "turno" ? "sacaron un turno" : servicios ? "contrataron" : "pagaron"}`
            : ""
        }
      />
    </section>
  );
}

function Atajo({
  compacto,
  activo,
  onClick,
  valor,
  label,
  titulo,
  extra,
}: Readonly<{
  compacto: boolean;
  activo: boolean;
  /** Sin acción, se muestra como dato y no como botón. */
  onClick?: () => void;
  valor: ReactNode;
  label: string;
  titulo: string;
  extra?: ReactNode;
}>) {
  const contenido = (
    <>
      <span className={cn("order-1 font-display font-bold whitespace-nowrap text-ink", compacto ? "text-[17px]" : "text-[26px]")}>{valor}</span>
      {/* Se lee "3 intervenciones, 2 te esperan" aunque a la vista el aviso vaya al lado del número. */}
      <span className="order-3 w-full truncate text-xs font-semibold text-ink-secondary">{label}</span>
      {extra}
      <span className="sr-only">. {titulo}</span>
    </>
  );
  const base = cn(
    "flex min-w-0 flex-wrap content-center items-baseline gap-x-1.5 rounded-md",
    compacto ? "min-h-[52px] px-2.5 py-1.5 text-left" : "min-h-[92px] justify-center gap-y-1 px-2 py-1.5 text-center",
  );
  if (!onClick) {
    return (
      <span title={titulo} className={cn(base, compacto && "bg-page")}>
        {contenido}
      </span>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={activo}
      title={titulo}
      onClick={onClick}
      className={cn(base, "cursor-pointer hover:bg-sunken", activo ? "bg-sunken" : compacto && "bg-page")}
    >
      {contenido}
    </button>
  );
}
