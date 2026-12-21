"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { nombreDeZona, textoVuelve, type EstadoAsistente } from "@/lib/horario-atencion";

/** Lo dispara /cuenta al guardar el horario, para que el header no espere al próximo minuto. */
export const EVENTO_HORARIO_GUARDADO = "trato:horario-atencion";

/** El horario abre y cierra solo: el estado se vuelve a pedir cada minuto. */
const CADA_MS = 60_000;

/**
 * Si el asistente está contestando ahora por WhatsApp (LAU-29): prendido,
 * en pausa, fuera de horario, con el plan vencido o sin WhatsApp vinculado.
 * `recargar` lo vuelve a pedir sin esperar al minuto.
 */
export function useEstadoAsistente(): { estado: EstadoAsistente | null; recargar: () => void } {
  const [estado, setEstado] = useState<EstadoAsistente | null>(null);
  const ctrl = useRef<AbortController | null>(null);

  const recargar = useCallback(() => {
    // Sólo cuenta la última respuesta: una vieja no pisa a la que trajo el cambio.
    ctrl.current?.abort();
    const actual = new AbortController();
    ctrl.current = actual;
    apiFetch("/asistente/estado", { signal: actual.signal })
      .then((res) => (res.ok ? (res.json() as Promise<EstadoAsistente>) : null))
      .then((data) => data && setEstado(data))
      .catch(() => {});
  }, []);

  useEffect(() => {
    recargar();
    const intervalo = window.setInterval(() => {
      if (document.visibilityState === "visible") recargar();
    }, CADA_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") recargar();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(EVENTO_HORARIO_GUARDADO, recargar);

    return () => {
      ctrl.current?.abort();
      window.clearInterval(intervalo);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(EVENTO_HORARIO_GUARDADO, recargar);
    };
  }, [recargar]);

  return { estado, recargar };
}

type Tono = "ok" | "espera" | "apagado" | "problema";

/** "Asistente contestando, hasta las 18:00": el estado con su detalle, si lo tiene. */
function conDetalle(base: string, detalle: string | null): string {
  return detalle ? `${base}, ${detalle}` : base;
}

/** Lo visible, lo que lee el lector de pantalla y el color del punto. */
function textos(estado: EstadoAsistente, pausado: boolean): { corto: string; detalle: string | null; nombre: string; tono: Tono } {
  if (estado.motivo === "suscripcion_vencida") {
    return { corto: "Plan vencido", detalle: "asistente pausado", nombre: "Asistente pausado, plan vencido", tono: "problema" };
  }
  if (pausado) return { corto: "Pausado", detalle: null, nombre: "Asistente pausado", tono: "apagado" };
  if (estado.motivo === "fuera_de_horario") {
    const detalle = estado.vuelve ? `vuelve ${textoVuelve(estado.vuelve)}` : null;
    return {
      corto: "Fuera de horario",
      detalle,
      nombre: conDetalle("Asistente fuera de horario", detalle),
      tono: "espera",
    };
  }
  const detalle = estado.hasta ? `hasta las ${estado.hasta}` : null;
  return { corto: "Contestando", detalle, nombre: conDetalle("Asistente contestando", detalle), tono: "ok" };
}

const PUNTO: Record<Tono, string> = {
  ok: "bg-success",
  espera: "bg-warning",
  apagado: "bg-line-strong",
  problema: "bg-danger",
};

const TEXTO: Record<Tono, string> = {
  ok: "text-success-text",
  espera: "text-ink-secondary",
  apagado: "text-ink-secondary",
  problema: "text-danger-text",
};

function IconoWhatsapp({ className }: Readonly<{ className?: string }>) {
  return (
    <svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
    </svg>
  );
}

type Props = Readonly<{
  estado: EstadoAsistente;
  /** Pausar es del dueño (la API también lo exige): un miembro ve el estado sin interruptor. */
  puedePausar: boolean;
  /** Al admin no se le reclama WhatsApp. */
  esAdmin: boolean;
  onCambio: () => void;
}>;

/**
 * El estado del asistente en el header: WhatsApp, si contesta ahora y el
 * interruptor para pausarlo o prenderlo de un toque. En el celular quedan el
 * ícono con su punto de color y el interruptor; el texto va en el nombre
 * accesible y el title.
 */
export function PastillaEstadoAsistente({ estado, puedePausar, esAdmin, onCambio }: Props) {
  // Lo que eligió el dueño se ve al instante; si la API lo rechaza, vuelve atrás.
  const [pausaElegida, setPausaElegida] = useState<boolean | null>(null);
  const [guardando, setGuardando] = useState(false);
  const pausado = pausaElegida ?? estado.pausado;

  if (estado.motivo === "sin_whatsapp") {
    if (esAdmin) return null;
    if (!puedePausar) {
      return (
        <span className="inline-flex h-10 items-center rounded-full bg-warning-subtle px-3.5 text-[13px] font-semibold whitespace-nowrap text-warning-text">
          Sin WhatsApp
        </span>
      );
    }
    return (
      <Link
        href="/vincular"
        aria-label="Conectar WhatsApp"
        className="inline-flex h-10 items-center gap-2 rounded-full bg-warning-subtle px-3.5 text-[13px] font-semibold whitespace-nowrap text-warning-text hover:brightness-95"
      >
        <IconoWhatsapp className="max-sm:hidden" />
        <span className="sm:hidden">Conectar</span>
        <span className="max-sm:hidden">Conectar WhatsApp</span>
      </Link>
    );
  }

  const { corto, detalle, nombre, tono } = textos(estado, pausado);
  const completo = `${nombre} (hora de ${nombreDeZona(estado.zona)})`;
  const vencido = estado.motivo === "suscripcion_vencida";
  const conInterruptor = puedePausar && !vencido;

  const alternar = () => {
    const nueva = !pausado;
    setPausaElegida(nueva);
    setGuardando(true);
    apiFetch("/whatsapp/automatizacion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pausada: nueva }),
    })
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
      })
      .catch(() => setPausaElegida(null))
      .finally(() => {
        setGuardando(false);
        onCambio();
      });
  };

  // Llega el estado nuevo de la API: manda sobre lo elegido.
  if (pausaElegida !== null && !guardando && pausaElegida === estado.pausado) setPausaElegida(null);

  const contenido = (
    <>
      <span className={cn("relative inline-flex flex-none", TEXTO[tono])}>
        <IconoWhatsapp />
        <span className={cn("absolute -right-0.5 -bottom-px size-2.5 rounded-full border-2 border-card", PUNTO[tono])} />
      </span>
      <span aria-hidden className="h-5 w-px bg-line max-sm:hidden" />
      <output aria-label={completo} title={`Hora de ${nombreDeZona(estado.zona)}`} className="flex items-baseline gap-1.5 whitespace-nowrap max-sm:-ml-2.5">
        <span aria-hidden className={cn("text-[13px] font-semibold max-sm:sr-only", TEXTO[tono])}>
          {corto}
        </span>
        {/* Con poco ancho no entra: el detalle queda para el nombre accesible y el title. */}
        {detalle && (
          <span aria-hidden className="hidden text-xs text-ink-secondary xl:inline">
            {detalle}
          </span>
        )}
      </output>
    </>
  );

  if (vencido) {
    return (
      <Link
        href="/plan"
        className="inline-flex h-10 items-center gap-2.5 rounded-full border border-line bg-card pr-3.5 pl-3 hover:bg-sunken"
      >
        {contenido}
      </Link>
    );
  }

  return (
    <div className={cn("inline-flex h-10 items-center gap-2.5 rounded-full border border-line bg-card pl-3", conInterruptor ? "pr-1.5" : "pr-3.5")}>
      {contenido}
      {conInterruptor && (
        <button
          type="button"
          role="switch"
          aria-checked={!pausado}
          aria-label="Asistente prendido"
          title={pausado ? "Prender el asistente" : "Pausar el asistente"}
          onClick={alternar}
          disabled={guardando}
          className={cn(
            "relative h-7 w-11 flex-none cursor-pointer rounded-full transition-colors disabled:cursor-wait",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-semantic-border-focus)]",
            pausado ? "bg-line-strong" : "bg-success",
          )}
        >
          <span
            className={cn(
              "absolute top-[3px] left-[3px] size-[22px] rounded-full bg-card shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none",
              !pausado && "translate-x-4",
            )}
          />
        </button>
      )}
    </div>
  );
}
