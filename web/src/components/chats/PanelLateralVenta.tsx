"use client";

import { useEffect, useRef, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { EtiquetaTemperatura } from "@/components/chats/ListaChats";
import type { Temperatura } from "@/lib/chats";

const FOCUSABLES =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

function Cabecera({
  onClick,
  etiqueta,
  ref,
  children,
}: Readonly<{ onClick: () => void; etiqueta: string; ref?: Ref<HTMLButtonElement>; children: ReactNode }>) {
  return (
    <div className="flex min-h-[60px] flex-none items-center justify-between gap-2 pr-2 pl-[18px]">
      <h2 className="font-display text-[17px] font-bold text-ink">Datos de la venta</h2>
      <button
        ref={ref}
        type="button"
        onClick={onClick}
        aria-label={etiqueta}
        title={etiqueta}
        className="grid size-11 flex-none cursor-pointer place-items-center rounded-sm text-ink-secondary hover:bg-sunken"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          {children}
        </svg>
      </button>
    </div>
  );
}

const CUERPO = "flex min-h-0 flex-1 flex-col overflow-y-auto px-[18px] pb-[max(16px,env(safe-area-inset-bottom))]";

/**
 * Los datos de la venta en la tercera columna, al costado de la conversación
 * (desde `xl`). Se pueden esconder: la conversación ocupa su lugar y arriba
 * del chat queda la tira con lo principal, que los vuelve a mostrar.
 */
export function PanelLateralVenta({
  botonRef,
  onContraer,
  children,
}: Readonly<{ botonRef: Ref<HTMLButtonElement>; onContraer: () => void; children: ReactNode }>) {
  return (
    <aside
      aria-label="Datos de la venta"
      data-tutorial="estado-trato"
      className="flex min-h-0 w-75 flex-none flex-col border-l border-line bg-card 2xl:w-95"
    >
      <Cabecera ref={botonRef} onClick={onContraer} etiqueta="Contraer datos de la venta">
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <path d="M15 3v18" />
        <path d="m8 9 3 3-3 3" />
      </Cabecera>
      <div className={CUERPO}>{children}</div>
    </aside>
  );
}

/**
 * Los mismos datos cuando no hay lugar para la tercera columna: una hoja que
 * sube desde abajo en el celular y un panel a la derecha en la tableta.
 */
export function HojaVenta({ onCerrar, children }: Readonly<{ onCerrar: () => void; children: ReactNode }>) {
  const hoja = useRef<HTMLDivElement>(null);

  // El foco entra en la hoja y, al cerrarla, vuelve a lo que la abrió.
  useEffect(() => {
    const previo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    hoja.current?.querySelector<HTMLElement>(FOCUSABLES)?.focus();
    return () => previo?.focus();
  }, []);

  const teclado = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onCerrar();
      return;
    }
    if (e.key !== "Tab" || !hoja.current) return;
    const focos = [...hoja.current.querySelectorAll<HTMLElement>(FOCUSABLES)].filter((el) => el.offsetParent !== null);
    const primero = focos[0];
    const ultimo = focos.at(-1);
    if (e.shiftKey && document.activeElement === primero) {
      e.preventDefault();
      ultimo?.focus();
    } else if (!e.shiftKey && document.activeElement === ultimo) {
      e.preventDefault();
      primero?.focus();
    }
  };

  return (
    // Por debajo de los avisos (z-40): copiar el mensaje sugerido avisa con la hoja abierta.
    <div className="fixed inset-0 z-30">
      <button
        type="button"
        tabIndex={-1}
        aria-hidden
        onClick={onCerrar}
        className="absolute inset-0 cursor-default bg-[rgba(26,25,23,0.45)]"
      />
      <div
        ref={hoja}
        role="dialog"
        aria-modal="true"
        aria-label="Datos de la venta"
        onKeyDown={teclado}
        className="absolute inset-x-0 bottom-0 flex max-h-[88dvh] animate-[trato-entrar_200ms_var(--motion-easing-out)] flex-col rounded-t-lg bg-card shadow-lg motion-reduce:animate-none md:top-0 md:left-auto md:max-h-none md:w-85 md:rounded-none"
      >
        <Cabecera onClick={onCerrar} etiqueta="Cerrar datos de la venta">
          <path d="M18 6 6 18M6 6l12 12" />
        </Cabecera>
        <div className={CUERPO}>{children}</div>
      </div>
    </div>
  );
}

/** Lo principal de la venta en una línea, arriba del chat, cuando los datos no están a la vista. */
export function TiraVenta({
  temperatura,
  probabilidad,
  texto,
  botonRef,
  onAbrir,
}: Readonly<{
  temperatura: Temperatura | null;
  probabilidad: number | null;
  /** Etapa y producto. */
  texto: string;
  botonRef: Ref<HTMLButtonElement>;
  onAbrir: () => void;
}>) {
  return (
    <button
      ref={botonRef}
      type="button"
      data-tutorial="estado-trato"
      onClick={onAbrir}
      className="flex min-h-11 w-full cursor-pointer items-center gap-2 border-t border-sunken pr-3 pl-4 text-left text-[13px] hover:bg-page"
    >
      {temperatura && <EtiquetaTemperatura temperatura={temperatura} probabilidad={probabilidad} />}
      <span className="min-w-0 flex-1 truncate font-semibold text-ink-secondary">{texto}</span>
      <span aria-hidden className="flex-none font-bold text-link">
        Datos
      </span>
      <span className="sr-only">Mostrar datos de la venta</span>
    </button>
  );
}
