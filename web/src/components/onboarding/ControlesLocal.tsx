"use client";

import { useState } from "react";
import type { LocalState } from "@/app/contanos/useLocal";
import { ControlesSimples, franjaComun } from "@/components/cuenta/SemanaSimple";
import { cn } from "@/lib/cn";
import {
  HORAS_LOCAL,
  LARGO_MAX_COMO_LLEGAR,
  LARGO_MAX_DIRECCION,
  LARGO_MAX_EMAIL,
  LARGO_MAX_ENLACE,
  LARGO_MAX_WEB,
  type CamposContacto,
} from "@/lib/local";
import { INPUT } from "./controles";
import { EditorSemana, TEXTOS_LOCAL } from "./EditorSemana";

/** Controles del local a la calle: el paso "Tu local" de /contanos y la sección de /cuenta. */

/**
 * La dirección y el link de Google Maps: lo que tienen en común el local de
 * un comercio y el lugar de los turnos (`ControlesLugar`).
 */
export function CamposDireccion({
  local,
  placeholder = "Ej.: Av. Corrientes 1234, CABA",
}: Readonly<{ local: LocalState; placeholder?: string }>) {
  return (
    <>
      <div>
        <label htmlFor="local-direccion" className="mb-2 block text-[13px] font-semibold text-ink-secondary">
          Dirección
        </label>
        <input
          id="local-direccion"
          value={local.direccion}
          onChange={(e) => local.setDireccion(e.target.value)}
          maxLength={LARGO_MAX_DIRECCION}
          autoComplete="street-address"
          placeholder={placeholder}
          className={INPUT}
        />
        {local.problemas.direccion && (
          <p role="alert" className="mt-1.5 text-[12.5px] text-danger-text">
            {local.problemas.direccion}
          </p>
        )}
      </div>

      <div>
        <label htmlFor="local-enlace" className="mb-2 block text-[13px] font-semibold text-ink-secondary">
          Link de Google Maps <span className="font-normal text-muted">(opcional)</span>
        </label>
        <input
          id="local-enlace"
          type="url"
          inputMode="url"
          value={local.enlaceUbicacion}
          onChange={(e) => local.setEnlaceUbicacion(e.target.value)}
          maxLength={LARGO_MAX_ENLACE}
          autoComplete="url"
          placeholder="https://maps.app.goo.gl/…"
          className={INPUT}
        />
        {local.problemas.enlace ? (
          <p role="alert" className="mt-1.5 text-[12.5px] text-danger-text">
            {local.problemas.enlace}
          </p>
        ) : (
          <p className="mt-1.5 text-[12.5px] text-ink-secondary">
            El asistente lo manda cuando te preguntan cómo llegar.
          </p>
        )}
      </div>
    </>
  );
}

const ETIQUETA = "mb-2 block text-[13px] font-semibold text-ink-secondary";

/**
 * Los horarios del local en /cuenta: la versión simple (los mismos días y
 * horario para todos) y, si hace falta, el editor día por día.
 */
function HorariosDelLocal({ local }: Readonly<{ local: LocalState }>) {
  const comun = franjaComun(local.horarios.semana);
  const [porDia, setPorDia] = useState(() => comun === null);
  if (porDia || !comun) {
    return (
      <div className="flex flex-col gap-3">
        <EditorSemana semana={local.horarios} leyenda="Horarios del local" textos={TEXTOS_LOCAL} horas={HORAS_LOCAL} />
        {comun && (
          <button type="button" onClick={() => setPorDia(false)} className="self-start text-[13px] font-semibold text-link">
            Usar el mismo horario todos los días
          </button>
        )}
      </div>
    );
  }
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2 text-[13px] font-semibold text-ink-secondary">Horarios del local</legend>
      <ControlesSimples semana={local.horarios} franja={comun} horas={HORAS_LOCAL} textos={TEXTOS_LOCAL} />
      <button type="button" onClick={() => setPorDia(true)} className="self-start text-[13px] font-semibold text-link">
        Poner horarios distintos según el día
      </button>
    </fieldset>
  );
}

const CAMPOS_CONTACTO: Array<{
  campo: keyof CamposContacto;
  etiqueta: string;
  placeholder: string;
  tipo: "url" | "text" | "tel" | "email";
  autoComplete: string;
  maxLength: number;
}> = [
  { campo: "web", etiqueta: "Página web", placeholder: "https://tunegocio.com.ar", tipo: "url", autoComplete: "url", maxLength: LARGO_MAX_WEB },
  { campo: "instagram", etiqueta: "Instagram", placeholder: "@tunegocio", tipo: "text", autoComplete: "off", maxLength: 31 },
  { campo: "telefono", etiqueta: "Teléfono del local", placeholder: "011 4555-1234", tipo: "tel", autoComplete: "tel", maxLength: 25 },
  { campo: "email", etiqueta: "Email de contacto", placeholder: "hola@tunegocio.com.ar", tipo: "email", autoComplete: "email", maxLength: LARGO_MAX_EMAIL },
];

/** Web, Instagram, teléfono y email del negocio: el asistente los pasa sólo si el cliente los pide. */
function CamposContactoNegocio({ local }: Readonly<{ local: LocalState }>) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-[13px] font-semibold text-ink-secondary">
        Otros canales <span className="font-normal text-muted">(opcionales)</span>
      </legend>
      <p className="-mt-1 mb-1 text-[12.5px] text-ink-secondary">
        Tu asistente los pasa si un cliente los pide; la venta sigue por WhatsApp.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        {CAMPOS_CONTACTO.map((campo) => {
          const id = `local-${campo.campo}`;
          const problema = local.problemas.contacto[campo.campo];
          return (
            <div key={campo.campo}>
              <label htmlFor={id} className={ETIQUETA}>
                {campo.etiqueta}
              </label>
              <input
                id={id}
                type={campo.tipo}
                value={local.contacto[campo.campo]}
                onChange={(e) => local.cambiarContacto({ [campo.campo]: e.target.value })}
                maxLength={campo.maxLength}
                autoComplete={campo.autoComplete}
                placeholder={campo.placeholder}
                aria-invalid={problema ? true : undefined}
                aria-describedby={problema ? `${id}-problema` : undefined}
                className={INPUT}
              />
              {problema && (
                <p id={`${id}-problema`} role="alert" className="mt-1.5 text-[12.5px] text-danger-text">
                  {problema}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

/**
 * Sin `conContacto` (el onboarding) muestra sólo el local; /cuenta suma cómo
 * llegar y los otros canales del negocio.
 */
export function ControlesLocal({ local, conContacto = false }: Readonly<{ local: LocalState; conContacto?: boolean }>) {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <span id="tiene-local" className="text-[13px] font-semibold text-ink-secondary">
          ¿Tenés local a la calle?
        </span>
        <div
          role="radiogroup"
          aria-labelledby="tiene-local"
          className="grid grid-cols-2 gap-0.5 self-start rounded-md bg-sunken p-[3px]"
        >
          {[
            { valor: true, label: "Sí, tengo local" },
            { valor: false, label: "No, vendo sólo online" },
          ].map((opcion) => {
            const activo = local.tieneLocal === opcion.valor;
            return (
              <button
                key={opcion.label}
                type="button"
                role="radio"
                aria-checked={activo}
                onClick={() => local.setTieneLocal(opcion.valor)}
                className={cn(
                  "min-h-10 cursor-pointer rounded-sm px-3.5 py-1.5 text-[13px] leading-tight text-balance",
                  activo ? "bg-card font-bold text-ink shadow-sm" : "text-ink-secondary hover:text-ink",
                )}
              >
                {opcion.label}
              </button>
            );
          })}
        </div>
      </div>

      {local.tieneLocal && (
        <>
          <CamposDireccion local={local} />

          {conContacto && (
            <div>
              <label htmlFor="local-como-llegar" className={ETIQUETA}>
                Cómo llegar <span className="font-normal text-muted">(opcional)</span>
              </label>
              <input
                id="local-como-llegar"
                value={local.comoLlegar}
                onChange={(e) => local.setComoLlegar(e.target.value)}
                maxLength={LARGO_MAX_COMO_LLEGAR}
                placeholder="Ej.: entre Mitre y Perón, timbre B"
                className={INPUT}
              />
            </div>
          )}

          {conContacto ? (
            <HorariosDelLocal local={local} />
          ) : (
            <EditorSemana
              semana={local.horarios}
              leyenda="Horarios del local"
              textos={TEXTOS_LOCAL}
              horas={HORAS_LOCAL}
            />
          )}

          <div className="flex items-start gap-2.5 rounded-md border border-line bg-card px-3.5 py-3">
            <input
              id="local-retiro"
              type="checkbox"
              checked={local.retiroEnLocal}
              onChange={(e) => local.setRetiroEnLocal(e.target.checked)}
              aria-describedby="local-retiro-ayuda"
              className="mt-0.5 size-[18px] flex-none cursor-pointer accent-[var(--color-semantic-primary-default)]"
            />
            <span className="flex flex-col gap-0.5">
              <label htmlFor="local-retiro" className="cursor-pointer text-[14px] font-semibold text-ink">
                Se pueden retirar las compras en el local
              </label>
              <span id="local-retiro-ayuda" className="text-[13px] leading-[1.5] text-ink-secondary">
                Si no lo tildás, el asistente no ofrece retiro y la entrega la coordinás vos.
              </span>
            </span>
          </div>
        </>
      )}

      {conContacto && <CamposContactoNegocio local={local} />}
    </div>
  );
}
