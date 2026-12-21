"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { MarcoAcceso } from "@/components/MarcoAcceso";
import { Button } from "@/components/ui/Button";
import { apiFetch } from "@/lib/api";
import { useSession } from "@/lib/session";

type Estado = "pendiente" | "aprobada" | "rechazada" | "usada" | "vencida";
type Detalle = { app: string; mensaje: string; estado: Estado; expiraAt: string };

const TITULOS: Record<Estado, string> = {
  pendiente: "Confirmá el cambio",
  aprobada: "Cambio confirmado",
  rechazada: "Cambio rechazado",
  usada: "Este pedido ya se usó",
  vencida: "Este pedido venció",
};

const DESPUES: Record<Exclude<Estado, "pendiente">, string> = {
  aprobada: "Volvé a la app de IA y decile que ya lo confirmaste: ahí se hace el cambio.",
  rechazada: "No se va a hacer ningún cambio. Podés cerrar esta pestaña.",
  usada: "El cambio ya se hizo o se canceló. Si querés hacer otro, pedíselo a la app de IA.",
  vencida: "Pasaron más de 10 minutos. Si todavía querés hacer el cambio, pedíselo de nuevo a la app de IA.",
};

/**
 * Confirmación de un cambio que pidió una app de IA que no sabe mostrar la
 * confirmación nativa (Codex, por ejemplo). El texto lo armó la API con los
 * datos reales; acá sólo se muestra. Sólo el dueño de la cuenta la ve.
 */
export default function ConfirmarPage() {
  const { id } = useParams<{ id: string }>();
  const { user, status } = useSession();
  const [detalle, setDetalle] = useState<Detalle | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [enviando, setEnviando] = useState<"aprobar" | "rechazar" | null>(null);

  const esDueno = !!user && !user.miembro;

  useEffect(() => {
    if (status !== "authenticated" || !esDueno || !id) return;
    apiFetch(`/mcp-aprobaciones/${encodeURIComponent(id)}`)
      .then(async (res) => {
        if (res.ok) return setDetalle((await res.json()) as Detalle);
        setFallo("No encontramos este pedido de confirmación. Fijate que estés en la cuenta correcta.");
      })
      .catch(() => setFallo("No pudimos cargar el pedido. Probá de nuevo en un rato."));
  }, [status, esDueno, id]);

  const responder = (accion: "aprobar" | "rechazar") => {
    if (!id || enviando) return;
    setEnviando(accion);
    setFallo(null);
    apiFetch(`/mcp-aprobaciones/${encodeURIComponent(id)}/${accion}`, { method: "POST" })
      .then(async (res) => {
        if (res.ok) return setDetalle((await res.json()) as Detalle);
        setFallo("Este pedido ya no está vigente. Si todavía querés el cambio, pedíselo de nuevo a la app de IA.");
      })
      .catch(() => setFallo("No pudimos guardar tu respuesta. Probá de nuevo."))
      .finally(() => setEnviando(null));
  };

  if (status === "loading") {
    return (
      <main className="grid min-h-dvh place-items-center bg-page p-6">
        <p className="text-sm text-muted">Cargando…</p>
      </main>
    );
  }

  if (status === "anonymous" || !user) {
    return (
      <MarcoAcceso titulo="Entrá a Trato">
        <p className="text-[14px] leading-[1.6] text-ink-secondary">
          Para confirmar el cambio que pidió tu app de IA tenés que entrar a tu cuenta. Después volvé a abrir este link.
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

  if (!esDueno) {
    return (
      <MarcoAcceso titulo="No podés confirmar este cambio">
        <p className="text-[14px] leading-[1.6] text-ink-secondary">
          Sólo el dueño de la cuenta confirma los cambios que piden las apps de IA. Pedile que abra este link desde su
          usuario.
        </p>
      </MarcoAcceso>
    );
  }

  return (
    <MarcoAcceso titulo={detalle ? TITULOS[detalle.estado] : "Confirmar cambio"}>
      {fallo && (
        <p role="alert" className="mb-3 rounded-md bg-danger-subtle p-3 text-[13.5px] text-danger-text">
          {fallo}
        </p>
      )}
      {!detalle && !fallo && <p className="text-sm text-muted">Cargando…</p>}
      {detalle && (
        <>
          <p className="text-[13.5px] leading-[1.6] text-ink-secondary">
            <strong className="text-ink">{detalle.app}</strong> pidió este cambio en tu catálogo:
          </p>
          <p className="mt-2 rounded-md bg-page px-3.5 py-3 text-[14px] leading-[1.55] whitespace-pre-line text-ink">
            {detalle.mensaje}
          </p>
          {detalle.estado === "pendiente" ? (
            <>
              <p className="mt-3 text-[12.5px] leading-[1.5] text-muted">
                Confirmalo sólo si se lo pediste vos a la app. Después volvé a la app y decile que ya lo confirmaste.
              </p>
              <div className="mt-5 flex flex-col gap-2">
                <Button fullWidth disabled={enviando !== null} onClick={() => responder("aprobar")}>
                  {enviando === "aprobar" ? "Confirmando…" : "Confirmar el cambio"}
                </Button>
                <Button variant="secondary" fullWidth disabled={enviando !== null} onClick={() => responder("rechazar")}>
                  {enviando === "rechazar" ? "Rechazando…" : "No, rechazarlo"}
                </Button>
              </div>
            </>
          ) : (
            <p className="mt-4 text-[13.5px] leading-[1.6] text-ink-secondary">{DESPUES[detalle.estado]}</p>
          )}
        </>
      )}
    </MarcoAcceso>
  );
}
