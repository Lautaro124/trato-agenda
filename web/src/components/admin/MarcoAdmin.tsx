"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Wordmark } from "@/components/Wordmark";
import { useRequireSession } from "@/lib/session";

/**
 * Marco del panel de administrador. Quien no es admin ve lo mismo que en una
 * página que no existe: la API responde 404 a todo lo del panel igual.
 */
export function MarcoAdmin({ titulo, acciones, children }: Readonly<{ titulo: string; acciones?: ReactNode; children: ReactNode }>) {
  const { user, status } = useRequireSession();

  if (status !== "authenticated" || !user) {
    return (
      <main className="grid min-h-dvh place-items-center bg-page p-6">
        <p className="text-sm text-muted">Cargando…</p>
      </main>
    );
  }

  if (!user.esAdmin) {
    return (
      <main className="grid min-h-dvh place-items-center bg-page p-6">
        <div className="flex flex-col items-center gap-2 text-center">
          <h1 className="font-display text-xl font-bold text-ink">No encontramos esta página</h1>
          <Link href="/inicio" className="text-sm text-link">
            Volver a Trato
          </Link>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-dvh bg-page">
      <header className="border-b border-line bg-card">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div className="flex items-center gap-3">
            <Link href="/inicio" aria-label="Volver a Trato">
              <Wordmark size={22} />
            </Link>
            <span className="rounded-full bg-sunken px-2 py-0.5 text-xs font-semibold text-ink-secondary">Admin</span>
          </div>
          <Link href="/inicio" className="text-[13px] text-link">
            Volver a Trato
          </Link>
        </div>
      </header>
      <main className="mx-auto flex max-w-[1280px] flex-col gap-5 px-5 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-2xl font-bold tracking-[-0.02em] text-ink">{titulo}</h1>
          {acciones}
        </div>
        {children}
      </main>
    </div>
  );
}
