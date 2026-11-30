"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { FilaInterruptor } from "@/components/ui/FilaInterruptor";
import { apiFetch } from "@/lib/api";

/** Los estados de `EstadoPlantilla` en la API (whatsapp/cloud/plantilla-pago.ts). */
const ESTADOS = {
  aprobada: "Aprobada por Meta: se puede usar.",
  pendiente: "En revisión de Meta. Todavía no se puede usar.",
  rechazada: "Meta la rechazó. Revisala en el Administrador de WhatsApp.",
  pausada: "Meta la pausó. Hasta que la reactive no se puede usar.",
  deshabilitada: "Meta la deshabilitó. Revisala en el Administrador de WhatsApp.",
  no_existe: "Todavía no existe en tu cuenta de WhatsApp Business.",
  otra_categoria: "Meta le cambió la categoría (y el costo), así que no la usamos. Revisala en el Administrador de WhatsApp.",
  incompatible: "Ya tenés una plantilla payment_received, pero con otro contenido. No la usamos para no mandar datos equivocados.",
  no_disponible: "No está disponible en Meta. Revisala en el Administrador de WhatsApp.",
  sin_verificar: "No pudimos consultarla en Meta. Actualizá la página en unos minutos.",
} as const;

type EstadoPlantilla = keyof typeof ESTADOS;
type Configuracion = { activo: boolean; plantilla: EstadoPlantilla };

/**
 * El aviso de pago cuando pasaron más de 24 h desde el último mensaje del
 * cliente: Meta sólo deja mandar una plantilla aprobada, y puede cobrarla.
 * Por eso prepararla y activar el envío son dos decisiones aparte.
 */
export function AvisoDePagoOficial() {
  const [config, setConfig] = useState<Configuracion | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    apiFetch("/whatsapp/cloud/aviso-pago")
      .then((respuesta) => {
        if (!respuesta.ok) throw new Error();
        return respuesta.json() as Promise<Configuracion>;
      })
      .then((datos) => {
        if (vigente) setConfig(datos);
      })
      .catch(() => {
        if (vigente) setError("No pudimos cargar el aviso de pago. Actualizá la página.");
      });
    return () => {
      vigente = false;
    };
  }, []);

  async function guardar(ruta: string, init: RequestInit, mensajeDeError: string) {
    if (ocupado) return;
    setOcupado(true);
    setError(null);
    try {
      const respuesta = await apiFetch(ruta, init);
      if (!respuesta.ok) throw new Error();
      const cambios = (await respuesta.json()) as Partial<Configuracion>;
      setConfig((actual) => (actual ? { ...actual, ...cambios } : actual));
    } catch {
      setError(mensajeDeError);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section
      aria-labelledby="titulo-aviso-pago"
      className="flex w-full max-w-[440px] flex-col gap-4 rounded-lg border border-line bg-card p-6 shadow-md"
    >
      <div>
        <h2 id="titulo-aviso-pago" className="mb-1.5 font-display text-[17px] font-bold text-ink">
          Aviso de pago después de 24 horas
        </h2>
        <p className="text-[13px] leading-[1.55] text-ink-secondary">
          Si tu cliente escribió en las últimas 24 horas, le mandamos tu mensaje de siempre. Si pasó más tiempo, Meta
          sólo permite mandar una plantilla aprobada:
        </p>
        <p className="mt-2 rounded-md bg-sunken px-3 py-2 text-[13px] leading-[1.55] whitespace-pre-line text-ink">
          {"Hola, [nombre]. Tu pago de [importe] fue aprobado.\nGracias por tu compra."}
        </p>
      </div>

      {config && (
        <>
          <p role="status" className="text-[13px] text-ink">
            <strong>Plantilla:</strong> {ESTADOS[config.plantilla] ?? ESTADOS.no_disponible}
          </p>
          {config.plantilla === "no_existe" && (
            <Button
              variant="secondary"
              size="md"
              fullWidth
              disabled={ocupado}
              onClick={() =>
                void guardar(
                  "/whatsapp/cloud/aviso-pago/plantilla",
                  { method: "POST" },
                  "Meta no pudo preparar la plantilla. Probá de nuevo en unos minutos.",
                )
              }
            >
              {ocupado ? "Un momento…" : "Preparar plantilla"}
            </Button>
          )}
          <FilaInterruptor
            titulo="Usar la plantilla"
            ayuda="Meta puede cobrarle cada mensaje entregado a tu cuenta de WhatsApp Business, según sus tarifas. Sólo se manda si la plantilla está aprobada."
            checked={config.activo}
            onChange={(activo) =>
              void guardar(
                "/whatsapp/cloud/aviso-pago",
                {
                  method: "PUT",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ activo }),
                },
                "No pudimos guardar el cambio. Probá de nuevo.",
              )
            }
          />
        </>
      )}
      {!config && !error && <p className="text-[13px] text-muted">Cargando…</p>}
      {error && (
        <p role="alert" className="rounded-md bg-danger-subtle px-3 py-2 text-[13px] text-danger-text">
          {error}
        </p>
      )}
    </section>
  );
}
