"use client";

import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { CampoNumero } from "@/components/ui/CampoNumero";
import { FilaInterruptor } from "@/components/ui/FilaInterruptor";
import { API_URL, apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { leerEntero } from "@/lib/numeros";
import {
  COBROS_MAX,
  DIAS_PRUEBA_MAX,
  FRECUENCIAS,
  periodoDe,
  type FrecuenciaSuscripcion,
  type SuscripcionProducto,
} from "@/lib/suscripcion-producto";

const LABEL = "mb-1.5 block text-[12.5px] font-semibold text-ink-secondary";
const INPUT =
  "rounded-md border border-line bg-card px-3 py-2.5 text-[14.5px] text-ink outline-none focus:border-[var(--color-semantic-border-focus)]";
/** El radio ocupa toda la opción, así el foco se ve y el scroll no salta. */
const RADIO = "absolute inset-0 m-0 cursor-pointer opacity-0";
const FOCO =
  "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[var(--color-semantic-border-focus)]";

/** Lo que se está tipeando en la suscripción; el precio es el mismo campo que el de pago único. */
export type SuscripcionEnEdicion = {
  frecuencia: FrecuenciaSuscripcion;
  limitada: boolean;
  cobros: string;
  prueba: boolean;
  dias: string;
};

export function suscripcionDesdeProducto(suscripcion: SuscripcionProducto | null | undefined): SuscripcionEnEdicion {
  return {
    frecuencia: suscripcion?.frecuencia ?? "mensual",
    limitada: suscripcion?.cobros != null,
    cobros: String(suscripcion?.cobros ?? 6),
    prueba: suscripcion?.diasPrueba != null,
    dias: String(suscripcion?.diasPrueba ?? 7),
  };
}

/** Lo tipeado → lo que se manda, o el texto del error. Mismas reglas que la API. */
export function armarSuscripcion(edicion: SuscripcionEnEdicion): SuscripcionProducto | string {
  const enRango = (texto: string, maximo: number) => {
    const n = leerEntero(texto);
    return typeof n === "number" && n >= 1 && n <= maximo ? n : null;
  };
  const cobros = edicion.limitada ? enRango(edicion.cobros, COBROS_MAX) : null;
  if (edicion.limitada && cobros === null) return `Poné después de cuántos cobros termina (de 1 a ${COBROS_MAX}).`;
  const diasPrueba = edicion.prueba ? enRango(edicion.dias, DIAS_PRUEBA_MAX) : null;
  if (edicion.prueba && diasPrueba === null) return `Poné cuántos días gratis das (de 1 a ${DIAS_PRUEBA_MAX}).`;
  return { frecuencia: edicion.frecuencia, cobros, diasPrueba };
}

/** Pago único o suscripción: decide qué secciones muestra el formulario. */
export function ElegirTipoDeCobro({
  esSuscripcion,
  suscripcionBloqueada,
  onCambio,
}: Readonly<{
  esSuscripcion: boolean;
  /** Sin Mercado Pago conectado no se puede elegir suscripción. */
  suscripcionBloqueada: boolean;
  onCambio: (esSuscripcion: boolean) => void;
}>) {
  return (
    <div role="radiogroup" aria-label="Cómo se cobra">
      <span className={LABEL} aria-hidden="true">
        Cómo se cobra
      </span>
      <div className="grid gap-2.5 sm:grid-cols-2">
        {(
          [
            [false, "Pago único", "Se paga una vez por pedido."],
            [true, "Suscripción", "Se cobra solo cada semana, mes o año."],
          ] as const
        ).map(([valor, titulo, ayuda]) => {
          const bloqueada = valor && suscripcionBloqueada;
          return (
            <label
              key={titulo}
              className={cn(
                "relative flex flex-col gap-1 rounded-md border-2 p-3.5",
                FOCO,
                bloqueada ? "opacity-60" : "cursor-pointer",
                esSuscripcion === valor ? "border-primary bg-primary-subtle" : "border-line bg-card",
              )}
            >
              <input
                type="radio"
                name="tipo-cobro-producto"
                aria-label={titulo}
                checked={esSuscripcion === valor}
                disabled={bloqueada}
                onChange={() => onCambio(valor)}
                className={cn("absolute inset-0 m-0 opacity-0", !bloqueada && "cursor-pointer")}
              />
              <span className="text-[14.5px] font-bold text-ink">{titulo}</span>
              <span className="text-[13px] leading-[1.4] text-ink-secondary">{ayuda}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

type EstadoMercadoPago = { disponible: boolean; conectada: boolean };

/**
 * Si el comercio conectó Mercado Pago, que es quien cobra las suscripciones.
 * null mientras se consulta; "desconocido" si no se pudo: ahí decide la API.
 */
export function useMercadoPago(): EstadoMercadoPago | "desconocido" | null {
  const [estado, setEstado] = useState<EstadoMercadoPago | "desconocido" | null>(null);

  // Se conecta en otra pestaña para no perder el formulario: al volver se consulta de nuevo.
  useEffect(() => {
    const consultar = () =>
      apiFetch("/mercadopago/estado")
        .then((res) => {
          if (!res.ok) throw new Error("sin estado");
          return res.json() as Promise<EstadoMercadoPago>;
        })
        .then(setEstado)
        .catch(() => setEstado((previo) => previo ?? "desconocido"));
    void consultar();
    window.addEventListener("focus", consultar);
    return () => window.removeEventListener("focus", consultar);
  }, []);

  return estado;
}

/** Por qué no se puede crear una suscripción o, si ya lo era, que no se va a poder cobrar. */
export function AvisoMercadoPago({ disponible, yaEsSuscripcion }: Readonly<{ disponible: boolean; yaEsSuscripcion: boolean }>) {
  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-md bg-warning-subtle px-3.5 py-3 text-warning-text">
      <p className="flex-[1_1_200px] text-[13px] leading-[1.5]">
        <strong>Falta conectar Mercado Pago.</strong>{" "}
        {yaEsSuscripcion
          ? "Podés editar esta suscripción, pero para cobrarla vas a necesitar tu cuenta conectada."
          : "Para crear una suscripción necesitás tu cuenta conectada: es quien le cobra a tu cliente en cada período."}
        {!disponible && " La conexión todavía no está disponible."}
      </p>
      {disponible && (
        <Button
          variant="secondary"
          size="sm"
          className="min-h-10"
          onClick={() => window.open(`${API_URL}/mercadopago/conectar`, "_blank", "noopener")}
        >
          Conectar
        </Button>
      )}
    </div>
  );
}

/** Cada cuánto se cobra, cuánto, hasta cuándo y si arranca con días gratis. */
export function SeccionSuscripcion({
  suscripcion,
  precio,
  onPrecio,
  onCambio,
}: Readonly<{
  suscripcion: SuscripcionEnEdicion;
  precio: string;
  onPrecio: (precio: string) => void;
  onCambio: (cambios: Partial<SuscripcionEnEdicion>) => void;
}>) {
  const id = useId();
  return (
    <>
      <section aria-label="Suscripción" className="flex flex-col gap-4 rounded-md bg-sunken p-3.5">
        <div role="radiogroup" aria-label="Cada cuánto se cobra">
          <span className={LABEL} aria-hidden="true">
            Cada cuánto se cobra
          </span>
          <div className="flex flex-wrap gap-2">
            {FRECUENCIAS.map(({ valor, texto }) => (
              <label
                key={valor}
                className={cn(
                  "relative inline-flex min-h-11 cursor-pointer items-center rounded-full border px-3.5 text-[13px]",
                  FOCO,
                  suscripcion.frecuencia === valor
                    ? "border-primary bg-primary font-semibold text-primary-on"
                    : "border-line bg-card text-ink hover:border-line-strong",
                )}
              >
                <input
                  type="radio"
                  name="frecuencia-suscripcion"
                  checked={suscripcion.frecuencia === valor}
                  onChange={() => onCambio({ frecuencia: valor })}
                  className={RADIO}
                />
                {texto}
              </label>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor={`${id}-precio`} className={LABEL}>
            Precio de cada cobro
          </label>
          <div className="flex items-center gap-2 text-[13.5px] text-ink-secondary">
            <span>$</span>
            <CampoNumero
              id={`${id}-precio`}
              decimales
              value={precio}
              placeholder="0"
              onValueChange={onPrecio}
              aria-describedby={`${id}-precio-ayuda`}
              className={cn(INPUT, "w-[180px] min-w-0")}
            />
            <span>{periodoDe(suscripcion.frecuencia)}</span>
          </div>
          <p id={`${id}-precio-ayuda`} className="mt-1.5 text-[12.5px] leading-[1.5] text-ink-secondary">
            En pesos. Si lo cambiás, vale para los nuevos: los que ya están suscriptos siguen con su precio.
          </p>
        </div>

        <div>
          <div role="radiogroup" aria-label="Duración">
            <span className={LABEL} aria-hidden="true">
              Duración
            </span>
            <div className="flex gap-1 rounded-md border border-line bg-card p-1">
              {(
                [
                  [false, "Hasta que cancele"],
                  [true, "Cantidad fija"],
                ] as const
              ).map(([limitada, texto]) => (
                <label
                  key={texto}
                  className={cn(
                    "relative grid min-h-10 flex-1 cursor-pointer place-items-center rounded-sm px-2 text-center text-[13.5px] font-semibold",
                    FOCO,
                    suscripcion.limitada === limitada ? "bg-sunken text-ink shadow-sm" : "text-ink-secondary",
                  )}
                >
                  <input
                    type="radio"
                    name="duracion-suscripcion"
                    checked={suscripcion.limitada === limitada}
                    onChange={() => onCambio({ limitada })}
                    className={RADIO}
                  />
                  {texto}
                </label>
              ))}
            </div>
          </div>
          {suscripcion.limitada && (
            <div className="mt-2.5 flex items-center gap-2 text-[13.5px] text-ink">
              <label htmlFor={`${id}-cobros`}>Termina después de</label>
              <CampoNumero
                id={`${id}-cobros`}
                value={suscripcion.cobros}
                onValueChange={(cobros) => onCambio({ cobros })}
                className={cn(INPUT, "w-[72px]")}
              />
              <span>cobros</span>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2.5">
          <FilaInterruptor
            titulo="Prueba gratis"
            ayuda={suscripcion.prueba ? "El primer cobro llega cuando termina la prueba." : "Apagada: se cobra al suscribirse."}
            checked={suscripcion.prueba}
            onChange={(prueba) => onCambio({ prueba })}
          />
          {suscripcion.prueba && (
            <div className="flex items-center gap-2 text-[13.5px] text-ink">
              <CampoNumero
                id={`${id}-dias`}
                value={suscripcion.dias}
                onValueChange={(dias) => onCambio({ dias })}
                className={cn(INPUT, "w-[72px]")}
              />
              <label htmlFor={`${id}-dias`}>días gratis</label>
            </div>
          )}
        </div>
      </section>
      <p className="text-[12.5px] leading-[1.5] text-ink-secondary">
        El asistente la muestra con su precio y, cuando un cliente la quiere, le pide el email de su cuenta de Mercado Pago y le
        manda el link para contratarla. Si cambiás el precio, vale para los que la contraten desde ahora.
      </p>
    </>
  );
}
