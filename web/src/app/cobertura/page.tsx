"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { BuscadorLugares } from "@/components/cobertura/BuscadorLugares";
import { ESTADOS, IconoEstado, TONO } from "@/components/cobertura/estados";
import { EditorMapa } from "@/components/cobertura/EditorMapa";
import { useAvisos } from "@/components/ui/Avisos";
import { Button } from "@/components/ui/Button";
import { tiene } from "@/lib/asistentes";
import { cn } from "@/lib/cn";
import {
  BARRIOS_CABA,
  CABA,
  LARGO_MAX_PROXIMAMENTE,
  claveDeLugar,
  guardarCobertura,
  obtenerBarrios,
  obtenerCobertura,
  type AccionSinMarcar,
  type BarrioMapa,
  type Cobertura,
  type EstadoCobertura,
  type Lugar,
} from "@/lib/cobertura";
import type { Ubicacion } from "@/lib/envios";
import { ErrorDeApi } from "@/lib/productos";
import { vendeServicios } from "@/lib/rubro";
import { useRequireSession } from "@/lib/session";

function Cargando() {
  return (
    <main className="grid min-h-dvh place-items-center bg-page p-6">
      <p className="text-sm text-muted">Cargando tu cobertura…</p>
    </main>
  );
}

export default function CoberturaPage() {
  const { user, status } = useRequireSession();
  const router = useRouter();
  const puede = tiene(user, "ventas") && vendeServicios(user);

  // La cobertura es de las cuentas que venden servicios.
  useEffect(() => {
    if (status === "authenticated" && user && !puede) router.replace("/inicio");
  }, [status, user, puede, router]);

  if (status !== "authenticated" || !user || !puede) return <Cargando />;

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader active="cobertura" user={user} />
      <EditorCobertura />
    </div>
  );
}

const IDS_BARRIOS = new Set(BARRIOS_CABA.map((b) => b.id));
const esBarrioDelMapa = (l: Pick<Lugar, "nivel" | "localidadId">) => l.nivel === "localidad" && l.localidadId !== null && IDS_BARRIOS.has(l.localidadId);

/** Lo que respondería el asistente: el mismo sentido que formatearResolucionCobertura en la API. */
function respuestaDe(nombre: string, estado: EstadoCobertura | null, sinMarcar: AccionSinMarcar, desde: string | null): string {
  if (estado === "atiende") return `¡Sí! Trabajamos en ${nombre}. ¿Querés que coordinemos?`;
  if (estado === "proximamente") {
    return `Todavía no llegamos a ${nombre}${desde?.trim() ? `, pero empezamos en ${desde.trim()}` : ", pero estamos por empezar"}. ¿Querés que te avisemos?`;
  }
  if (estado === "no_llega" || sinMarcar === "no_llega") return `Por ahora no trabajamos en ${nombre}. ¡Gracias por escribirnos!`;
  return "Dejame confirmarlo con el equipo y te respondo enseguida.";
}

function EditorCobertura() {
  const { avisar } = useAvisos();
  const [guardada, setGuardada] = useState<Cobertura | null>(null);
  const [borrador, setBorrador] = useState<Cobertura | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pincel, setPincel] = useState<EstadoCobertura>("atiende");
  const [ultimo, setUltimo] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [barrios, setBarrios] = useState<BarrioMapa[] | null>(null);
  const [errorMapa, setErrorMapa] = useState(false);

  useEffect(() => {
    obtenerBarrios()
      .then(setBarrios)
      .catch(() => setErrorMapa(true));
  }, []);

  useEffect(() => {
    obtenerCobertura()
      .then((c) => {
        setGuardada(c);
        setBorrador(c);
      })
      .catch((err) => setError(err instanceof ErrorDeApi ? err.message : "No pudimos cargar tu cobertura."));
  }, []);

  const porClave = useMemo(() => new Map((borrador?.lugares ?? []).map((l) => [claveDeLugar(l), l])), [borrador]);
  const estadosBarrios = useMemo(
    () => new Map((borrador?.lugares ?? []).filter(esBarrioDelMapa).map((l) => [l.localidadId!, l.estado] as const)),
    [borrador],
  );
  const cambios = useMemo(() => JSON.stringify(guardada) !== JSON.stringify(borrador), [guardada, borrador]);

  // Con cambios sin guardar, el navegador pregunta antes de salir.
  useEffect(() => {
    if (!cambios) return;
    const avisarSalida = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", avisarSalida);
    return () => window.removeEventListener("beforeunload", avisarSalida);
  }, [cambios]);

  if (error) {
    return (
      <main className="flex-1 bg-page p-5">
        <p role="alert" className="mx-auto max-w-[1440px] rounded-md bg-danger-subtle px-4 py-3 text-danger-text">
          {error}
        </p>
      </main>
    );
  }
  if (!borrador) return <Cargando />;

  const cambiar = (cambio: Partial<Cobertura>) => setBorrador((actual) => (actual ? { ...actual, ...cambio } : actual));
  const conLugares = (lugares: Lugar[]) => cambiar({ lugares });

  const tocarBarrio = (id: string, nombre: string) => {
    const clave = `localidad:${id}`;
    const actual = porClave.get(clave);
    const resto = borrador.lugares.filter((l) => claveDeLugar(l) !== clave);
    conLugares(
      actual?.estado === pincel
        ? resto
        : [...resto, { nivel: "localidad", provinciaId: CABA, localidadId: id, cp: null, estado: pincel, etiqueta: `${nombre} (Ciudad Autónoma de Buenos Aires)` }],
    );
    setUltimo(clave);
  };

  const marcarTodos = () => {
    const resto = borrador.lugares.filter((l) => !esBarrioDelMapa(l));
    const barrios: Lugar[] = BARRIOS_CABA.map((b) => ({
      nivel: "localidad",
      provinciaId: CABA,
      localidadId: b.id,
      cp: null,
      estado: pincel,
      etiqueta: `${b.nombre} (Ciudad Autónoma de Buenos Aires)`,
    }));
    conLugares([...resto, ...barrios]);
  };

  const elegirLugar = (u: Ubicacion) => {
    const lugar: Lugar = { nivel: u.nivel, provinciaId: u.provinciaId, localidadId: u.localidadId, cp: u.cp, estado: pincel, etiqueta: u.etiqueta };
    const clave = claveDeLugar(lugar);
    conLugares([...borrador.lugares.filter((l) => claveDeLugar(l) !== clave), lugar]);
    setUltimo(clave);
  };

  const guardar = () => {
    if (borrador.zonas.some((z) => !z.nombre.trim())) {
      avisar("Ponele un nombre a cada zona antes de guardar.", "error");
      return;
    }
    setGuardando(true);
    guardarCobertura(borrador)
      .then((c) => {
        setGuardada(c);
        setBorrador(c);
        avisar("Guardamos tu cobertura. El asistente la usa desde el próximo mensaje.", "exito");
      })
      .catch((err) => avisar(err instanceof ErrorDeApi ? err.message : "No pudimos guardar tu cobertura.", "error"))
      .finally(() => setGuardando(false));
  };

  const fueraDelMapa = borrador.lugares.filter((l) => !esBarrioDelMapa(l));
  const cuenta = { atiende: 0, proximamente: 0, no_llega: 0 };
  for (const l of borrador.lugares) cuenta[l.estado] += 1;
  const sinMarcarEnMapa = BARRIOS_CABA.length - estadosBarrios.size;

  const lugarDePrueba = ultimo ? porClave.get(ultimo) : undefined;
  const nombreDePrueba = lugarDePrueba
    ? lugarDePrueba.etiqueta.replace(/\s*\(.*\)$/, "")
    : ultimo
      ? (BARRIOS_CABA.find((b) => `localidad:${b.id}` === ultimo)?.nombre ?? "tu zona")
      : "Palermo";

  return (
    <main className="flex-1 bg-page p-5 pb-28 md:pb-8">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="max-w-[640px]">
            <h1 className="mb-1 font-display text-[27px] leading-[1.15] font-bold tracking-[-0.025em] text-ink">Cobertura</h1>
            <p className="text-sm leading-[1.6] text-ink-secondary">
              Marcá dónde prestás tus servicios. Tu asistente lo usa para responder «¿llegan a mi zona?» sin que tengas que
              contestar vos.
            </p>
          </div>
          <div className="flex items-center gap-3 max-md:hidden">
            {cambios && <span className="text-[13px] font-semibold text-warning-text">Tenés cambios sin guardar</span>}
            <Button onClick={guardar} disabled={!cambios || guardando}>
              {guardando ? "Guardando…" : "Guardar cambios"}
            </Button>
          </div>
        </div>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 text-[14px] font-bold text-ink-secondary">1. Elegí qué querés marcar</legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {ESTADOS.map((e) => (
              <label
                key={e.valor}
                className={cn(
                  "flex min-h-16 cursor-pointer items-center gap-3 rounded-md border-2 px-4 py-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--color-semantic-border-focus)]",
                  pincel === e.valor ? "border-ink-secondary bg-card shadow-md" : "border-line bg-card hover:bg-sunken",
                )}
              >
                <input type="radio" name="pincel" value={e.valor} checked={pincel === e.valor} onChange={() => setPincel(e.valor)} className="sr-only" />
                <span aria-hidden className={cn("grid size-8 flex-none place-items-center rounded-full border", TONO[e.valor], "no-underline")}>
                  <IconoEstado estado={e.valor} size={16} />
                </span>
                <span className="flex flex-col">
                  <span className="text-[15px] font-bold text-ink">{e.titulo}</span>
                  <span className="text-[13px] leading-snug text-ink-secondary">{e.ayuda}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-wrap items-start gap-4">
          <section aria-labelledby="t-mapa" className="flex min-w-0 flex-[999_1_520px] flex-col gap-4 rounded-lg border border-line bg-card p-5 md:p-6">
            <div className="flex flex-col gap-0.5">
              <h2 id="t-mapa" className="text-[14px] font-bold text-ink-secondary">
                2. Marcá en el mapa de la Ciudad
              </h2>
              <p className="text-[13px] text-ink-secondary">Barrios enteros, una zona que dibujás o un radio desde tu base.</p>
            </div>
            {barrios ? (
              <EditorMapa
                barrios={barrios}
                estados={estadosBarrios}
                zonas={borrador.zonas}
                pincel={pincel}
                onTocarBarrio={tocarBarrio}
                onZonas={(zonas) => cambiar({ zonas })}
              />
            ) : (
              <p role={errorMapa ? "alert" : undefined} className="grid min-h-60 place-items-center rounded-md bg-sunken px-4 text-center text-[14px] text-ink-secondary">
                {errorMapa ? "No pudimos cargar el mapa. Recargá la página para intentar de nuevo." : "Cargando el mapa…"}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[12px] text-ink-secondary">Barrios: Buenos Aires Data (GCBA). Norte arriba.</p>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" onClick={marcarTodos}>
                  Marcar todos
                </Button>
                <Button variant="ghost" size="sm" onClick={() => conLugares(fueraDelMapa)}>
                  Desmarcar todos
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-line pt-4">
              <BuscadorLugares marcados={new Set(porClave.keys())} onElegir={elegirLugar} />
              {fueraDelMapa.length > 0 && (
                <ul aria-label="Lugares fuera del mapa" className="flex flex-wrap gap-2">
                  {fueraDelMapa.map((l) => {
                    const clave = claveDeLugar(l);
                    return (
                      <li key={clave} className={cn("inline-flex items-center gap-1.5 rounded-full border py-1 pr-1 pl-3 text-[13px] font-semibold", TONO[l.estado])}>
                        <IconoEstado estado={l.estado} />
                        <span>{l.etiqueta}</span>
                        <select
                          aria-label={`Estado de ${l.etiqueta}`}
                          value={l.estado}
                          onChange={(e) =>
                            conLugares(borrador.lugares.map((x) => (claveDeLugar(x) === clave ? { ...x, estado: e.target.value as EstadoCobertura } : x)))
                          }
                          className="cursor-pointer rounded-full bg-card px-2 py-0.5 text-[12.5px] text-ink no-underline"
                        >
                          {ESTADOS.map((e) => (
                            <option key={e.valor} value={e.valor}>
                              {e.titulo}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          aria-label={`Quitar ${l.etiqueta}`}
                          onClick={() => conLugares(borrador.lugares.filter((x) => claveDeLugar(x) !== clave))}
                          className="grid size-7 cursor-pointer place-items-center rounded-full hover:bg-[rgba(44,44,42,0.08)]"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden>
                            <path d="M18 6 6 18" />
                            <path d="m6 6 12 12" />
                          </svg>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="text-[12.5px] text-ink-secondary">Si un lugar entra en varios, gana el más específico: código postal, después barrio o localidad y por último la provincia.</p>
            </div>
          </section>

          <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
            <section aria-labelledby="t-resumen" className="flex flex-col gap-3 rounded-lg border border-line bg-card p-5">
              <h2 id="t-resumen" className="font-display text-[17px] font-bold text-ink">
                Resumen
              </h2>
              <dl className="flex flex-col gap-1.5">
                {(
                  [
                    { estado: "atiende", nombre: "Atendés", clase: "bg-success-subtle text-success-text" },
                    { estado: "proximamente", nombre: "Próximamente", clase: "bg-warning-subtle text-warning-text" },
                    { estado: "no_llega", nombre: "No llegás", clase: "bg-sunken text-[var(--color-primitive-neutral-700)]" },
                  ] as const
                ).map((fila) => (
                  <div key={fila.estado} className={cn("flex items-center justify-between rounded-md px-3 py-2", fila.clase)}>
                    <dt className="flex items-center gap-2 text-[13.5px] font-semibold">
                      <IconoEstado estado={fila.estado} />
                      {fila.nombre}
                    </dt>
                    <dd className="font-display text-[20px] font-bold">{cuenta[fila.estado]}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-[13px] text-ink-secondary">
                {sinMarcarEnMapa === 1 ? "1 barrio de la Ciudad sin marcar." : `${sinMarcarEnMapa} barrios de la Ciudad sin marcar.`}
                {borrador.zonas.length > 0 &&
                  (borrador.zonas.length === 1 ? " 1 zona o radio." : ` ${borrador.zonas.length} zonas y radios.`)}
              </p>
            </section>

            <fieldset className="flex flex-col gap-2.5 rounded-lg border border-line bg-card p-5">
              <legend className="float-left mb-1 font-display text-[17px] font-bold text-ink">Lo que no marcaste</legend>
              {(
                [
                  { valor: "derivar", titulo: "Te paso la consulta", ayuda: "El asistente le dice al cliente que lo confirmás vos." },
                  { valor: "no_llega", titulo: "Respondo que no llego", ayuda: "Lo trata igual que «No llego»." },
                ] as const
              ).map((o) => (
                <label key={o.valor} className="flex cursor-pointer items-start gap-2.5 text-[14px] leading-snug">
                  <input
                    type="radio"
                    name="sinMarcar"
                    checked={borrador.sinMarcar === o.valor}
                    onChange={() => cambiar({ sinMarcar: o.valor })}
                    className="mt-1 accent-[var(--color-semantic-primary-default)]"
                  />
                  <span>
                    <span className="font-bold text-ink">{o.titulo}</span>
                    <br />
                    <span className="text-ink-secondary">{o.ayuda}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            <section aria-labelledby="t-prueba" className="flex flex-col gap-3 rounded-lg border border-line bg-card p-5">
              <div>
                <h2 id="t-prueba" className="font-display text-[17px] font-bold text-ink">
                  Así responde tu asistente
                </h2>
                <p className="text-[13px] text-ink-secondary">Cambia con el último lugar que marcaste.</p>
              </div>
              <div aria-live="polite" className="flex flex-col gap-2 rounded-md bg-sunken p-3.5">
                <p className="max-w-[85%] self-end rounded-[12px_12px_4px_12px] bg-[#d9f2dd] px-3 py-2 text-[14px] leading-snug text-ink">
                  ¿Llegan a {nombreDePrueba}?
                </p>
                <p className="max-w-[85%] self-start rounded-[12px_12px_12px_4px] bg-card px-3 py-2 text-[14px] leading-snug text-ink shadow-sm">
                  {respuestaDe(nombreDePrueba, lugarDePrueba?.estado ?? (ultimo ? null : "atiende"), borrador.sinMarcar, borrador.proximamenteDesde)}
                </p>
              </div>
              <p className="text-[12px] text-ink-secondary">Es un ejemplo: tu asistente lo dice con sus palabras.</p>
            </section>

            <section aria-labelledby="t-pronto" className="flex flex-col gap-2 rounded-lg border border-line bg-card p-5">
              <h2 id="t-pronto" className="font-display text-[17px] font-bold text-ink">
                Cuando un lugar es «próximamente»
              </h2>
              <label htmlFor="desde" className="text-[13px] font-semibold text-ink-secondary">
                Desde cuándo (opcional)
              </label>
              <input
                id="desde"
                type="text"
                value={borrador.proximamenteDesde ?? ""}
                onChange={(e) => cambiar({ proximamenteDesde: e.target.value || null })}
                maxLength={LARGO_MAX_PROXIMAMENTE}
                placeholder="Ej.: marzo"
                className="min-h-11 rounded-sm border border-line-strong bg-card px-3 text-[15px] text-ink outline-none focus:border-[var(--color-semantic-border-focus)]"
              />
              <p className="text-[12.5px] text-ink-secondary">El asistente lo dice tal cual y no promete otra fecha.</p>
            </section>
          </aside>
        </div>
      </div>
      {cambios && (
        <div className="fixed inset-x-0 bottom-0 z-10 flex items-center justify-between gap-3 border-t border-line bg-card px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] shadow-lg md:hidden">
          <span className="text-[13px] font-semibold text-warning-text">Cambios sin guardar</span>
          <Button onClick={guardar} disabled={guardando}>
            {guardando ? "Guardando…" : "Guardar cambios"}
          </Button>
        </div>
      )}
    </main>
  );
}
