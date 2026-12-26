"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { resumenDeReaccion } from "@/components/preguntas/QuePasa";
import { SEGMENTO } from "@/components/preguntas/segmento";
import { useFocoAlAbrir } from "@/components/preguntas/useFocoAlAbrir";
import { INPUT, LABEL } from "@/components/productos/EditorProducto";
import { Button } from "@/components/ui/Button";
import { chip } from "@/components/ui/chip";
import { ASISTENTES, NOMBRE_ASISTENTE, type Asistente } from "@/lib/asistentes";
import { cn } from "@/lib/cn";
import {
  asistenteDe,
  conAccion,
  conRespuestaPara,
  opcionPara,
  preguntaQueReparte,
  preguntaSugerida,
  puedeFiltrar,
  type BorradorFiltro,
} from "@/lib/pregunta-filtro";
import {
  coherentes,
  guardarPreguntas,
  LARGOS,
  MAX_OPCIONES_POR_RAMA,
  MAX_PREGUNTAS,
  MOMENTOS,
  obtenerPreguntas,
  opcionNueva,
  problemaDe,
  type AccionPregunta,
  type OpcionPregunta,
  type PreguntaPedido,
} from "@/lib/preguntas";
import { ErrorDeApi } from "@/lib/productos";

const ICONO = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const BOTON_ICONO = "grid size-11 flex-none cursor-pointer place-items-center rounded-md text-ink-secondary hover:bg-sunken";
const PIE = "flex flex-none flex-col gap-3 border-t border-line px-5 pt-3.5 pb-5 sm:px-6";
const CUERPO = "flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 pb-5 sm:px-6";

/** Con qué respuesta del cliente atiende un asistente: crea una pregunta o cambia una que ya está. */
export function CuandoAtiendeDialog({
  asistente,
  activos,
  onGuardado,
  onCerrar,
}: Readonly<{ asistente: Asistente; activos: Asistente[]; onGuardado: () => void; onCerrar: () => void }>) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const titulo = useId();
  const [preguntas, setPreguntas] = useState<PreguntaPedido[] | null>(null);
  const [error, setError] = useState(false);
  const [guardando, setGuardando] = useState(false);

  // showModal deja el resto inerte y atrapa el foco; al cerrarse vuelve a quien lo abrió.
  useEffect(() => {
    const el = dialogo.current;
    if (el && !el.open) el.showModal();
    return () => el?.close();
  }, []);

  // Se guarda la lista entera: se parte siempre de la última.
  useEffect(() => {
    let vigente = true;
    obtenerPreguntas()
      .then((lista) => vigente && setPreguntas(lista))
      .catch(() => vigente && setError(true));
    return () => {
      vigente = false;
    };
  }, []);

  return (
    <dialog
      ref={dialogo}
      aria-labelledby={titulo}
      onCancel={(e) => {
        e.preventDefault();
        if (!guardando) onCerrar();
      }}
      className={cn(
        "mt-auto mb-0 w-full max-w-none overflow-hidden rounded-t-[20px] border-0 bg-card p-0 text-ink shadow-lg",
        "sm:m-auto sm:max-w-[560px] sm:rounded-lg",
        "backdrop:bg-[rgba(26,25,23,0.45)]",
        "open:animate-[trato-entrar_200ms_var(--motion-easing-out)] motion-reduce:animate-none",
      )}
    >
      <div className="flex max-h-[calc(100dvh-2.5rem)] flex-col">
        <div className="flex flex-none items-start gap-2 pt-5 pr-3 pb-4 pl-5 sm:pl-6">
          <div className="min-w-0 flex-1">
            <h2 id={titulo} className="pt-1.5 font-display text-[22px] leading-[1.3] font-bold">
              ¿Cuándo atiende {NOMBRE_ASISTENTE[asistente]}?
            </h2>
            <p className="mt-1 text-[15px] text-ink-secondary">
              Se lo preguntamos al cliente y, según lo que responda, lo atiende uno u otro.
            </p>
          </div>
          <button type="button" aria-label="Cerrar" disabled={guardando} onClick={onCerrar} className={BOTON_ICONO}>
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" {...ICONO}>
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        {preguntas ? (
          <Formulario
            asistente={asistente}
            activos={activos}
            preguntas={preguntas}
            guardando={guardando}
            onGuardando={setGuardando}
            onGuardado={onGuardado}
            onCerrar={onCerrar}
          />
        ) : (
          <>
            <div className={CUERPO}>
              {error ? (
                <p role="alert" className="rounded-md bg-danger-subtle px-4 py-3 text-danger-text">
                  No pudimos cargar tus preguntas. Probá de nuevo en un rato.
                </p>
              ) : (
                <p className="text-sm text-muted">Cargando tus preguntas…</p>
              )}
            </div>
            <div className={PIE}>
              <Button variant="secondary" onClick={onCerrar} className="min-h-12 sm:self-end">
                Ahora no
              </Button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}

function Formulario({
  asistente,
  activos,
  preguntas,
  guardando,
  onGuardando,
  onGuardado,
  onCerrar,
}: Readonly<{
  asistente: Asistente;
  activos: Asistente[];
  preguntas: PreguntaPedido[];
  guardando: boolean;
  onGuardando: (guardando: boolean) => void;
  onGuardado: () => void;
  onCerrar: () => void;
}>) {
  const id = useId();
  const elegibles = preguntas.filter(puedeFiltrar);
  const [nueva, setNueva] = useState<BorradorFiltro>(() => ({ pregunta: preguntaSugerida(activos), agregada: null }));
  const [elegida, setElegida] = useState<BorradorFiltro | null>(() => {
    const reparte = preguntaQueReparte(preguntas, asistente);
    return reparte && conRespuestaPara(reparte, asistente);
  });
  const [modo, setModo] = useState<"nueva" | "existente">(elegida ? "existente" : "nueva");
  const [error, setError] = useState<string | null>(null);
  const borrador = modo === "nueva" ? nueva : elegida;

  const cambiar = (pregunta: PreguntaPedido) => {
    setError(null);
    if (modo === "nueva") setNueva({ ...nueva, pregunta });
    else if (elegida) setElegida({ ...elegida, pregunta });
  };

  const guardar = async () => {
    if (!borrador || guardando) return;
    const { pregunta } = borrador;
    let falta = problemaDe(pregunta);
    if (!falta && !pregunta.opciones.some((opcion) => opcion.texto.trim() && asistenteDe(opcion) === asistente)) {
      falta = `Elegí con qué respuesta atiende ${NOMBRE_ASISTENTE[asistente]}.`;
    }
    if (!falta && modo === "nueva" && preguntas.length >= MAX_PREGUNTAS) {
      falta = `Podés tener hasta ${MAX_PREGUNTAS} preguntas. Usá una que ya tengas.`;
    }
    setError(falta);
    if (falta) return;
    const lista = modo === "nueva" ? [pregunta, ...preguntas] : preguntas.map((otra) => (otra.id === pregunta.id ? pregunta : otra));
    onGuardando(true);
    try {
      await guardarPreguntas(coherentes(lista));
      onGuardado();
    } catch (err) {
      setError(err instanceof ErrorDeApi ? err.message : "No pudimos guardar la pregunta. Probá de nuevo.");
      onGuardando(false);
    }
  };

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        void guardar();
      }}
    >
      <fieldset className="flex-none px-5 pb-4 sm:px-6">
        <legend className="sr-only">Qué pregunta usar</legend>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ["nueva", "Crear una pregunta"],
              ["existente", "Usar una que ya tengo"],
            ] as const
          ).map(([valor, texto]) => (
            <label key={valor} className={cn(SEGMENTO, "justify-center py-1 text-center leading-tight")}>
              <input
                type="radio"
                name={`${id}-modo`}
                className="sr-only"
                checked={modo === valor}
                onChange={() => {
                  setModo(valor);
                  setError(null);
                }}
              />
              {texto}
            </label>
          ))}
        </div>
      </fieldset>

      <div className={CUERPO}>
        {modo === "existente" && !elegida && (
          <ListaDePreguntas preguntas={elegibles} onElegir={(pregunta) => setElegida(conRespuestaPara(pregunta, asistente))} />
        )}
        {borrador && (
          <>
            {modo === "existente" && (
              <button
                type="button"
                onClick={() => {
                  setElegida(null);
                  setError(null);
                }}
                className="-my-2 flex min-h-11 flex-none cursor-pointer items-center gap-1 self-start text-[14px] font-semibold text-link hover:underline"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" {...ICONO}>
                  <path d="m15 18-6-6 6-6" />
                </svg>
                Elegir otra
              </button>
            )}
            <EditorFiltro
              key={borrador.pregunta.id}
              borrador={borrador}
              original={preguntas.find((pregunta) => pregunta.id === borrador.pregunta.id) ?? null}
              asistente={asistente}
              activos={activos}
              onCambio={cambiar}
            />
          </>
        )}
      </div>

      <div className={PIE}>
        {error && (
          <p role="alert" className="rounded-md bg-danger-subtle px-3.5 py-2.5 text-[14px] font-semibold text-danger-text">
            {error}
          </p>
        )}
        <div className="flex gap-2.5 sm:justify-end">
          <Button variant="secondary" disabled={guardando} onClick={onCerrar} className="min-h-12 flex-1 sm:flex-none">
            Ahora no
          </Button>
          {borrador && (
            <Button type="submit" disabled={guardando} className="min-h-12 flex-1 sm:flex-none sm:px-7">
              {guardando ? "Guardando…" : "Guardar"}
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}

function ListaDePreguntas({ preguntas, onElegir }: Readonly<{ preguntas: PreguntaPedido[]; onElegir: (pregunta: PreguntaPedido) => void }>) {
  if (preguntas.length === 0) {
    return <p className="text-[14px] text-ink-secondary">Todavía no tenés preguntas con opciones para todos los productos. Creá una.</p>;
  }
  return (
    <>
      <p className="text-[14px] text-ink-secondary">Tocá la que quieras usar. Después la podés cambiar.</p>
      <ul className="flex-none divide-y divide-line overflow-hidden rounded-md border border-line">
        {preguntas.map((pregunta) => (
          <li key={pregunta.id}>
            <button
              type="button"
              onClick={() => onElegir(pregunta)}
              className="flex w-full cursor-pointer items-center gap-3 bg-card px-4 py-3.5 text-left -outline-offset-2 hover:bg-sunken"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[15px] font-semibold break-words">{pregunta.texto}</span>
                <span className="text-[13px] break-words text-ink-secondary">
                  {pregunta.opciones.map((opcion) => opcion.texto).join(", ")} · {MOMENTOS.find(({ id }) => id === pregunta.momento)?.titulo}
                </span>
              </span>
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className="flex-none text-ink-secondary" {...ICONO}>
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function EditorFiltro({
  borrador: { pregunta, agregada },
  original,
  asistente,
  activos,
  onCambio,
}: Readonly<{
  borrador: BorradorFiltro;
  /** Como está guardada; null si es nueva. */
  original: PreguntaPedido | null;
  asistente: Asistente;
  activos: Asistente[];
  onCambio: (pregunta: PreguntaPedido) => void;
}>) {
  const id = useId();
  const [enfocar, setEnfocar] = useState<string | null>(null);
  // La que se agregó va arriba: es la que hay que mirar.
  const opciones = [...pregunta.opciones].sort((a, b) => Number(b.id === agregada) - Number(a.id === agregada));

  const cambiarOpcion = (cambiada: OpcionPregunta) =>
    onCambio({ ...pregunta, opciones: pregunta.opciones.map((opcion) => (opcion.id === cambiada.id ? cambiada : opcion)) });

  const agregar = () => {
    // En una nueva todas eligen a alguien; en una que ya estaba, puede no elegir a nadie.
    const opcion = original ? opcionNueva() : opcionPara(asistente);
    setEnfocar(opcion.id);
    onCambio({ ...pregunta, opciones: [...pregunta.opciones, opcion] });
  };

  /** Lo que ya hacía la opción, para poder dejarla como estaba. */
  const accionPropia = (opcionId: string): AccionPregunta => {
    const accion = original?.opciones.find((opcion) => opcion.id === opcionId)?.reaccion?.accion;
    return accion && accion.tipo !== "asistente" ? accion : { tipo: "seguir" };
  };

  return (
    <>
      <div className="flex-none">
        <label htmlFor={`${id}-texto`} className={LABEL}>
          La pregunta
        </label>
        <input
          id={`${id}-texto`}
          value={pregunta.texto}
          maxLength={LARGOS.texto}
          onChange={(e) => onCambio({ ...pregunta, texto: e.target.value })}
          className={cn(INPUT, "min-h-12 font-semibold")}
        />
      </div>
      <ul className="flex-none divide-y divide-line rounded-md border border-line bg-page">
        {opciones.map((opcion) => (
          <FilaRespuesta
            key={opcion.id}
            opcion={opcion}
            aviso={opcion.id === agregada ? `Agregamos esta respuesta para ${NOMBRE_ASISTENTE[asistente]}` : null}
            enfocar={opcion.id === enfocar}
            activos={activos}
            accionPropia={original ? accionPropia(opcion.id) : null}
            onCambio={cambiarOpcion}
            onQuitar={() => onCambio({ ...pregunta, opciones: pregunta.opciones.filter((otra) => otra.id !== opcion.id) })}
          />
        ))}
      </ul>
      {pregunta.opciones.length < MAX_OPCIONES_POR_RAMA && (
        <Button variant="ghost" onClick={agregar} className="-mt-2 min-h-11 flex-none self-start">
          + Agregar respuesta
        </Button>
      )}
    </>
  );
}

function FilaRespuesta({
  opcion,
  aviso,
  enfocar,
  activos,
  accionPropia,
  onCambio,
  onQuitar,
}: Readonly<{
  opcion: OpcionPregunta;
  aviso: string | null;
  enfocar: boolean;
  activos: Asistente[];
  /** Lo que pasa si no lo atiende otro; null si siempre hay que elegir uno. */
  accionPropia: AccionPregunta | null;
  onCambio: (opcion: OpcionPregunta) => void;
  onQuitar: () => void;
}>) {
  const id = useId();
  const campo = useFocoAlAbrir(enfocar);
  const elegido = asistenteDe(opcion);
  const nombre = opcion.texto.trim() || "sin texto";

  const boton = (activo: boolean, accion: AccionPregunta, texto: ReactNode, clave: string) => (
    <button key={clave} type="button" aria-pressed={activo} onClick={() => onCambio(conAccion(opcion, accion))} className={cn(chip(activo), "min-h-11 px-3.5")}>
      {texto}
    </button>
  );

  return (
    <li className="flex flex-col gap-2 py-3 pr-2 pl-3.5">
      {aviso && <p className="text-[13px] font-bold text-success-text">{aviso}</p>}
      <div className="flex items-center gap-1">
        <label htmlFor={`${id}-texto`} className="w-20 flex-none text-[13px] text-ink-secondary">
          Si responde
        </label>
        <input
          ref={campo}
          id={`${id}-texto`}
          value={opcion.texto}
          maxLength={LARGOS.opcion}
          placeholder="Escribí una respuesta"
          onChange={(e) => onCambio({ ...opcion, texto: e.target.value })}
          className={cn(INPUT, "min-h-11 min-w-0 flex-1")}
        />
        <button type="button" aria-label={`Quitar la respuesta ${nombre}`} onClick={onQuitar} className={BOTON_ICONO}>
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" {...ICONO}>
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <div role="group" aria-label={`Quién atiende la respuesta ${nombre}`} className="flex items-center gap-1">
        <span aria-hidden="true" className="w-20 flex-none text-[13px] text-ink-secondary">
          Lo atiende
        </span>
        <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          {accionPropia &&
            boton(
              elegido === null,
              accionPropia,
              accionPropia.tipo === "seguir" ? "Sin cambios" : resumenDeReaccion({ respuesta: null, accion: accionPropia }, []),
              "propia",
            )}
          {/* Uno apagado se muestra si la respuesta ya lo elegía. */}
          {ASISTENTES.filter((otro) => activos.includes(otro) || otro === elegido).map((otro) =>
            boton(elegido === otro, { tipo: "asistente", asistente: otro }, NOMBRE_ASISTENTE[otro], otro),
          )}
        </div>
      </div>
    </li>
  );
}
