"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { INPUT_FORM } from "@/lib/password";
import {
  claveDeEtiqueta,
  crearVariable,
  LARGO_MAX_ETIQUETA,
  LARGO_MAX_VALOR,
  type TipoVariable,
  type VariablePropia,
} from "@/lib/plantillas";
import { ErrorDeApi } from "@/lib/productos";

const TIPOS: { tipo: TipoVariable; titulo: string; ayuda: string }[] = [
  {
    tipo: "fija",
    titulo: "Con un valor fijo",
    ayuda: "Lo escribís una vez y se usa en todos los envíos. Lo podés cambiar cuando quieras.",
  },
  {
    tipo: "enviar",
    titulo: "La escribo al enviar",
    ayuda: "Trato te pide el valor en cada envío. No sirve para las plantillas que salen solas.",
  },
];

/** Crear una variable propia, con un valor fijo o para escribir en cada envío. */
export function NuevaVariableDialog({
  seInserta,
  onCreada,
  onCancelar,
}: Readonly<{
  /** Si una variable de ese tipo se agrega al texto que se está editando. */
  seInserta: (tipo: TipoVariable) => boolean;
  onCreada: (variable: VariablePropia) => void;
  onCancelar: () => void;
}>) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [etiqueta, setEtiqueta] = useState("");
  const [tipo, setTipo] = useState<TipoVariable>("fija");
  const [valor, setValor] = useState("");
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fija = tipo === "fija";

  // showModal deja el resto inerte y atrapa el foco; al cerrarse vuelve a quien lo abrió.
  useEffect(() => {
    const el = dialogo.current;
    if (el && !el.open) el.showModal();
    return () => el?.close();
  }, []);

  const crear = async () => {
    if (creando) return;
    if (!claveDeEtiqueta(etiqueta)) return setError("Ponele un nombre con letras o números.");
    if (!valor.trim()) return setError(fija ? "Escribí el valor." : "Escribí un ejemplo.");
    setCreando(true);
    setError(null);
    try {
      onCreada(await crearVariable({ etiqueta, tipo, valor }));
    } catch (err) {
      setError(err instanceof ErrorDeApi ? err.message : "No pudimos crear la variable. Probá de nuevo.");
      setCreando(false);
    }
  };

  let textoCrear = seInserta(tipo) ? "Crear e insertar" : "Crear variable";
  if (creando) textoCrear = "Creando…";

  return (
    <dialog
      ref={dialogo}
      aria-labelledby={`${id}-titulo`}
      onCancel={(e) => {
        e.preventDefault();
        if (!creando) onCancelar();
      }}
      className={cn(
        "mt-auto mb-0 w-full max-w-none rounded-t-[20px] border-0 bg-card p-0 text-ink shadow-lg",
        "sm:m-auto sm:max-w-[520px] sm:rounded-lg",
        "backdrop:bg-[rgba(26,25,23,0.45)]",
        "open:animate-[trato-entrar_200ms_var(--motion-easing-out)] motion-reduce:animate-none",
      )}
    >
      <form
        className="flex flex-col gap-5 px-5 pt-5 pb-7 sm:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          void crear();
        }}
      >
        <h2 id={`${id}-titulo`} className="font-display text-[22px] leading-[1.3] font-bold">
          Crear variable
        </h2>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-nombre`} className="text-sm font-bold">
            Nombre
          </label>
          <input
            id={`${id}-nombre`}
            value={etiqueta}
            maxLength={LARGO_MAX_ETIQUETA}
            placeholder="Por ejemplo, Punto de retiro"
            aria-describedby={`${id}-clave`}
            onChange={(e) => setEtiqueta(e.target.value)}
            className={INPUT_FORM}
          />
          <p id={`${id}-clave`} className="text-[13px] text-ink-secondary">
            En el texto se ve así:{" "}
            <span className="font-mono text-primary-active">{`{${claveDeEtiqueta(etiqueta) || "punto_de_retiro"}}`}</span>
          </p>
        </div>

        <fieldset className="flex flex-col gap-2.5">
          <legend className="mb-2.5 text-sm font-bold">Cómo se completa</legend>
          {TIPOS.map((opcion) => (
            <label
              key={opcion.tipo}
              className={cn(
                "grid cursor-pointer grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 rounded-md border p-3.5",
                tipo === opcion.tipo ? "border-primary bg-primary-subtle" : "border-line bg-card hover:bg-sunken",
              )}
            >
              <input
                type="radio"
                name={`${id}-tipo`}
                checked={tipo === opcion.tipo}
                onChange={() => {
                  setTipo(opcion.tipo);
                  setError(null);
                }}
                className="row-span-2 mt-0.5 size-5 flex-none accent-[var(--color-semantic-primary-default)]"
              />
              <strong className="text-sm">{opcion.titulo}</strong>
              <span className="text-[13px] leading-[1.5] text-ink-secondary">{opcion.ayuda}</span>
            </label>
          ))}
        </fieldset>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-valor`} className="text-sm font-bold">
            {fija ? "Valor" : "Ejemplo para Meta"}
          </label>
          <input
            id={`${id}-valor`}
            value={valor}
            maxLength={LARGO_MAX_VALOR}
            placeholder={fija ? "Por ejemplo, Av. San Martín 450" : "Por ejemplo, el jueves a la tarde"}
            aria-describedby={`${id}-ayuda`}
            onChange={(e) => setValor(e.target.value)}
            className={INPUT_FORM}
          />
          <p id={`${id}-ayuda`} className="text-[13px] leading-[1.5] text-ink-secondary">
            {fija
              ? "Es lo que va a leer tu cliente."
              : "Meta lo necesita para revisar la plantilla. No uses datos de un cliente."}
          </p>
        </div>

        {error && (
          <p role="alert" className="rounded-sm bg-danger-subtle px-3 py-2 text-[13.5px] font-semibold text-danger-text">
            {error}
          </p>
        )}

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="secondary" className="min-h-11" disabled={creando} onClick={onCancelar}>
            Cancelar
          </Button>
          <Button type="submit" className="min-h-11" disabled={creando}>
            {textoCrear}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
