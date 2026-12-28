"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { AvisoEmailRecuperacion } from "@/components/AvisoEmailRecuperacion";
import { AvisoSuscripcion } from "@/components/AvisoSuscripcion";
import { BandejaChats } from "@/components/chats/BandejaChats";
import { ColumnaVentas } from "@/components/inicio/ColumnaVentas";
import { tiene } from "@/lib/asistentes";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useRequireSession } from "@/lib/session";
import { useTutorial } from "@/lib/tutorial";

/**
 * Inicio: los chats de WhatsApp que atiende el asistente, con indicadores
 * rápidos y, en ventas, el estado del trato de cada uno.
 */
export default function InicioPage() {
  // useSearchParams necesita un límite de Suspense para prerenderizar la ruta.
  return (
    <Suspense fallback={<CargandoChats />}>
      <InicioContenido />
    </Suspense>
  );
}

function CargandoChats() {
  return (
    <main className="grid min-h-dvh place-items-center bg-page p-6">
      <p className="text-sm text-muted">Cargando tus chats…</p>
    </main>
  );
}

function InicioContenido() {
  const router = useRouter();
  // Un chat puntual para abrir al entrar, por ejemplo desde un ticket.
  const chatInicial = useSearchParams().get("chat");
  const { user, status } = useRequireSession();
  const [tieneAgente, setTieneAgente] = useState<boolean | null>(null);
  const [chatAbierto, setChatAbierto] = useState(false);

  // Si todavía no generó un agente (llegó acá a mano), lo mandamos a completar el onboarding.
  useEffect(() => {
    if (status !== "authenticated") return;
    apiFetch("/agents/me")
      // Sin agente la API contesta 200 con el cuerpo vacío (un `null` de Nest):
      // `res.json()` explotaba, caía en el catch y dejaba entrar al Home igual.
      .then(async (res) => {
        if (!res.ok) return null;
        const texto = await res.text();
        return texto ? JSON.parse(texto) : null;
      })
      .then((agent) => {
        if (!agent) {
          router.replace("/contanos");
          return;
        }
        setTieneAgente(true);
      })
      .catch(() => setTieneAgente(true));
  }, [status, router]);

  useTutorial("inicio", tieneAgente === true);

  if (status !== "authenticated" || !user || !tieneAgente) return <CargandoChats />;

  return (
    <div className="flex h-dvh flex-col">
      {/* En el celular el chat abierto ocupa toda la pantalla, como en WhatsApp. */}
      <AppHeader active="inicio" user={user} ocultoEnCelular={chatAbierto} />
      <AvisoSuscripcion />

      <main className="flex min-h-0 w-full flex-1 flex-col bg-card">
        {/* El título visible está en el encabezado; éste es para lectores de pantalla. */}
        <h1 className="sr-only">Inicio</h1>
        {user.debePonerPassword && (
          <div role="status" className={cn("border-b border-line bg-page p-4 text-[13.5px] text-ink", chatAbierto && "max-md:hidden")}>
            Todavía no elegiste una contraseña: sin ella no vas a poder volver a entrar con tu número.{" "}
            <Link href="/contrasena" className="font-semibold text-link">
              Elegir contraseña
            </Link>
          </div>
        )}
        {!user.debePonerPassword && (
          <div className={cn("empty:hidden border-b border-line bg-page p-3", chatAbierto && "max-md:hidden")}>
            <AvisoEmailRecuperacion user={user} />
          </div>
        )}
        <BandejaChats
          onAbierto={setChatAbierto}
          inicial={chatInicial}
          ventas={tiene(user, "ventas")}
          // Una tienda sin chats todavía: lo que le falta para que el asistente venda.
          // Los pasos para armar la tienda (Mercado Pago, WhatsApp) son del dueño: un miembro del equipo no los ve.
          sinChats={tiene(user, "ventas") && !user.miembro ? <ColumnaVentas /> : undefined}
        />
      </main>
    </div>
  );
}
