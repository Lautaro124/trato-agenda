"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { ConnectedCard } from "@/components/TarjetaConectado";
import { useAvisos } from "@/components/ui/Avisos";
import { Button } from "@/components/ui/Button";
import { apiFetch } from "@/lib/api";
import { INPUT_FORM } from "@/lib/password";
import { useRequireSession } from "@/lib/session";
import { abrirEmbeddedSignup, cargarSdk, useConfigOficial, type DatosDelAlta } from "@/lib/whatsapp-oficial";

/** Lo que devolvió Meta. El código vence a los 5 minutos y sirve una sola vez. */
type Alta = DatosDelAlta & { codigo: string };

type Paso =
  | { tipo: "inicio" }
  | { tipo: "conectando" }
  | { tipo: "pin"; alta: Alta }
  | { tipo: "conectado"; telefono: string }
  | { tipo: "error"; texto: string };

/** El texto de la API para un error, o uno genérico. Nunca el detalle de Meta. */
async function textoDeRespuesta(respuesta: Response): Promise<string> {
  const cuerpo = (await respuesta.json().catch(() => null)) as { message?: unknown; motivo?: unknown } | null;
  if (cuerpo?.motivo === "numero_en_uso") return "Ese WhatsApp ya es la cuenta de otra persona en Trato.";
  if (typeof cuerpo?.message === "string" && respuesta.status < 500) return cuerpo.message;
  return "No pudimos conectar tu WhatsApp. Probá de nuevo en unos minutos.";
}

/**
 * Conectar el WhatsApp del negocio por la API oficial de Meta (Embedded
 * Signup). Meta detecta si el número usa la app WhatsApp Business: si la usa,
 * sigue andando en el celular (Coexistence) y queda conectado sin más pasos; si
 * no, se atiende sólo desde Trato y recién ahí se pide el PIN para registrarlo.
 */
export default function VincularOficialPage() {
  const router = useRouter();
  const { user, status } = useRequireSession();
  const config = useConfigOficial(status === "authenticated");
  const [pin, setPin] = useState("");
  const [paso, setPaso] = useState<Paso>({ tipo: "inicio" });
  const [desvinculando, setDesvinculando] = useState(false);
  const { confirmar, avisar } = useAvisos();
  // Si ya está conectado, lo muestra en vez de volver a pedir el alta.
  useEffect(() => {
    if (status !== "authenticated") return;
    let vigente = true;
    apiFetch("/whatsapp/status")
      .then((respuesta) => (respuesta.ok ? (respuesta.json() as Promise<{ linked?: boolean; phoneNumber?: string | null }>) : null))
      .then((datos) => {
        if (vigente && datos?.linked) setPaso({ tipo: "conectado", telefono: datos.phoneNumber ?? "" });
      })
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, [status]);

  if (status !== "authenticated" || !user || config === null) {
    return (
      <main className="grid min-h-dvh place-items-center bg-page p-6">
        <p className="text-sm text-muted">Cargando…</p>
      </main>
    );
  }

  const pinValido = /^\d{6}$/.test(pin);

  async function conectar() {
    if (!config?.disponible) return;
    setPaso({ tipo: "conectando" });
    try {
      const sdk = await cargarSdk(config);
      const resultado = await abrirEmbeddedSignup(sdk, config.configId);
      if (resultado.tipo === "cancelado") {
        setPaso({ tipo: "inicio" });
        return;
      }
      if (resultado.tipo === "error") {
        setPaso({ tipo: "error", texto: "Meta no terminó la conexión. Probá de nuevo." });
        return;
      }
      const alta: Alta = { codigo: resultado.codigo, ...resultado.datos };
      if (!alta.coexistencia) {
        setPin("");
        setPaso({ tipo: "pin", alta });
        return;
      }
      await terminarAlta(alta);
    } catch {
      setPaso({ tipo: "error", texto: "No pudimos abrir la ventana de Meta. Revisá que el navegador no la bloquee." });
    }
  }

  /** Manda a la API lo que devolvió Meta. Si falla hay que volver a empezar: el código ya se usó. */
  async function terminarAlta(alta: Alta, pinDelNumero?: string) {
    setPaso({ tipo: "conectando" });
    try {
      const respuesta = await apiFetch("/whatsapp/cloud/alta", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...alta, ...(pinDelNumero ? { pin: pinDelNumero } : {}) }),
      });
      if (!respuesta.ok) {
        setPaso({ tipo: "error", texto: await textoDeRespuesta(respuesta) });
        return;
      }
      const datos = (await respuesta.json()) as { phoneNumber?: string | null };
      setPaso({ tipo: "conectado", telefono: datos.phoneNumber ?? "" });
    } catch {
      setPaso({ tipo: "error", texto: "No pudimos conectar tu WhatsApp. Probá de nuevo en unos minutos." });
    }
  }

  /** Da de baja el número en Trato: el número sigue en Meta y en la app del celular. */
  async function desvincular() {
    const confirmado = await confirmar({
      titulo: "¿Desvincular este número?",
      texto:
        "El asistente deja de responder en este WhatsApp. Tus conversaciones quedan guardadas y podés volver a conectarlo cuando quieras.",
      confirmar: "Desvincular",
      cancelar: "Mantener",
      tono: "cuidado",
    });
    if (!confirmado) return;
    setDesvinculando(true);
    try {
      const respuesta = await apiFetch("/whatsapp/unlink", { method: "POST" });
      if (!respuesta.ok) throw new Error("no se pudo");
      setPin("");
      setPaso({ tipo: "inicio" });
      avisar("Desvinculaste tu WhatsApp.");
    } catch {
      avisar("No pudimos desvincular tu WhatsApp. Probá de nuevo.", "error");
    } finally {
      setDesvinculando(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader active="vinculacion" user={user} />
      <main className="grid flex-1 place-items-center bg-page p-4 md:p-6">
        {paso.tipo === "conectado" ? (
          <ConnectedCard
            phone={paso.telefono}
            tipoAsistente={user.tipoAsistente}
            onContinue={() => router.push("/inicio")}
            onDesvincular={() => void desvincular()}
            desvinculando={desvinculando}
          />
        ) : (
          <section className="flex w-full max-w-[440px] flex-col gap-5 rounded-lg border border-line bg-card p-6 shadow-md">
            <div>
              <h1 className="mb-1.5 font-display text-xl font-bold text-ink">Conectá WhatsApp Business</h1>
              <p className="text-[13.5px] leading-[1.55] text-ink-secondary">
                Vas a autorizar a Trato desde Meta para atender a tus clientes con la API oficial de WhatsApp. Se abre
                una ventana de Facebook donde elegís tu negocio y tu número.
              </p>
            </div>

            {!config.disponible ? (
              <p className="text-[13.5px] text-ink-secondary">
                La conexión con WhatsApp Business todavía no está disponible. Probá de nuevo en un rato.
              </p>
            ) : paso.tipo === "pin" ? (
              <form
                className="flex flex-col gap-5"
                onSubmit={(evento) => {
                  evento.preventDefault();
                  if (pinValido) void terminarAlta(paso.alta, pin);
                }}
              >
                <label className="flex flex-col gap-1.5 text-[13px] text-ink">
                  PIN de 6 dígitos de la verificación en dos pasos
                  <input
                    autoFocus
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={6}
                    value={pin}
                    onChange={(evento) => setPin(evento.target.value.replace(/\D/g, ""))}
                    className={INPUT_FORM}
                  />
                  <span className="text-[12px] text-muted">
                    Falta este paso porque tu número no usa la app WhatsApp Business. Si ya tiene un PIN, usá ese; si no, elegí uno
                    y guardalo: Trato no lo guarda. Tenés 5 minutos antes de que Meta te pida empezar de nuevo.
                  </span>
                </label>
                <Button type="submit" variant="primary" size="md" fullWidth disabled={!pinValido}>
                  Terminar de conectar
                </Button>
              </form>
            ) : (
              <>
                <p className="text-[13.5px] leading-[1.55] text-ink-secondary">
                  Si el número ya usa la app WhatsApp Business (versión 2.24.17 o más nueva), la seguís usando en tu
                  celular y Trato atiende al mismo tiempo; los grupos no se sincronizan. Si no la usa, el número se
                  atiende sólo desde Trato.
                </p>

                {paso.tipo === "error" && (
                  <p role="alert" className="rounded-md bg-danger-subtle px-3 py-2 text-[13px] text-danger-text">
                    {paso.texto}
                  </p>
                )}

                <Button
                  variant="primary"
                  size="md"
                  fullWidth
                  disabled={paso.tipo === "conectando"}
                  onClick={() => void conectar()}
                >
                  {paso.tipo === "conectando" ? "Conectando…" : "Continuar con Facebook"}
                </Button>
                <p className="text-[12px] leading-[1.5] text-muted">
                  Trato sólo lee los mensajes que le mandan al número para atenderlos. Podés desconectarlo cuando
                  quieras desde Trato o desde la configuración de tu cuenta de Meta.
                </p>
              </>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
