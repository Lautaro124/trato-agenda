"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { EditorTipo } from "@/components/soporte/EditorTipo";
import { ListaTickets } from "@/components/soporte/ListaTickets";
import { useAvisos } from "@/components/ui/Avisos";
import { Button } from "@/components/ui/Button";
import { tiene } from "@/lib/asistentes";
import { cn } from "@/lib/cn";
import { ErrorDeApi } from "@/lib/productos";
import { useRequireSession } from "@/lib/session";
import { guardarTipos, MAX_TIPOS_TICKET, obtenerTickets, obtenerTipos, problemaDeTipo, tipoNuevo, type TipoTicket } from "@/lib/soporte";

export default function SoportePage() {
  const { user, status } = useRequireSession();
  const router = useRouter();
  const conSoporte = tiene(user, "soporte");

  useEffect(() => {
    if (status === "authenticated" && user && !conSoporte) router.replace(user.miembro ? "/inicio" : "/asistentes");
  }, [status, user, conSoporte, router]);

  if (status !== "authenticated" || !user || !conSoporte) return <Cargando />;
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader active="soporte" user={user} />
      <Soporte />
    </div>
  );
}

function Cargando() {
  return (
    <main className="grid min-h-dvh place-items-center bg-page p-6">
      <p className="text-sm text-muted">Cargando los tickets…</p>
    </main>
  );
}

const PESTANA =
  "min-h-11 cursor-pointer border-b-2 px-1 text-[15px] font-semibold aria-pressed:border-primary aria-pressed:text-ink";

function Soporte() {
  const { avisar, confirmar } = useAvisos();
  const [guardados, setGuardados] = useState<TipoTicket[] | null>(null);
  const [tipos, setTipos] = useState<TipoTicket[]>([]);
  const [elegido, setElegido] = useState<string | null>(null);
  const [vista, setVista] = useState<"tipos" | "tickets">("tipos");
  const [abiertos, setAbiertos] = useState(0);
  const [guardando, setGuardando] = useState(false);
  const [problema, setProblema] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const contarAbiertos = useCallback((cantidad: number) => setAbiertos(cantidad), []);

  useEffect(() => {
    let vigente = true;
    obtenerTipos()
      .then((lista) => {
        if (!vigente) return;
        setGuardados(lista);
        setTipos(lista);
        setElegido(lista[0]?.id ?? null);
      })
      .catch(() => vigente && setError(true));
    // Sólo para el número de la pestaña: sin él se configura igual.
    obtenerTickets("abierto")
      .then((listado) => vigente && setAbiertos(listado.abiertos))
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, []);

  const hayCambios = guardados !== null && JSON.stringify(tipos) !== JSON.stringify(guardados);

  // Avisa antes de cerrar la pestaña con cambios sin guardar.
  useEffect(() => {
    if (!hayCambios) return;
    const avisarAlSalir = (evento: BeforeUnloadEvent) => evento.preventDefault();
    window.addEventListener("beforeunload", avisarAlSalir);
    return () => window.removeEventListener("beforeunload", avisarAlSalir);
  }, [hayCambios]);

  if (error) {
    return (
      <main className="w-full flex-1 px-4 py-8 md:px-6 xl:px-8">
        <p role="alert" className="rounded-md bg-danger-subtle px-4 py-3 text-danger-text">
          No pudimos cargar los tickets. Probá de nuevo en un rato.
        </p>
      </main>
    );
  }
  if (guardados === null) return <Cargando />;

  const actual = tipos.find((tipo) => tipo.id === elegido) ?? null;

  const agregar = () => {
    const nuevo = tipoNuevo();
    setTipos([...tipos, nuevo]);
    setElegido(nuevo.id);
  };

  const eliminar = async (tipo: TipoTicket) => {
    const ok = await confirmar({
      titulo: `¿Eliminar «${tipo.nombre.trim() || "este tipo de ticket"}»?`,
      texto:
        "Los tickets que ya se abrieron quedan como están. Se aplica cuando guardás." +
        (tipos.length === 1 ? " Es el único que tenés: sin tipos de ticket, Soporte no atiende." : ""),
      confirmar: "Eliminar",
      tono: "peligro",
    });
    if (!ok) return;
    const restantes = tipos.filter((otro) => otro.id !== tipo.id);
    setProblema(null);
    setTipos(restantes);
    setElegido(restantes[0]?.id ?? null);
  };

  const guardar = async () => {
    const conProblema = tipos.find((tipo) => problemaDeTipo(tipo) !== null);
    if (conProblema) {
      setElegido(conProblema.id);
      setProblema(problemaDeTipo(conProblema));
      return;
    }
    setGuardando(true);
    try {
      const lista = await guardarTipos(tipos);
      setGuardados(lista);
      setTipos(lista);
      if (lista.length > 0) avisar("Guardado. Soporte ya lo usa.", "exito");
      else avisar("Guardado. Soporte no atiende hasta que cargues un tipo de ticket.", "info");
    } catch (err) {
      setProblema(err instanceof ErrorDeApi ? err.message : "No pudimos guardar los cambios. Probá de nuevo.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <main className="w-full flex-1 px-4 pt-6 pb-16 md:px-6 md:pt-8 xl:px-8">
      <div className="flex max-w-[1160px] flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex max-w-[600px] flex-[1_1_320px] flex-col gap-1">
            <h1 className="font-display text-[30px] leading-tight font-extrabold text-ink">Tickets</h1>
            <p className="text-ink-secondary">Qué problemas atiende Soporte y qué necesita para cada uno.</p>
          </div>
          {vista === "tipos" && (
            <Button onClick={() => void guardar()} disabled={!hayCambios || guardando} className="min-h-11">
              {guardando ? "Guardando…" : "Guardar"}
            </Button>
          )}
        </div>

        <div role="group" aria-label="Qué ver" className="flex gap-6 border-b border-line">
          <button type="button" aria-pressed={vista === "tipos"} onClick={() => setVista("tipos")} className={cn(PESTANA, "border-transparent text-ink-secondary")}>
            Tipos de ticket
          </button>
          <button type="button" aria-pressed={vista === "tickets"} onClick={() => setVista("tickets")} className={cn(PESTANA, "border-transparent text-ink-secondary")}>
            {abiertos > 0 ? `De tus clientes (${abiertos})` : "De tus clientes"}
          </button>
        </div>

        {vista === "tickets" ? (
          <ListaTickets onAbiertos={contarAbiertos} />
        ) : (
          <>
            {problema && (
              <p role="alert" className="rounded-md bg-danger-subtle px-4 py-3 text-[14px] font-semibold text-danger-text">
                {problema}
              </p>
            )}
            <div className="grid items-start gap-5 md:grid-cols-[260px_minmax(0,1fr)]">
              <div className="flex flex-col gap-1">
                <ul aria-label="Tipos de ticket" className="flex flex-col gap-1">
                  {tipos.map((tipo) => (
                    <li key={tipo.id}>
                      <button
                        type="button"
                        aria-current={tipo.id === elegido ? "true" : undefined}
                        onClick={() => {
                          setProblema(null);
                          setElegido(tipo.id);
                        }}
                        className={cn(
                          "min-h-11 w-full cursor-pointer rounded-md px-3 py-2 text-left text-[14.5px] break-words",
                          tipo.id === elegido ? "bg-primary-subtle font-semibold text-primary-active" : "text-ink hover:bg-sunken",
                        )}
                      >
                        {tipo.nombre.trim() || "Sin nombre"}
                      </button>
                    </li>
                  ))}
                </ul>
                {tipos.length < MAX_TIPOS_TICKET && (
                  <Button variant="ghost" onClick={agregar} className="min-h-11 self-start">
                    + Nuevo tipo de ticket
                  </Button>
                )}
              </div>
              {actual ? (
                <section aria-label={actual.nombre.trim() || "Tipo de ticket nuevo"} className="min-w-0 rounded-lg border border-line bg-card p-4 md:p-6">
                  <EditorTipo
                    key={actual.id}
                    tipo={actual}
                    onCambio={(cambiado) => {
                      setProblema(null);
                      setTipos(tipos.map((tipo) => (tipo.id === cambiado.id ? cambiado : tipo)));
                    }}
                    onEliminar={() => void eliminar(actual)}
                  />
                </section>
              ) : (
                <p className="text-ink-secondary">
                  Cargá al menos un tipo de ticket, con los problemas que tienen tus clientes. Hasta entonces, Soporte no atiende.
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </main>
  );
}
