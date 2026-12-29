"use client";

import { useId, useState } from "react";
import { INPUT, LABEL } from "@/components/productos/EditorProducto";
import { SEGMENTO } from "@/components/preguntas/segmento";
import { Button } from "@/components/ui/Button";
import { chip } from "@/components/ui/chip";
import {
  AMBITOS_TICKET,
  DATOS_TICKET,
  LARGOS_SOPORTE,
  MAX_CASOS,
  MAX_DATOS_PROPIOS,
  yaSePide,
  type CasoComun,
  type TipoTicket,
} from "@/lib/soporte";

const TITULO = "font-display text-[17px] font-bold text-ink";
const AYUDA = "mt-0.5 mb-3 text-[14px] text-ink-secondary";

const AL_COMPLETAR = [
  { id: "pasar", titulo: "Te pasa la charla a vos" },
  { id: "avisar", titulo: "Te avisa y sigue atendiendo" },
] as const;

function Cruz() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

/** Todo lo de un problema común (un tipo de ticket): para qué es, con qué se prueba antes y qué hace falta para abrirlo. */
export function EditorTipo({
  tipo,
  onCambio,
  onEliminar,
}: Readonly<{ tipo: TipoTicket; onCambio: (tipo: TipoTicket) => void; onEliminar: () => void }>) {
  const id = useId();
  const cambiar = (cambio: Partial<TipoTicket>) => onCambio({ ...tipo, ...cambio });
  const alternar = <T,>(lista: T[], valor: T) => (lista.includes(valor) ? lista.filter((otro) => otro !== valor) : [...lista, valor]);
  const cambiarCaso = (indice: number, cambio: Partial<CasoComun>) =>
    cambiar({ casos: tipo.casos.map((caso, i) => (i === indice ? { ...caso, ...cambio } : caso)) });

  return (
    <div className="flex flex-col gap-7">
      <div>
        <label htmlFor={`${id}-nombre`} className={LABEL}>
          Cómo se llama
        </label>
        <input
          id={`${id}-nombre`}
          value={tipo.nombre}
          maxLength={LARGOS_SOPORTE.nombre}
          placeholder="Ej.: Llegó dañado"
          onChange={(e) => cambiar({ nombre: e.target.value })}
          className={INPUT}
        />
      </div>

      <fieldset>
        <legend className={LABEL}>Para problemas con</legend>
        <div className="flex flex-wrap gap-2">
          {AMBITOS_TICKET.map((ambito) => (
            <label key={ambito.id} className={SEGMENTO}>
              <input
                type="checkbox"
                className="sr-only"
                checked={tipo.ambitos.includes(ambito.id)}
                onChange={() => cambiar({ ambitos: alternar(tipo.ambitos, ambito.id) })}
              />
              {ambito.titulo}
            </label>
          ))}
        </div>
      </fieldset>

      <section aria-labelledby={`${id}-casos`}>
        <h3 id={`${id}-casos`} className={TITULO}>
          Casos comunes
        </h3>
        <p className={AYUDA}>Prueba con esto primero. Si se resuelve, no abre el ticket.</p>
        <ul className="flex flex-col gap-3 empty:hidden">
          {tipo.casos.map((caso, indice) => (
            <li key={indice} className="flex items-start gap-2 rounded-md border border-line bg-page p-3">
              <div className="grid min-w-0 flex-1 gap-3 md:grid-cols-2">
                <div>
                  <label htmlFor={`${id}-dice-${indice}`} className={LABEL}>
                    Si el cliente dice
                  </label>
                  <textarea
                    id={`${id}-dice-${indice}`}
                    rows={2}
                    maxLength={LARGOS_SOPORTE.dice}
                    placeholder="Ej.: No enciende"
                    value={caso.dice}
                    onChange={(e) => cambiarCaso(indice, { dice: e.target.value })}
                    className={INPUT}
                  />
                </div>
                <div>
                  <label htmlFor={`${id}-responde-${indice}`} className={LABEL}>
                    Le responde
                  </label>
                  <textarea
                    id={`${id}-responde-${indice}`}
                    rows={2}
                    maxLength={LARGOS_SOPORTE.responde}
                    placeholder="Ej.: Cargalo una hora y probá de nuevo"
                    value={caso.responde}
                    onChange={(e) => cambiarCaso(indice, { responde: e.target.value })}
                    className={INPUT}
                  />
                </div>
              </div>
              <button
                type="button"
                aria-label={`Quitar el caso ${indice + 1}`}
                onClick={() => cambiar({ casos: tipo.casos.filter((_, i) => i !== indice) })}
                className="grid size-11 flex-none cursor-pointer place-items-center rounded-md text-ink-secondary hover:bg-sunken hover:text-ink"
              >
                <Cruz />
              </button>
            </li>
          ))}
        </ul>
        {tipo.casos.length < MAX_CASOS && (
          <Button
            variant="ghost"
            onClick={() => cambiar({ casos: [...tipo.casos, { dice: "", responde: "" }] })}
            className="mt-2 -ml-2 min-h-11"
          >
            + Agregar caso
          </Button>
        )}
      </section>

      <section aria-labelledby={`${id}-datos`}>
        <h3 id={`${id}-datos`} className={TITULO}>
          Qué le pide al cliente
        </h3>
        <p className={AYUDA}>El ticket no se abre hasta tener todo lo marcado.</p>
        <div className="flex flex-wrap gap-2">
          {DATOS_TICKET.map((dato) => {
            const marcado = tipo.datos.includes(dato.id);
            return (
              <button
                key={dato.id}
                type="button"
                aria-pressed={marcado}
                onClick={() => cambiar({ datos: alternar(tipo.datos, dato.id) })}
                className={`${chip(marcado)} min-h-11 md:min-h-0`}
              >
                {dato.titulo}
              </button>
            );
          })}
          {tipo.otros.map((otro) => (
            <span
              key={otro}
              className="inline-flex max-w-full items-center rounded-full border border-primary bg-primary pl-3 text-[13px] font-semibold text-primary-on"
            >
              <span className="truncate">{otro}</span>
              <button
                type="button"
                aria-label={`Quitar ${otro}`}
                onClick={() => cambiar({ otros: tipo.otros.filter((dato) => dato !== otro) })}
                className="grid size-9 flex-none cursor-pointer place-items-center rounded-full"
              >
                <Cruz />
              </button>
            </span>
          ))}
        </div>
        {tipo.otros.length < MAX_DATOS_PROPIOS && (
          <AgregarDato repetido={(dato) => yaSePide(tipo, dato)} onAgregar={(dato) => cambiar({ otros: [...tipo.otros, dato] })} />
        )}
      </section>

      <fieldset>
        <legend className={LABEL}>Cuando el ticket está completo</legend>
        <div className="flex flex-wrap gap-2">
          {AL_COMPLETAR.map((opcion) => (
            <label key={opcion.id} className={SEGMENTO}>
              <input
                type="radio"
                name={`${id}-completo`}
                className="sr-only"
                checked={tipo.alCompletar === opcion.id}
                onChange={() => cambiar({ alCompletar: opcion.id })}
              />
              {opcion.titulo}
            </label>
          ))}
        </div>
      </fieldset>

      <Button variant="ghost" onClick={onEliminar} className="min-h-11 self-start text-danger-text hover:bg-danger-subtle">
        Eliminar problema común
      </Button>
    </div>
  );
}

function AgregarDato({ repetido, onAgregar }: Readonly<{ repetido: (dato: string) => boolean; onAgregar: (dato: string) => void }>) {
  const id = useId();
  const [dato, setDato] = useState("");
  const limpio = dato.trim().replace(/\s+/g, " ");
  const yaEsta = limpio !== "" && repetido(limpio);

  const agregar = () => {
    if (!limpio || yaEsta) return;
    onAgregar(limpio);
    setDato("");
  };

  return (
    <div className="mt-4 max-w-[460px]">
      <label htmlFor={id} className={LABEL}>
        Pedirle algo más
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          value={dato}
          maxLength={LARGOS_SOPORTE.dato}
          placeholder="Ej.: Número de serie"
          aria-describedby={yaEsta ? `${id}-repetido` : undefined}
          onChange={(e) => setDato(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            agregar();
          }}
          className={INPUT}
        />
        <Button variant="secondary" onClick={agregar} disabled={!limpio || yaEsta} className="min-h-11">
          Agregar
        </Button>
      </div>
      {yaEsta && (
        <p id={`${id}-repetido`} role="status" className="mt-1.5 text-[13px] text-ink-secondary">
          Ya está en la lista.
        </p>
      )}
    </div>
  );
}
