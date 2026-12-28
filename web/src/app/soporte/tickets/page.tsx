"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { AppHeader } from "@/components/AppHeader";
import { ListaTickets } from "@/components/soporte/ListaTickets";
import { tiene } from "@/lib/asistentes";
import { useRequireSession } from "@/lib/session";

/** Los tickets que abrió Soporte: estado, problema, quién lo atiende, en qué anda y el chat. */
export default function TicketsActivosPage() {
  const { user, status } = useRequireSession();
  const router = useRouter();
  const conSoporte = tiene(user, "soporte");

  useEffect(() => {
    if (status === "authenticated" && user && !conSoporte) router.replace(user.miembro ? "/inicio" : "/asistentes");
  }, [status, user, conSoporte, router]);

  if (status !== "authenticated" || !user || !conSoporte) {
    return (
      <main className="grid min-h-dvh place-items-center bg-page p-6">
        <p className="text-sm text-muted">Cargando los tickets…</p>
      </main>
    );
  }
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader active="tickets" user={user} />
      <main className="w-full flex-1 px-4 pt-6 pb-16 md:px-6 md:pt-8 xl:px-8">
        <div className="flex max-w-[960px] flex-col gap-5">
          <div className="flex max-w-[600px] flex-col gap-1">
            <h1 className="font-display text-[30px] leading-tight font-extrabold text-ink">Tickets activos</h1>
            <p className="text-ink-secondary">
              Los tickets que abrió Soporte con tus clientes. Qué abre cada uno lo definís en{" "}
              <Link href="/soporte" className="font-semibold text-link">
                Problemas comunes
              </Link>
              .
            </p>
          </div>
          <ListaTickets />
        </div>
      </main>
    </div>
  );
}
