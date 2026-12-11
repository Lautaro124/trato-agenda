"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { VistaPreviaPlantilla } from "@/components/plantillas/VistaPreviaPlantilla";
import { Button } from "@/components/ui/Button";
import type { ChatResumen, MensajeChat } from "@/lib/chats";
import { nombreDe } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { variablesUsadas } from "@/lib/mensajes";
import { INPUT_FORM } from "@/lib/password";
import {
  enviarPlantilla,
  LARGO_MAX_VALOR,
  nombreParaPlantilla,
  obtenerPlantillas,
  variableDeTrato,
  type ConfiguracionPlantillas,
} from "@/lib/plantillas";
import { ErrorDeApi } from "@/lib/productos";

/**
 * Elegir una plantilla aprobada, completar lo que se escribe al enviar y
 * mandarla. Los valores fijos vienen puestos: cambiarlos acá vale sólo para
 * este envío.
 */
export function MandarPlantillaDialog({
  chat,
  onMandada,
  onCancelar,
}: Readonly<{
  chat: ChatResumen;
  onMandada: (mensaje: MensajeChat) => void;
  onCancelar: () => void;
}>) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [config, setConfig] = useState<ConfiguracionPlantillas | null>(null);
  const [elegida, setElegida] = useState<string | null>(null);
  // Lo que se escribió, por variable. Un Map: las claves las elige el dueño.
  const [escritos, setEscritos] = useState<ReadonlyMap<string, string>>(new Map());
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Una llave por apertura: si se reintenta, la API no la manda dos veces.
  const [clave] = useState(() => crypto.randomUUID());
  const nombre = nombreDe(chat);

  // showModal deja el resto inerte y atrapa el foco; al cerrarse vuelve a quien lo abrió.
  useEffect(() => {
    const el = dialogo.current;
    if (el && !el.open) el.showModal();
    return () => el?.close();
  }, []);

  useEffect(() => {
    let vigente = true;
    obtenerPlantillas().then(
      (datos) => vigente && setConfig(datos),
      () => vigente && setError("No pudimos cargar tus plantillas. Cerrá y probá de nuevo."),
    );
    return () => {
      vigente = false;
    };
  }, []);

  const disponibles = config?.plantillas.filter(
      ({ envio, estado, descartada }) => envio === "manual" && estado === "aprobada" && !descartada,
    ) ?? [];
  const sinConfirmar = config?.plantillas.some(({ estado }) => estado === "sin_verificar") ?? false;
  const plantilla = disponibles.find((opcion) => opcion.id === elegida) ?? disponibles[0];
  const usadas = new Set(plantilla ? variablesUsadas(plantilla.texto) : []);
  const campos = (config?.variables ?? [])
    .filter((variable) => usadas.has(variable.clave) && !variableDeTrato(variable.clave))
    .map((variable) => ({
      ...variable,
      escrito: escritos.get(variable.clave) ?? (variable.tipo === "fija" ? variable.valor : ""),
    }));
  const deTrato = new Map([
    ["nombre", nombreParaPlantilla(chat.nombre)],
    ["negocio", config?.negocio ?? ""],
  ]);
  const valores = new Map([
    ...campos.map(({ clave: suClave, etiqueta, escrito }): [string, string] => [suClave, escrito.trim() || `[${etiqueta}]`]),
    ...deTrato,
  ]);
  const completa = plantilla !== undefined && campos.every(({ escrito }) => escrito.trim());

  const mandar = async () => {
    if (!plantilla || !completa || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      onMandada(
        await enviarPlantilla(chat.id, {
          plantillaId: plantilla.id,
          valores: Object.fromEntries(campos.map((campo) => [campo.clave, campo.escrito])),
          clave,
        }),
      );
    } catch (err) {
      setError(err instanceof ErrorDeApi ? err.message : "No pudimos confirmar el envío. Revisá el chat antes de reintentar.");
      setEnviando(false);
    }
  };

  return (
    <dialog
      ref={dialogo}
      aria-labelledby={`${id}-titulo`}
      onCancel={(e) => {
        e.preventDefault();
        if (!enviando) onCancelar();
      }}
      className={cn(
        "mt-auto mb-0 w-full max-w-none rounded-t-[20px] border-0 bg-card p-0 text-ink shadow-lg",
        "sm:m-auto sm:max-w-[min(860px,94vw)] sm:rounded-lg",
        "backdrop:bg-[rgba(26,25,23,0.45)]",
        "open:animate-[trato-entrar_200ms_var(--motion-easing-out)] motion-reduce:animate-none",
      )}
    >
      <form
        className="flex flex-col gap-5 px-5 pt-5 pb-7 sm:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          void mandar();
        }}
      >
        <div className="flex flex-col gap-1">
          <h2 id={`${id}-titulo`} className="font-display text-[20px] leading-[1.3] font-bold break-words">
            Mandarle una plantilla a {nombre}
          </h2>
          <p className="max-w-[560px] text-sm text-ink-secondary">
            Pasaron más de 24 horas desde su último mensaje. Hasta que te responda, sólo podés mandarle plantillas
            aprobadas.
          </p>
        </div>

        {!config && !error && <p className="text-sm text-ink-secondary">Cargando tus plantillas…</p>}

        {config && !plantilla && (
          <p className="rounded-md bg-sunken px-4 py-3 text-sm text-ink">
            {sinConfirmar
              ? "No pudimos confirmar con Meta cuáles están aprobadas. Cerrá y probá de nuevo en unos minutos."
              : "Todavía no tenés plantillas aprobadas para mandar desde un chat."}{" "}
            <Link href="/plantillas" className="font-bold underline">
              Ir a Plantillas
            </Link>
          </p>
        )}

        {config && plantilla && (
          <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${id}-plantilla`} className="text-sm font-bold">
                  Plantilla
                </label>
                <select
                  id={`${id}-plantilla`}
                  value={plantilla.id}
                  disabled={enviando}
                  onChange={(e) => {
                    setElegida(e.target.value);
                    setEscritos(new Map());
                  }}
                  className={INPUT_FORM}
                >
                  {disponibles.map((opcion) => (
                    <option key={opcion.id} value={opcion.id}>
                      {opcion.nombre}
                    </option>
                  ))}
                </select>
              </div>

              {campos.map((campo) => (
                <div key={campo.clave} className="flex flex-col gap-1.5">
                  <label htmlFor={`${id}-${campo.clave}`} className="text-sm font-bold break-words">
                    {campo.etiqueta}
                  </label>
                  <input
                    id={`${id}-${campo.clave}`}
                    value={campo.escrito}
                    required
                    maxLength={LARGO_MAX_VALOR}
                    disabled={enviando}
                    placeholder={campo.tipo === "enviar" ? `Por ejemplo, ${campo.valor}` : undefined}
                    aria-describedby={`${id}-${campo.clave}-ayuda`}
                    onChange={(e) => setEscritos(new Map(escritos).set(campo.clave, e.target.value))}
                    className={INPUT_FORM}
                  />
                  <p id={`${id}-${campo.clave}-ayuda`} className="text-[13px] text-ink-secondary">
                    {campo.tipo === "enviar"
                      ? "Escribila para este envío."
                      : "Es tu valor fijo. Si lo cambiás acá, cambia sólo en este envío."}
                  </p>
                </div>
              ))}

              {[...deTrato].some(([suClave]) => usadas.has(suClave)) && (
                <div className="flex flex-col gap-0.5 rounded-md bg-sunken px-3.5 py-3">
                  {[...deTrato]
                    .filter(([suClave]) => usadas.has(suClave))
                    .map(([suClave, valor]) => (
                      <span key={suClave} className="text-sm font-bold break-words">
                        {variableDeTrato(suClave)?.etiqueta}: {valor}
                      </span>
                    ))}
                  <span className="text-[13px] text-ink-secondary">Lo completa Trato.</span>
                </div>
              )}
            </div>

            <VistaPreviaPlantilla
              titulo={`Así lo ve ${nombre}`}
              negocio={config.negocio}
              texto={plantilla.texto}
              valores={valores}
            />
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-sm bg-danger-subtle px-3 py-2 text-[13.5px] font-semibold text-danger-text">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-line pt-5">
          <p aria-live="polite" className="flex-1 basis-60 text-[13px] text-ink-secondary">
            {plantilla &&
              (completa
                ? "Meta puede cobrarle este mensaje a tu cuenta de WhatsApp Business."
                : "Completá todos los datos para poder mandarla.")}
          </p>
          <div className="flex flex-wrap gap-3 max-sm:w-full max-sm:flex-col-reverse">
            <Button variant="secondary" className="min-h-11" disabled={enviando} onClick={onCancelar}>
              Cancelar
            </Button>
            <Button type="submit" className="min-h-11" disabled={!completa || enviando}>
              {enviando ? "Mandando…" : "Mandar plantilla"}
            </Button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
