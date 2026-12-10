"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { Contacto } from "@/components/ayuda/Contacto";
import { guiasPara, nombreDeTema, normalizar, temasPara, textoDe, type ClaveTema } from "@/lib/ayuda";
import { cn } from "@/lib/cn";
import { useRequireSession, type Usuario } from "@/lib/session";

/** Cuántas guías se ven sin buscar ni elegir un tema. */
const DESTACADAS = 6;

function Cargando() {
  return (
    <main className="grid min-h-dvh place-items-center bg-page">
      <p className="text-sm text-muted">Cargando la ayuda…</p>
    </main>
  );
}

export default function AyudaPage() {
  const { user, status } = useRequireSession();
  if (status !== "authenticated" || !user) return <Cargando />;
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader active="ayuda" user={user} />
      <CentroDeAyuda user={user} />
    </div>
  );
}

/**
 * Guías cortas sobre cómo usar Trato, filtradas por tipo de asistente,
 * forma de vincular WhatsApp y lo que el rol de la persona puede abrir.
 */
function CentroDeAyuda({ user }: Readonly<{ user: Usuario }>) {
  const idBuscar = useId();
  const [busqueda, setBusqueda] = useState("");
  const [tema, setTema] = useState<ClaveTema | null>(null);

  const guias = useMemo(() => guiasPara(user), [user]);
  const temas = useMemo(() => temasPara(user, guias), [user, guias]);
  const textos = useMemo(() => new Map(guias.map((g) => [g.slug, textoDe(g)])), [guias]);

  const termino = normalizar(busqueda.trim());
  const filtrando = termino !== "" || tema !== null;
  const encontradas = guias.filter(
    (g) => (!tema || g.tema === tema) && (!termino || (textos.get(g.slug) ?? "").includes(termino)),
  );
  const visibles = filtrando ? encontradas : encontradas.slice(0, DESTACADAS);
  const tituloLista = termino ? "Resultados de la búsqueda" : tema ? nombreDeTema(tema) : "Para empezar";

  return (
    <main className="flex-1 bg-page p-5 md:pb-8">
      <div className="mx-auto flex max-w-[960px] flex-col gap-7">
        <header className="flex flex-col gap-3">
          <div>
            <h1 className="mb-1 font-display text-[27px] leading-[1.15] font-bold tracking-[-0.025em] text-ink">
              Centro de ayuda
            </h1>
            <p className="max-w-[600px] text-sm leading-[1.6] text-ink-secondary">
              Guías cortas para sacarle el jugo a Trato: cómo configurar a tu asistente, atender tus chats y entender
              tus resultados.
            </p>
          </div>
          <div className="relative max-w-[600px]">
            <label htmlFor={idBuscar} className="sr-only">
              Buscar en la ayuda
            </label>
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              id={idBuscar}
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscá, por ejemplo: horario de atención"
              className="h-12 w-full rounded-md border border-line-strong bg-card pr-4 pl-11 text-[15px] text-ink placeholder:text-muted focus:border-primary focus:outline-none"
            />
          </div>
        </header>

        <section aria-labelledby="titulo-temas" className="flex flex-col gap-3">
          <h2 id="titulo-temas" className="font-display text-lg font-bold text-ink">
            Temas
          </h2>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3">
            {temas.map((t) => {
              const activo = tema === t.clave;
              return (
                <li key={t.clave} className="flex">
                  <button
                    type="button"
                    aria-pressed={activo}
                    onClick={() => setTema(activo ? null : t.clave)}
                    className={cn(
                      "flex w-full cursor-pointer flex-col items-start gap-1.5 rounded-lg border p-4 text-left transition-colors",
                      activo ? "border-primary bg-primary-subtle" : "border-line bg-card hover:bg-sunken",
                    )}
                  >
                    <span className="font-display text-[15.5px] font-bold text-ink">{t.nombre}</span>
                    <span className="text-[13.5px] leading-[1.5] text-ink-secondary">{t.detalle}</span>
                    <span className="mt-auto pt-1 text-xs text-muted">
                      {t.cantidad === 1 ? "1 guía" : `${t.cantidad} guías`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="titulo-guias" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="titulo-guias" className="font-display text-lg font-bold text-ink">
              {tituloLista}
            </h2>
            {filtrando ? (
              <button
                type="button"
                onClick={() => {
                  setBusqueda("");
                  setTema(null);
                }}
                className="cursor-pointer px-1 py-2 text-[13.5px] font-semibold text-link hover:underline"
              >
                Ver todas
              </button>
            ) : null}
          </div>
          <div aria-live="polite" className="overflow-hidden rounded-lg border border-line bg-card">
            {visibles.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-ink-secondary">
                No encontramos guías con esa búsqueda. Probá con otras palabras o escribinos.
              </p>
            ) : (
              <ul>
                {visibles.map((g) => (
                  <li key={g.slug} className="border-b border-line last:border-b-0">
                    <Link href={`/ayuda/${g.slug}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-page">
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="text-[15px] font-semibold text-ink">{g.titulo}</span>
                        <span className="text-[13px] text-muted">
                          {nombreDeTema(g.tema)} · {g.minutos} min de lectura
                        </span>
                      </span>
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        aria-hidden
                        className="flex-none text-muted"
                      >
                        <path d="m9 6 6 6-6 6" />
                      </svg>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <Contacto />
      </div>
    </main>
  );
}
