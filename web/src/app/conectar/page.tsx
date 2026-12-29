"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { MarcoAcceso } from "@/components/MarcoAcceso";
import { Button } from "@/components/ui/Button";
import { puedeConectarIA, tiene } from "@/lib/asistentes";
import { apiFetch } from "@/lib/api";
import { useSession } from "@/lib/session";

type Detalle = { app: string; dominio: string | null; scopes: string[] };

/** Lo que la API deja en `?error=` cuando la app mandó un pedido que no se puede atender. */
const ERRORES: Record<string, string> = {
  app: "La app mandó un pedido de conexión que no podemos aceptar. Volvé a intentarlo desde la app.",
  limite: "Hubo demasiados intentos seguidos. Esperá un minuto y volvé a tocar Conectar en la app.",
};

const QUE_PUEDE_EN_VENTAS = [
  "Ver los productos de tu catálogo, sus fotos y tus promociones",
  "Cargar, editar y dar de baja productos, y cambiar precios y stock",
  "Subir, cambiar y quitar fotos de productos",
  "Crear y cambiar promociones, descuentos y cuotas",
  "Configurar envíos, recomendaciones y anuncios",
];

const QUE_PUEDE_SIEMPRE = [
  "Ver y cambiar tu perfil comercial (nombres, local y datos de contacto) y el saludo",
  "Prender o apagar Soporte y configurar sus tipos de ticket",
  "Configurar las preguntas que hacen tus asistentes y ver tus etiquetas de chats",
  "Los permisos para cada cambio los maneja tu app de IA",
];

const QUE_NO = ["Tus chats, tus clientes y los tickets que abrieron", "Tus pedidos y tus cobros", "Tu contraseña y los datos de tu cuenta"];

export default function ConectarPage() {
  // useSearchParams necesita un límite de Suspense para prerenderizar la ruta.
  return (
    <Suspense fallback={<Cargando />}>
      <Conectar />
    </Suspense>
  );
}

function Cargando() {
  return (
    <main className="grid min-h-dvh place-items-center bg-page p-6">
      <p className="text-sm text-muted">Cargando…</p>
    </main>
  );
}

/**
 * Aprobación de una app de IA (ChatGPT, Claude…) que pide acceso a la
 * cuenta por OAuth. El nombre de la app lo manda ella misma: por eso también se
 * muestra el dominio al que vuelve, que es lo que no puede falsear.
 */
function Conectar() {
  const parametros = useSearchParams();
  const solicitud = parametros.get("solicitud");
  const errorDeApp = ERRORES[parametros.get("error") ?? ""];
  const { user, status } = useSession();
  const [detalle, setDetalle] = useState<Detalle | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [enviando, setEnviando] = useState<"aprobar" | "rechazar" | null>(null);

  const puedeAprobar = !!user && !user.miembro && puedeConectarIA(user);
  const quePuede = tiene(user, "ventas") ? [...QUE_PUEDE_EN_VENTAS, ...QUE_PUEDE_SIEMPRE] : QUE_PUEDE_SIEMPRE;

  useEffect(() => {
    if (status !== "authenticated" || !solicitud || !puedeAprobar) return;
    apiFetch(`/oauth/solicitudes/${encodeURIComponent(solicitud)}`)
      .then(async (res) => {
        if (res.ok) return setDetalle((await res.json()) as Detalle);
        setFallo("Este pedido de conexión venció o ya se usó. Volvé a tocar Conectar en la app.");
      })
      .catch(() => setFallo("No pudimos cargar el pedido. Probá de nuevo en un rato."));
  }, [status, solicitud, puedeAprobar]);

  const responder = (accion: "aprobar" | "rechazar") => {
    if (!solicitud || enviando) return;
    setEnviando(accion);
    setFallo(null);
    apiFetch(`/oauth/solicitudes/${encodeURIComponent(solicitud)}/${accion}`, { method: "POST" })
      .then(async (res) => {
        if (!res.ok) throw new Error("no se pudo");
        const { redirect } = (await res.json()) as { redirect: string };
        // Vuelve a la app (otro origen): navegación completa.
        window.location.href = redirect;
      })
      .catch(() => {
        setFallo("No pudimos completar la conexión. Volvé a tocar Conectar en la app.");
        setEnviando(null);
      });
  };

  if (errorDeApp || !solicitud) {
    return (
      <MarcoAcceso titulo="No se pudo conectar">
        <p className="text-[14px] leading-[1.6] text-ink-secondary">
          {errorDeApp ?? "Falta el pedido de conexión. Empezá desde ChatGPT o Claude, con el botón Conectar."}
        </p>
        <VolverAConfiguracion />
      </MarcoAcceso>
    );
  }

  if (status === "loading") return <Cargando />;

  if (status === "anonymous" || !user) {
    return (
      <MarcoAcceso titulo="Entrá a Trato">
        <p className="text-[14px] leading-[1.6] text-ink-secondary">
          Para conectar una app de IA primero tenés que entrar a tu cuenta. Después volvé a la app y tocá Conectar de
          nuevo.
        </p>
        <Link
          href="/entrar"
          target="_blank"
          className="mt-5 inline-flex w-full items-center justify-center rounded-md bg-primary px-4 py-2.5 text-[15px] font-semibold text-primary-on hover:bg-primary-hover"
        >
          Entrar a Trato
        </Link>
      </MarcoAcceso>
    );
  }

  if (!puedeAprobar) {
    return (
      <MarcoAcceso titulo="No podés conectar esta app">
        <p className="text-[14px] leading-[1.6] text-ink-secondary">
          {user.miembro
            ? "Sólo el dueño de la cuenta puede conectar apps de IA. Pedile que lo haga desde su usuario."
            : "Por ahora las apps de IA se conectan sólo en cuentas con Ventas o Soporte prendido."}
        </p>
        <VolverAConfiguracion />
      </MarcoAcceso>
    );
  }

  return (
    <MarcoAcceso titulo={detalle ? `${detalle.app} quiere acceder a tu cuenta` : "Conectar app de IA"}>
      {fallo && (
        <p role="alert" className="mb-3 rounded-md bg-danger-subtle p-3 text-[13.5px] text-danger-text">
          {fallo}
        </p>
      )}
      {!detalle && !fallo && <p className="text-sm text-muted">Cargando…</p>}
      {detalle && (
        <>
          <p className="text-[13.5px] leading-[1.6] text-ink-secondary">
            {detalle.dominio ? (
              <>
                Vuelve a <strong className="text-ink">{detalle.dominio}</strong>.{" "}
              </>
            ) : null}
            Aprobalo sólo si fuiste vos quien tocó Conectar en esa app.
          </p>

          <h2 className="mt-4 mb-1.5 text-[13px] font-semibold text-ink">Va a poder</h2>
          <ul className="flex flex-col gap-1 text-[13.5px] text-ink-secondary">
            {quePuede.map((t) => (
              <li key={t} className="flex gap-2">
                <span aria-hidden className="text-success-text">
                  ✓
                </span>
                {t}
              </li>
            ))}
          </ul>
          <h2 className="mt-3 mb-1.5 text-[13px] font-semibold text-ink">No va a ver</h2>
          <ul className="flex flex-col gap-1 text-[13.5px] text-ink-secondary">
            {QUE_NO.map((t) => (
              <li key={t} className="flex gap-2">
                <span aria-hidden className="text-muted">
                  ✕
                </span>
                {t}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[12.5px] leading-[1.5] text-muted">
            La desconectás cuando quieras desde Configuración.
          </p>

          <div className="mt-5 flex flex-col gap-2">
            <Button fullWidth disabled={enviando !== null} onClick={() => responder("aprobar")}>
              {enviando === "aprobar" ? "Conectando…" : "Permitir acceso"}
            </Button>
            <Button variant="secondary" fullWidth disabled={enviando !== null} onClick={() => responder("rechazar")}>
              {enviando === "rechazar" ? "Cancelando…" : "Cancelar"}
            </Button>
          </div>
        </>
      )}
    </MarcoAcceso>
  );
}

function VolverAConfiguracion() {
  return (
    <Link href="/cuenta" className="mt-5 inline-block text-[14px] font-semibold text-link">
      Ir a Configuración
    </Link>
  );
}
