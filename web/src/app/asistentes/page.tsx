"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { CuandoAtiendeDialog } from "@/components/asistentes/CuandoAtiendeDialog";
import { SEGMENTO } from "@/components/preguntas/segmento";
import { useAvisos } from "@/components/ui/Avisos";
import { Badge } from "@/components/ui/Badge";
import { FilaInterruptor } from "@/components/ui/FilaInterruptor";
import {
  guardarAsistentes,
  NOMBRE_ASISTENTE,
  obtenerAsistentes,
  type Asistente,
  type EstadoAsistente,
  type PanelAsistentes,
} from "@/lib/asistentes";
import { cn } from "@/lib/cn";
import { puedeVer, soloLectura } from "@/lib/equipo";
import { ErrorDeApi } from "@/lib/productos";
import { useRequireSession, type Usuario } from "@/lib/session";

const QUE_HACE: Record<Asistente, string> = {
  ventas: "Muestra el catálogo, arma el pedido y lo cobra.",
  soporte: "Resuelve problemas después de la compra: productos, suscripciones y servicios.",
  agenda: "Da turnos, los cambia y los cancela.",
};

const LO_QUE_FALTA = {
  productos: { texto: "Falta cargar productos", enlace: "Cargar productos", href: "/productos" },
  reuniones: { texto: "Falta cargar las reuniones", enlace: "Cargar reuniones", href: "/reuniones" },
  tickets: { texto: "Falta cargar los problemas comunes", enlace: "Cargar problemas comunes", href: "/soporte" },
} as const;

export default function AsistentesPage() {
  const { user, status, refrescar } = useRequireSession();
  if (status !== "authenticated" || !user) return <Cargando />;
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader active="asistentes" user={user} />
      <Asistentes user={user} refrescar={refrescar} />
    </div>
  );
}

function Cargando() {
  return (
    <main className="grid min-h-dvh place-items-center bg-page p-6">
      <p className="text-sm text-muted">Cargando tus asistentes…</p>
    </main>
  );
}

function Asistentes({ user, refrescar }: Readonly<{ user: Usuario; refrescar: () => Promise<void> }>) {
  const { avisar, confirmar } = useAvisos();
  const [panel, setPanel] = useState<PanelAsistentes | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [eligiendo, setEligiendo] = useState<Asistente | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let vigente = true;
    obtenerAsistentes()
      .then((obtenido) => vigente && setPanel(obtenido))
      .catch(() => vigente && setError(true));
    return () => {
      vigente = false;
    };
  }, []);

  if (error) {
    return (
      <main className="w-full flex-1 px-4 py-8 md:px-6 xl:px-8">
        <p role="alert" className="rounded-md bg-danger-subtle px-4 py-3 text-danger-text">
          No pudimos cargar tus asistentes. Probá de nuevo en un rato.
        </p>
      </main>
    );
  }
  if (!panel) return <Cargando />;

  const activos = panel.asistentes.filter((asistente) => asistente.activo);
  const editaPreguntas = puedeVer(user, "catalogo") && !soloLectura(user, "catalogo");

  const guardar = async (asistentes: Asistente[], porDefecto: Asistente, aviso: string): Promise<PanelAsistentes | null> => {
    if (guardando) return null;
    setGuardando(true);
    try {
      const guardado = await guardarAsistentes(asistentes, porDefecto);
      setPanel(guardado);
      // El menú muestra las pantallas de los que están prendidos.
      await refrescar();
      avisar(aviso, "exito");
      return guardado;
    } catch (err) {
      avisar(err instanceof ErrorDeApi ? err.message : "No pudimos guardar los cambios. Probá de nuevo.", "error");
      return null;
    } finally {
      setGuardando(false);
    }
  };

  const cambiar = async ({ id, respuestas }: EstadoAsistente, prender: boolean) => {
    const nombre = NOMBRE_ASISTENTE[id];
    const ids = activos.map((asistente) => asistente.id);
    if (prender) {
      const guardado = await guardar([...ids, id], panel.porDefecto, `${nombre} está prendido.`);
      const estado = guardado?.asistentes.find((asistente) => asistente.id === id);
      // Al volver a prenderlo, las respuestas que lo elegían siguen valiendo.
      if (guardado && editaPreguntas && estado?.respuestas.length === 0 && guardado.porDefecto !== id) setEligiendo(id);
      return;
    }
    if (ids.length === 1) {
      avisar("Dejá al menos un asistente prendido. Para que no conteste nadie, pausalo desde Inicio.", "info");
      return;
    }
    const ok = await confirmar({
      titulo: `¿Apagar ${nombre}?`,
      texto:
        "Deja de atender y sus pantallas se van del menú. Lo que cargaste queda guardado." +
        (respuestas.length > 0 ? " Las respuestas de Preguntas que lo eligen no van a tener efecto." : ""),
      confirmar: "Apagar",
      tono: "cuidado",
    });
    if (ok) await guardar(ids.filter((otro) => otro !== id), panel.porDefecto, `${nombre} está apagado.`);
  };

  const alGuardarPregunta = async (id: Asistente) => {
    setEligiendo(null);
    avisar(`Listo. ${NOMBRE_ASISTENTE[id]} ya sabe cuándo atender.`, "exito");
    try {
      setPanel(await obtenerAsistentes());
    } catch {
      avisar("La pregunta se guardó, pero no pudimos actualizar esta pantalla. Recargala.", "error");
    }
  };

  return (
    <main className="w-full flex-1 px-4 pt-6 pb-16 md:px-6 md:pt-8 xl:px-8">
      <div className="flex max-w-[860px] flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-[30px] leading-tight font-extrabold text-ink">Tus asistentes</h1>
          <p className="text-ink-secondary">Atienden todos en el mismo WhatsApp. Prendé los que necesites.</p>
        </div>

        <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-card">
          {panel.asistentes.map((asistente) => (
            <li key={asistente.id} className="px-4 py-4 md:px-5">
              <FilaInterruptor
                titulo={NOMBRE_ASISTENTE[asistente.id]}
                ayuda={QUE_HACE[asistente.id]}
                checked={asistente.activo}
                onChange={(prender) => void cambiar(asistente, prender)}
                className="border-0 bg-transparent p-0"
              />
              {asistente.activo && (
                <Detalle
                  asistente={asistente}
                  cuantos={activos.length}
                  porDefecto={panel.porDefecto === asistente.id}
                  onElegir={editaPreguntas ? () => setEligiendo(asistente.id) : null}
                  verTickets={puedeVer(user, "soporte")}
                />
              )}
            </li>
          ))}
        </ul>

        {activos.length > 1 && (
          <fieldset disabled={guardando} className="rounded-lg border border-line bg-card p-4 md:p-5">
            <legend className="sr-only">Si no queda claro qué necesita</legend>
            <p aria-hidden="true" className="font-display text-[17px] font-bold text-ink">
              Si no queda claro qué necesita
            </p>
            <p className="mt-1 mb-3.5 text-[14px] text-ink-secondary">
              El primer mensaje no siempre alcanza para saber. En ese caso atiende:
            </p>
            <div className="flex flex-wrap gap-2">
              {activos.map(({ id }) => (
                <label key={id} className={SEGMENTO}>
                  <input
                    type="radio"
                    name="por-defecto"
                    className="sr-only"
                    checked={panel.porDefecto === id}
                    onChange={() =>
                      void guardar(
                        activos.map((asistente) => asistente.id),
                        id,
                        `Si no queda claro, atiende ${NOMBRE_ASISTENTE[id]}.`,
                      )
                    }
                  />
                  {NOMBRE_ASISTENTE[id]}
                </label>
              ))}
            </div>
          </fieldset>
        )}
      </div>
      {eligiendo && (
        <CuandoAtiendeDialog
          asistente={eligiendo}
          activos={activos.map(({ id }) => id)}
          onGuardado={() => void alGuardarPregunta(eligiendo)}
          onCerrar={() => setEligiendo(null)}
        />
      )}
    </main>
  );
}

const ENLACE = "font-semibold text-link hover:underline";

/** Cómo está uno prendido: si atiende, con qué respuestas le llegan los clientes y dónde se cambia. */
function Detalle({
  asistente,
  cuantos,
  porDefecto,
  onElegir,
  verTickets,
}: Readonly<{
  asistente: EstadoAsistente;
  cuantos: number;
  porDefecto: boolean;
  /** Abre la pregunta que lo elige; null si no puede editar las preguntas. */
  onElegir: (() => void) | null;
  verTickets: boolean;
}>) {
  const { id, falta, respuestas } = asistente;
  const sinRegla = cuantos > 1 && !porDefecto && respuestas.length === 0;
  const pendiente = falta ? LO_QUE_FALTA[falta] : null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[14px] text-ink-secondary">
      {pendiente ? (
        <Badge tone="warning">{pendiente.texto}</Badge>
      ) : sinRegla ? (
        <Badge tone="warning">Falta elegir cuándo atiende</Badge>
      ) : (
        <Badge tone="success">Atendiendo</Badge>
      )}
      {cuantos > 1 && respuestas.length > 0 && (
        <span>Atiende cuando el cliente responde {respuestas.map((respuesta) => `«${respuesta}»`).join(" o ")}</span>
      )}
      {pendiente && id !== "soporte" && (
        <Link href={pendiente.href} className={ENLACE}>
          {pendiente.enlace}
        </Link>
      )}
      {cuantos > 1 && onElegir && (
        <button
          type="button"
          aria-label={`${respuestas.length > 0 ? "Cambiar" : "Elegir"} cuándo atiende ${NOMBRE_ASISTENTE[id]}`}
          onClick={onElegir}
          className={cn(ENLACE, "cursor-pointer")}
        >
          {respuestas.length > 0 ? "Cambiar" : "Elegir cuándo atiende"}
        </button>
      )}
      {id === "soporte" && verTickets && (
        <Link href="/soporte" className={ENLACE}>
          {pendiente?.enlace ?? "Configurar problemas comunes"}
        </Link>
      )}
    </div>
  );
}
