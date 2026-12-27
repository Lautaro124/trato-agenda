"use client";

import { useId, useState } from "react";
import { INPUT, LABEL } from "@/components/productos/EditorProducto";
import { Button } from "@/components/ui/Button";
import { useAvisos } from "@/components/ui/Avisos";
import { chip } from "@/components/ui/chip";
import { NOMBRE_ASISTENTE, type Asistente } from "@/lib/asistentes";
import { crearEtiqueta, type EtiquetaChat } from "@/lib/etiquetas";
import { conCambio, LARGOS, type AccionPregunta, type PreguntaPedido, type ReaccionPregunta, type RespuestaAlCliente } from "@/lib/preguntas";
import { ErrorDeApi } from "@/lib/productos";
import { SEGMENTO } from "./segmento";
import { SlotImagen } from "./SlotImagen";
import { useFocoAlAbrir } from "./useFocoAlAbrir";

/** Lo que se puede elegir en «Y después», además de las otras preguntas. */
export type OpcionesDeAccion = Readonly<{
  categorias: string[];
  etiquetas: EtiquetaChat[];
  onEtiquetaNueva: (etiqueta: EtiquetaChat) => void;
  /** Los prendidos en «Tus asistentes»; con uno solo no hay a quién pasarla. */
  asistentes: Asistente[];
  /** Los que todavía no pueden atender porque les falta cargar algo. */
  incompletos: Asistente[];
}>;

const INTENCIONES = [
  { titulo: "Ayudarlo a elegir", texto: "Ayudarlo a elegir según lo que contó" },
  { titulo: "Sacarle dudas", texto: "Sacarle las dudas que tenga antes de seguir" },
  { titulo: "Contarle ventajas", texto: "Contarle por qué esa opción le conviene" },
  { titulo: "Animarlo a comprar", texto: "Animarlo a avanzar con la compra, sin presionar" },
];

const NUEVA_ETIQUETA = "+nueva";

const accionInicial: Record<AccionPregunta["tipo"], AccionPregunta> = {
  seguir: { tipo: "seguir" },
  pregunta: { tipo: "pregunta", preguntaId: "" },
  productos: { tipo: "productos", categoria: "" },
  derivar: { tipo: "derivar" },
  asistente: { tipo: "asistente", asistente: "" },
  etiqueta: { tipo: "etiqueta", etiquetaId: "" },
};

/** Una línea con lo que pasa: «Texto fijo y te pasa la charla». */
export function resumenDeReaccion(reaccion: ReaccionPregunta | null, etiquetas: EtiquetaChat[]): string {
  if (!reaccion) return "Sigue la charla";
  const { respuesta, accion } = reaccion;
  let despues = "";
  if (accion.tipo === "pregunta") despues = "hace otra pregunta";
  if (accion.tipo === "productos") despues = accion.categoria ? `muestra ${accion.categoria}` : "muestra productos";
  if (accion.tipo === "derivar") despues = "te pasa la charla";
  if (accion.tipo === "asistente") despues = accion.asistente ? `lo atiende ${NOMBRE_ASISTENTE[accion.asistente]}` : "lo atiende otro asistente";
  if (accion.tipo === "etiqueta") {
    const nombre = etiquetas.find((etiqueta) => etiqueta.id === accion.etiquetaId)?.nombre;
    despues = nombre ? `le pone «${nombre}»` : "le pone una etiqueta";
  }
  const contesta = respuesta ? (respuesta.tipo === "fija" ? "Texto fijo" : "Responde el asistente") + (respuesta.imagenId ? " con imagen" : "") : "";
  if (contesta && despues) return `${contesta} y ${despues}`;
  return contesta || despues.charAt(0).toUpperCase() + despues.slice(1);
}

/** Qué le responde al cliente y qué pasa después. Lo mismo para cada opción y para el texto libre. */
export function QuePasa({
  reaccion,
  siguientes,
  opciones,
  onCambio,
}: Readonly<{
  reaccion: ReaccionPregunta | null;
  /** Las preguntas que se pueden hacer después. */
  siguientes: PreguntaPedido[];
  opciones: OpcionesDeAccion;
  onCambio: (reaccion: ReaccionPregunta | null) => void;
}>) {
  const id = useId();
  const respuesta = reaccion?.respuesta ?? null;
  // La imagen sigue puesta al pasar de texto fijo a intención, y al revés.
  const imagenId = respuesta?.imagenId ?? null;
  const accion = reaccion?.accion ?? accionInicial.seguir;
  const responder = (nueva: RespuestaAlCliente | null) => onCambio(conCambio(reaccion, { respuesta: nueva }));
  const hacer = (nueva: AccionPregunta) => onCambio(conCambio(reaccion, { accion: nueva }));

  const tipos: Array<{ titulo: string; tipo: RespuestaAlCliente["tipo"] | null; poner: () => void }> = [
    { titulo: "Nada", tipo: null, poner: () => responder(null) },
    { titulo: "Un texto fijo", tipo: "fija", poner: () => responder({ tipo: "fija", texto: "", imagenId }) },
    { titulo: "Lo escribe el asistente", tipo: "asistente", poner: () => responder({ tipo: "asistente", intencion: "", imagenId }) },
  ];

  return (
    <>
      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className={LABEL}>Qué le responde</legend>
        <div className="flex flex-wrap gap-2">
          {tipos.map(({ titulo, tipo, poner }) => (
            <label key={titulo} className={SEGMENTO}>
              <input type="radio" name={`${id}-respuesta`} checked={(respuesta?.tipo ?? null) === tipo} onChange={poner} className="sr-only" />
              {titulo}
            </label>
          ))}
        </div>
        {respuesta?.tipo === "fija" && (
          <div>
            <label htmlFor={`${id}-fijo`} className={LABEL}>
              Texto, tal cual le llega
            </label>
            <textarea
              id={`${id}-fijo`}
              rows={3}
              maxLength={LARGOS.fija}
              value={respuesta.texto}
              onChange={(e) => responder({ tipo: "fija", texto: e.target.value, imagenId })}
              className={INPUT}
            />
          </div>
        )}
        {respuesta?.tipo === "asistente" && (
          <div className="flex flex-col gap-2.5">
            <div>
              <label htmlFor={`${id}-intencion`} className={LABEL}>
                Con qué intención
              </label>
              <textarea
                id={`${id}-intencion`}
                rows={2}
                maxLength={LARGOS.intencion}
                placeholder="Contale qué tiene que lograr con la respuesta"
                value={respuesta.intencion}
                onChange={(e) => responder({ tipo: "asistente", intencion: e.target.value, imagenId })}
                className={INPUT}
              />
            </div>
            <div role="group" aria-label="Intenciones frecuentes" className="flex flex-wrap gap-1.5">
              {INTENCIONES.map(({ titulo, texto }) => (
                <button
                  key={titulo}
                  type="button"
                  aria-pressed={respuesta.intencion === texto}
                  onClick={() => responder({ tipo: "asistente", intencion: texto, imagenId })}
                  className={chip(respuesta.intencion === texto)}
                >
                  {titulo}
                </button>
              ))}
            </div>
          </div>
        )}
        {respuesta && (
          <div className="flex items-center gap-3.5">
            <SlotImagen
              imagenId={respuesta.imagenId}
              descripcion="la respuesta"
              onCambio={(nueva) => responder({ ...respuesta, imagenId: nueva })}
            />
            <div>
              <p className="text-[14px] font-semibold text-ink">Imagen de la respuesta</p>
              <p className="text-[13px] text-ink-secondary">Opcional. Le llega junto con el texto, después de que contesta.</p>
            </div>
          </div>
        )}
      </fieldset>

      <div className="flex flex-wrap gap-3">
        <div className="min-w-0 flex-[1_1_220px]">
          <label htmlFor={`${id}-despues`} className={LABEL}>
            Y después
          </label>
          <select
            id={`${id}-despues`}
            value={accion.tipo}
            onChange={(e) => hacer(accionInicial[e.target.value as AccionPregunta["tipo"]])}
            className={INPUT}
          >
            <option value="seguir">Sigue la charla</option>
            <option value="pregunta">Hace otra pregunta</option>
            <option value="productos">Muestra productos</option>
            <option value="derivar">Te pasa la charla a vos</option>
            {(opciones.asistentes.length > 1 || accion.tipo === "asistente") && (
              <option value="asistente">Lo atiende otro asistente</option>
            )}
            <option value="etiqueta">Le pone una etiqueta al chat</option>
          </select>
        </div>
        {accion.tipo === "pregunta" && (
          <Detalle
            etiqueta="Qué pregunta"
            valor={accion.preguntaId}
            opciones={siguientes.map((otra) => ({ id: otra.id, texto: otra.texto.trim() || "Pregunta sin texto" }))}
            vacio="No hay otra pregunta que se pueda hacer después."
            onCambio={(preguntaId) => hacer({ tipo: "pregunta", preguntaId })}
          />
        )}
        {accion.tipo === "productos" && (
          <Detalle
            etiqueta="De qué categoría"
            valor={accion.categoria}
            opciones={opciones.categorias.map((categoria) => ({ id: categoria, texto: categoria }))}
            vacio="Tus productos todavía no tienen categorías."
            onCambio={(categoria) => hacer({ tipo: "productos", categoria })}
          />
        )}
        {accion.tipo === "etiqueta" && (
          <ElegirEtiqueta etiquetaId={accion.etiquetaId} opciones={opciones} onCambio={(etiquetaId) => hacer({ tipo: "etiqueta", etiquetaId })} />
        )}
      </div>
      {accion.tipo === "asistente" && (
        <fieldset>
          <legend className={LABEL}>Qué asistente</legend>
          <div className="flex flex-wrap gap-2">
            {opciones.asistentes.map((asistente) => (
              <label key={asistente} className={SEGMENTO}>
                <input
                  type="radio"
                  name={`${id}-asistente`}
                  className="sr-only"
                  checked={accion.asistente === asistente}
                  onChange={() => hacer({ tipo: "asistente", asistente })}
                />
                {NOMBRE_ASISTENTE[asistente]}
              </label>
            ))}
          </div>
          {accion.asistente && !opciones.asistentes.includes(accion.asistente) && (
            <p className="mt-2 text-[13px] font-semibold text-warning-text">
              {NOMBRE_ASISTENTE[accion.asistente]} está apagado: por ahora sigue el que venía atendiendo.
            </p>
          )}
          {accion.asistente && opciones.asistentes.includes(accion.asistente) && opciones.incompletos.includes(accion.asistente) && (
            <p className="mt-2 text-[13px] font-semibold text-warning-text">
              {NOMBRE_ASISTENTE[accion.asistente]} todavía no puede atender: por ahora le contesta otro asistente.
            </p>
          )}
          <p className="mt-2 text-[13px] text-ink-secondary">
            Sigue con ese asistente hasta que se resuelva. Si después pide otra cosa, vuelve a esta pregunta.
          </p>
        </fieldset>
      )}
      {accion.tipo === "derivar" && (
        <p className="text-[13px] text-ink-secondary">
          Te avisamos y el asistente no contesta más en ese chat hasta que se lo devuelvas desde Chats.
        </p>
      )}
    </>
  );
}

function Detalle({
  etiqueta,
  valor,
  opciones,
  vacio,
  onCambio,
}: Readonly<{
  etiqueta: string;
  valor: string;
  opciones: Array<{ id: string; texto: string }>;
  vacio?: string;
  onCambio: (valor: string) => void;
}>) {
  const id = useId();
  // Lo guardado puede haberse borrado después: se ve, para poder cambiarlo.
  const falta = valor !== "" && !opciones.some((opcion) => opcion.id === valor);
  return (
    <div className="min-w-0 flex-[1_1_220px]">
      <label htmlFor={id} className={LABEL}>
        {etiqueta}
      </label>
      <select id={id} value={valor} onChange={(e) => onCambio(e.target.value)} className={INPUT}>
        <option value="">Elegí una</option>
        {falta && <option value={valor}>La que elegiste ya no está</option>}
        {opciones.map((opcion) => (
          <option key={opcion.id} value={opcion.id}>
            {opcion.texto}
          </option>
        ))}
      </select>
      {vacio && opciones.length === 0 && <p className="mt-1.5 text-[13px] text-ink-secondary">{vacio}</p>}
    </div>
  );
}

function ElegirEtiqueta({
  etiquetaId,
  opciones,
  onCambio,
}: Readonly<{ etiquetaId: string; opciones: OpcionesDeAccion; onCambio: (etiquetaId: string) => void }>) {
  const id = useId();
  const { avisar } = useAvisos();
  const { etiquetas, onEtiquetaNueva } = opciones;
  const [creando, setCreando] = useState(false);
  const campoNombre = useFocoAlAbrir(creando);
  const [nombre, setNombre] = useState("");
  const [guardando, setGuardando] = useState(false);

  const crear = async () => {
    if (!nombre.trim() || guardando) return;
    setGuardando(true);
    try {
      const nueva = await crearEtiqueta({ nombre: nombre.trim(), descripcion: null, color: "gris" });
      onEtiquetaNueva(nueva);
      onCambio(nueva.id);
      setCreando(false);
      setNombre("");
    } catch (error) {
      avisar(error instanceof ErrorDeApi ? error.message : "No pudimos crear la etiqueta. Probá de nuevo.", "error");
    } finally {
      setGuardando(false);
    }
  };

  if (creando) {
    return (
      <div className="flex min-w-0 flex-[1_1_220px] items-end gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className={LABEL}>
            Etiqueta nueva
          </label>
          <input
            ref={campoNombre}
            id={id}
            value={nombre}
            maxLength={30}
            placeholder="Mayorista"
            onChange={(e) => setNombre(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void crear();
              if (e.key === "Escape") setCreando(false);
            }}
            className={INPUT}
          />
        </div>
        <Button variant="secondary" onClick={() => void crear()} disabled={!nombre.trim() || guardando} className="min-h-11">
          Crear
        </Button>
      </div>
    );
  }
  return (
    <Detalle
      etiqueta="Etiqueta"
      valor={etiquetaId}
      opciones={[...etiquetas.map((etiqueta) => ({ id: etiqueta.id, texto: etiqueta.nombre })), { id: NUEVA_ETIQUETA, texto: "Crear una nueva…" }]}
      onCambio={(valor) => (valor === NUEVA_ETIQUETA ? setCreando(true) : onCambio(valor))}
    />
  );
}
