import type { ReactNode } from "react";
import { Wordmark } from "@/components/Wordmark";

/** Pantalla simple y centrada para las puertas de entrada del equipo. */
export function MarcoAcceso({ titulo, children }: Readonly<{ titulo: string; children: ReactNode }>) {
  return (
    <main className="grid min-h-dvh place-items-center bg-page p-6">
      <div className="w-full max-w-[380px] rounded-lg border border-line bg-card p-6 shadow-sm">
        <Wordmark size={22} />
        <h1 className="mt-5 mb-1.5 font-display text-2xl font-bold tracking-[-0.02em] text-ink">{titulo}</h1>
        {children}
      </div>
    </main>
  );
}
