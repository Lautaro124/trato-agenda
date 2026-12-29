"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { apiFetch } from "@/lib/api";

type Grupo = "ventas" | "clientes" | "negocio";

/** Espejo de `PreferenciasDeEmail` en la API. */
type Preferencias = Record<Grupo, boolean> & { disponible: boolean; destino: string | null };

/** Qué aviso entra en cada grupo lo decide la API (AVISOS_POR_EMAIL en notificaciones/avisos.ts). */
const GRUPOS: { id: Grupo; titulo: string; ayuda: string }[] = [
  { id: "ventas", titulo: "Ventas", ayuda: "Pagos aprobados y pedidos para cobrar." },
  {
    id: "clientes",
    titulo: "Clientes que te esperan",
    ayuda: "Consultas que el asistente te pasa y mensajes que no se entregaron.",
  },
  {
    id: "negocio",
    titulo: "Stock y cuenta",
    ayuda: "Productos que se agotan, Mercado Pago desconectado y chats del plan.",
  },
];

/** Qué avisos de la campanita llegan también por email. Cada interruptor se guarda solo. */
export function SeccionNotificaciones({ puedeSumarEmail }: Readonly<{ puedeSumarEmail: boolean }>) {
  // undefined = cargando; null = no se pudo cargar.
  const [preferencias, setPreferencias] = useState<Preferencias | null | undefined>(undefined);
  const [aviso, setAviso] = useState<{ texto: string; ok: boolean } | null>(null);
  // De a un guardado por vez: dos toques seguidos llegan a la API en orden.
  const cola = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    apiFetch("/notificaciones/email")
      .then((res) => (res.ok ? (res.json() as Promise<Preferencias>) : null))
      .then(setPreferencias)
      .catch(() => setPreferencias(null));
  }, []);

  const cambiar = (id: Grupo, prendido: boolean) => {
    const poner = (valor: boolean) => setPreferencias((actual) => actual && { ...actual, [id]: valor });
    poner(prendido);
    setAviso(null);
    cola.current = cola.current
      .then(() =>
        apiFetch("/notificaciones/email", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ [id]: prendido }),
        }),
      )
      .then((res) => {
        if (!res.ok) throw new Error("no se pudo guardar");
        setAviso({ texto: "Guardado", ok: true });
      })
      .catch(() => {
        poner(!prendido);
        setAviso({ texto: "No pudimos guardar el cambio. Probá de nuevo.", ok: false });
      });
  };

  const destino = preferencias?.destino ?? null;

  return (
    <section
      id="notificaciones"
      aria-label="Avisos por email"
      className="scroll-mt-20 rounded-lg border border-line bg-card p-5"
    >
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="font-display text-[15px] font-bold text-ink">Avisos por email</h2>
        <p role="status" className={cn("text-[13px] font-semibold", aviso?.ok ? "text-success-text" : "text-danger-text")}>
          {aviso?.texto}
        </p>
      </div>
      {preferencias === undefined && <p className="text-[13px] text-muted">Cargando…</p>}
      {preferencias === null && (
        <p className="text-[13px] text-danger-text">No pudimos cargar tus notificaciones. Recargá la página.</p>
      )}
      {preferencias && !preferencias.disponible && (
        <p className="text-[13.5px] leading-[1.6] text-ink-secondary">
          Por ahora no podemos mandar emails. Todos los avisos quedan en la campanita.
        </p>
      )}
      {preferencias?.disponible && (
        <>
          {destino ? (
            <p className="text-[13.5px] leading-[1.6] text-ink-secondary">
              Todos los avisos quedan en la campanita. Elegí cuáles querés recibir también en{" "}
              <strong className="font-semibold break-words text-ink">{destino}</strong>.
            </p>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 rounded-md bg-warning-subtle px-3.5 py-2 text-[13.5px] leading-[1.5] text-warning-text">
              <p className="flex-[1_1_260px] py-1">
                Todavía no tenemos un email tuyo, así que por ahora los avisos quedan sólo en la campanita.
              </p>
              {puedeSumarEmail && (
                <a
                  href="#email-recuperacion"
                  className="inline-flex min-h-11 items-center font-semibold text-warning-text underline"
                >
                  Sumar un email
                </a>
              )}
            </div>
          )}
          <div className="mt-2 divide-y divide-line">
            {GRUPOS.map(({ id, titulo, ayuda }) => (
              <label key={id} className={cn("flex items-center gap-4 py-3", destino && "cursor-pointer")}>
                <span className="flex flex-1 flex-col gap-0.5">
                  <span id={`aviso-${id}`} className="text-[14px] font-semibold text-ink">
                    {titulo}
                  </span>
                  <span id={`aviso-${id}-ayuda`} className="text-[13px] leading-[1.5] text-ink-secondary">
                    {ayuda}
                  </span>
                </span>
                {/* El mismo interruptor que FilaInterruptor, que trae su propio recuadro y no se puede desactivar. */}
                <input
                  type="checkbox"
                  role="switch"
                  checked={destino !== null && preferencias[id]}
                  disabled={destino === null}
                  onChange={(e) => cambiar(id, e.target.checked)}
                  aria-labelledby={`aviso-${id}`}
                  aria-describedby={`aviso-${id}-ayuda`}
                  className="relative h-7 w-12 flex-none cursor-pointer appearance-none rounded-full bg-line-strong transition-colors before:absolute before:top-[3px] before:left-[3px] before:size-[22px] before:rounded-full before:bg-card before:shadow-sm before:transition-[left] checked:bg-primary checked:before:left-[23px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-semantic-border-focus)] disabled:cursor-not-allowed disabled:opacity-50"
                />
              </label>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
