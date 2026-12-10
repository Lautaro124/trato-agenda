"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo } from "react";
import { AppHeader } from "@/components/AppHeader";
import { Contacto } from "@/components/ayuda/Contacto";
import { guiasPara, nombreDeTema, type Bloque, type Guia } from "@/lib/ayuda";
import { useRequireSession, type Usuario } from "@/lib/session";

function Cargando() {
  return (
    <main className="grid min-h-dvh place-items-center bg-page">
      <p className="text-sm text-muted">Cargando la guía…</p>
    </main>
  );
}

export default function GuiaPage() {
  const { user, status } = useRequireSession();
  if (status !== "authenticated" || !user) return <Cargando />;
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader active="ayuda" user={user} />
      <VistaGuia user={user} />
    </div>
  );
}

function Volver() {
  return (
    <Link
      href="/ayuda"
      className="inline-flex min-h-11 items-center gap-1.5 self-start text-[13.5px] font-semibold text-link hover:underline"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden>
        <path d="m15 6-6 6 6 6" />
      </svg>
      Centro de ayuda
    </Link>
  );
}

/** Una guía sólo se muestra si le corresponde a esta persona: la misma regla que el listado. */
function VistaGuia({ user }: Readonly<{ user: Usuario }>) {
  const { guia: slug } = useParams<{ guia: string }>();
  const guias = useMemo(() => guiasPara(user), [user]);
  const guia = guias.find((g) => g.slug === slug);

  if (!guia) {
    return (
      <main className="flex-1 bg-page p-5 md:pb-8">
        <div className="mx-auto flex max-w-[720px] flex-col gap-4">
          <Volver />
          <h1 className="font-display text-[24px] font-bold text-ink">No encontramos esta guía</h1>
          <p className="text-sm leading-[1.6] text-ink-secondary">
            Puede que se haya movido o que no aplique a tu cuenta. Buscala en el centro de ayuda.
          </p>
        </div>
      </main>
    );
  }

  const relacionadas = guias.filter((g) => g.tema === guia.tema && g.slug !== guia.slug).slice(0, 4);

  return (
    <main className="flex-1 bg-page p-5 md:pb-8">
      <div className="mx-auto flex max-w-[960px] flex-wrap items-start gap-x-10 gap-y-6">
        <article className="flex min-w-0 flex-[999_1_480px] flex-col gap-5">
          <nav aria-label="Ruta" className="flex flex-wrap items-center gap-2 text-[13.5px] text-ink-secondary">
            <Volver />
            <span aria-hidden>/</span>
            <span>{nombreDeTema(guia.tema)}</span>
          </nav>
          <header className="flex flex-col gap-2">
            <h1 className="font-display text-[27px] leading-[1.2] font-bold tracking-[-0.025em] text-ink">{guia.titulo}</h1>
            <p className="text-[13px] text-muted">{guia.minutos} min de lectura</p>
          </header>
          <p className="text-[16px] leading-[1.6] text-ink">{guia.resumen}</p>
          {guia.bloques.map((b, i) => (
            <BloqueGuia key={i} bloque={b} />
          ))}
        </article>

        <aside className="flex flex-[1_1_240px] flex-col gap-4">
          {relacionadas.length > 0 ? <Relacionadas guias={relacionadas} /> : null}
        </aside>

        <div className="w-full">
          <Contacto />
        </div>
      </div>
    </main>
  );
}

function BloqueGuia({ bloque }: Readonly<{ bloque: Bloque }>) {
  switch (bloque.tipo) {
    case "parrafo":
      return <p className="text-[15px] leading-[1.65] text-ink">{bloque.texto}</p>;
    case "subtitulo":
      return <h2 className="mt-1 font-display text-[18px] font-bold text-ink">{bloque.texto}</h2>;
    case "lista":
      return (
        <ul className="flex list-disc flex-col gap-2 pl-5 text-[15px] leading-[1.6] text-ink marker:text-muted">
          {bloque.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      );
    case "pasos":
      return (
        <ol className="flex flex-col gap-3.5 rounded-lg border border-line bg-card p-5">
          {bloque.items.map((item, i) => (
            <li key={item} className="flex items-start gap-3">
              <span
                aria-hidden
                className="grid size-7 flex-none place-items-center rounded-full bg-primary-subtle text-[13px] font-bold text-primary-active"
              >
                {i + 1}
              </span>
              <span className="pt-0.5 text-[15px] leading-[1.55] text-ink">{item}</span>
            </li>
          ))}
        </ol>
      );
    case "dato":
      return (
        <p className="flex items-start gap-2.5 rounded-md bg-[var(--color-semantic-info-subtle)] px-4 py-3 text-[14px] leading-[1.55] text-[var(--color-semantic-info-text)]">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden
            className="mt-0.5 flex-none"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 11v5M12 8h.01" />
          </svg>
          {bloque.texto}
        </p>
      );
  }
}

function Relacionadas({ guias }: Readonly<{ guias: Guia[] }>) {
  return (
    <nav aria-labelledby="titulo-relacionadas" className="flex flex-col gap-1 rounded-lg border border-line bg-card p-4">
      <h2 id="titulo-relacionadas" className="mb-1.5 px-2 font-display text-[15px] font-bold text-ink">
        Guías relacionadas
      </h2>
      {guias.map((g) => (
        <Link
          key={g.slug}
          href={`/ayuda/${g.slug}`}
          className="rounded-sm px-2 py-2 text-[14px] leading-[1.45] text-ink hover:bg-sunken"
        >
          {g.titulo}
        </Link>
      ))}
    </nav>
  );
}
