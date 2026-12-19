"use client";

import type { SemanaState } from "@/app/contanos/useSemana";
import type { TextosSemana } from "@/components/onboarding/EditorSemana";
import { cn } from "@/lib/cn";
import { DIAS_SEMANA, NOMBRE_DIA, type DiaSemana, type SemanaEnPantalla } from "@/lib/local";

/** Una sola franja igual para todos los días que atiende, o null si hay días con horarios distintos. */
export function franjaComun(semana: SemanaEnPantalla): { desde: string; hasta: string } | null {
  const abiertos = DIAS_SEMANA.filter((dia) => semana[dia].abierto);
  if (abiertos.length === 0) return semana.lun.franjas[0] ?? null;
  const [primera] = semana[abiertos[0]].franjas;
  const iguales = abiertos.every((dia) => {
    const franjas = semana[dia].franjas;
    return franjas.length === 1 && franjas[0].desde === primera.desde && franjas[0].hasta === primera.hasta;
  });
  return iguales ? primera : null;
}

/** Las horas "HH:MM" como porcentaje del día, para la vista de la semana. */
function enElDia(hora: string): number {
  const [h, m] = hora.split(":").map(Number);
  return ((h * 60 + m) / (24 * 60)) * 100;
}

/** La semana a simple vista: una barra por día con las franjas en que atiende. */
export function VistaSemana({ semana }: Readonly<{ semana: SemanaEnPantalla }>) {
  return (
    <div aria-hidden="true" className="rounded-md border border-line bg-page p-3.5">
      <div className="mb-2 flex justify-between pl-9 text-[11px] text-muted">
        <span>0 h</span>
        <span>12 h</span>
        <span>24 h</span>
      </div>
      <ul className="flex flex-col gap-1.5">
        {DIAS_SEMANA.map((dia) => (
          <li key={dia} className="flex items-center gap-2">
            <span className="w-7 text-[11.5px] font-semibold text-ink-secondary">{NOMBRE_DIA[dia].slice(0, 3)}</span>
            <span className="relative h-3 flex-1 rounded-full bg-sunken">
              {semana[dia].abierto &&
                semana[dia].franjas.map((franja) => {
                  const izquierda = enElDia(franja.desde);
                  // Una franja nocturna se dibuja hasta la medianoche.
                  const fin = franja.hasta > franja.desde ? enElDia(franja.hasta) : 100;
                  return (
                    <span
                      key={franja.desde}
                      className="absolute inset-y-0 rounded-full bg-primary"
                      style={{ left: `${izquierda}%`, width: `${Math.max(fin - izquierda, 1)}%` }}
                    />
                  );
                })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const SELECT_HORA =
  "rounded-md border border-line bg-card px-3 py-2 text-[14px] text-ink outline-none focus:border-[var(--color-semantic-border-focus)]";

function conMayuscula(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/**
 * La versión simple de una semana: los días con un toque y una sola franja
 * igual para todos. La usan el horario de atención y los horarios del local;
 * con días distintos, cada uno vuelve al editor día por día (EditorSemana).
 */
export function ControlesSimples({
  semana,
  franja,
  horas,
  textos,
}: Readonly<{
  semana: SemanaState;
  franja: { desde: string; hasta: string };
  horas: readonly string[];
  textos: TextosSemana;
}>) {
  const fijarFranja = (cambio: Partial<{ desde: string; hasta: string }>) =>
    semana.fijarDias(
      Object.fromEntries(
        DIAS_SEMANA.map((dia) => [dia, { ...semana.semana[dia], franjas: [{ ...franja, ...cambio }] }]),
      ) as SemanaEnPantalla,
    );
  const alternar = (dia: DiaSemana) =>
    semana.fijarDias({ [dia]: { abierto: !semana.semana[dia].abierto, franjas: [{ ...franja }] } });
  const problema = DIAS_SEMANA.map((dia) => semana.problemas[dia]).find(Boolean);
  return (
    <div className="flex flex-col gap-4">
      <fieldset>
        <legend className="mb-2 text-[13px] font-semibold text-ink-secondary">Qué días</legend>
        <div className="flex flex-wrap gap-2">
          {DIAS_SEMANA.map((dia) => {
            const abierto = semana.semana[dia].abierto;
            return (
              <label
                key={dia}
                className={cn(
                  "relative grid size-10 cursor-pointer place-items-center rounded-full border text-[13px] font-bold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--color-semantic-border-focus)]",
                  abierto ? "border-primary bg-primary text-primary-on" : "border-line bg-card text-ink-secondary",
                )}
              >
                <input
                  type="checkbox"
                  checked={abierto}
                  onChange={() => alternar(dia)}
                  aria-label={textos.dia?.(NOMBRE_DIA[dia]) ?? NOMBRE_DIA[dia]}
                  className="absolute inset-0 m-0 cursor-pointer appearance-none opacity-0"
                />
                {NOMBRE_DIA[dia].slice(0, 2)}
              </label>
            );
          })}
        </div>
      </fieldset>
      <div>
        <p className="mb-2 text-[13px] font-semibold text-ink-secondary">En qué horario</p>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={conMayuscula(textos.desde)}
            value={franja.desde}
            onChange={(e) => fijarFranja({ desde: e.target.value })}
            className={SELECT_HORA}
          >
            {horas.map((hora) => (
              <option key={hora}>{hora}</option>
            ))}
          </select>
          <span className="text-[13px] text-muted">a</span>
          <select
            aria-label={conMayuscula(textos.hasta)}
            value={franja.hasta}
            onChange={(e) => fijarFranja({ hasta: e.target.value })}
            className={SELECT_HORA}
          >
            {horas.map((hora) => (
              <option key={hora}>{hora}</option>
            ))}
          </select>
          {franja.hasta < franja.desde && <span className="text-[13px] text-muted">del día siguiente</span>}
        </div>
        {problema && (
          <p role="alert" className="mt-2 text-[12.5px] text-danger-text">
            {problema}
          </p>
        )}
      </div>
    </div>
  );
}
