"use client";

import { useId, useState, type ReactNode } from "react";
import { ElegirProductos, type ProductoElegible } from "@/components/preguntas/EditorPregunta";
import { SEGMENTO } from "@/components/preguntas/segmento";
import { INPUT, LABEL } from "@/components/productos/EditorProducto";
import { Button } from "@/components/ui/Button";
import { FilaInterruptor } from "@/components/ui/FilaInterruptor";
import { cn } from "@/lib/cn";
import type { PreguntaPedido } from "@/lib/preguntas";
import {
  ETIQUETA_ACCION,
  LARGOS,
  MAX_EJEMPLOS,
  MAX_PROPIEDADES_POR_ELEMENTO,
  claveDeElemento,
  preguntasConOpciones,
  propiedadesDe,
  type Accion,
  type ConfiguracionRecomendaciones,
  type Elemento,
  type Excepcion,
  type Propiedad,
  type Recomendacion,
} from "@/lib/recomendaciones";

const ICONO = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const AYUDA = "text-[13.5px] leading-[1.5] text-ink-secondary";
const CHECK = "size-4 flex-none accent-[var(--color-semantic-primary-hover)]";
/** Opción elegible como tarjeta: borde coral cuando está marcada. */
const OPCION =
  "flex cursor-pointer flex-col gap-1 rounded-md border-2 border-line bg-card px-3.5 py-3 has-checked:border-primary has-checked:bg-primary-subtle has-disabled:cursor-not-allowed has-disabled:opacity-60 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[var(--color-semantic-border-focus)]";
/** Radio visualmente oculto: la tarjeta entera hace de opción. */
const RADIO_OCULTO = "sr-only";

/** Un paso numerado del editor. */
function Paso({ id, numero, titulo, children }: Readonly<{ id: string; numero: number; titulo: string; children: ReactNode }>) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3.5">
      <div className="flex items-center gap-2.5">
        <span
          aria-hidden="true"
          className="grid size-7 flex-none place-items-center rounded-full bg-ink font-display text-[13px] font-extrabold text-white"
        >
          {numero}
        </span>
        <h3 id={id} className="font-display text-[18px] font-bold text-ink">
          <span className="sr-only">Paso {numero}: </span>
          {titulo}
        </h3>
      </div>
      {children}
    </section>
  );
}

/** Un ajuste dentro de "Ajustes opcionales", separado por una línea. */
function Ajuste({ titulo, ayuda, children }: Readonly<{ titulo: string; ayuda?: string; children?: ReactNode }>) {
  return (
    <div className="flex flex-col gap-3 border-t border-line py-4 first:border-t-0 first:pt-1">
      <div className="flex flex-col gap-0.5">
        <span className="text-[14.5px] font-bold text-ink">{titulo}</span>
        {ayuda && <span className={AYUDA}>{ayuda}</span>}
      </div>
      {children}
    </div>
  );
}

function sinPuntoFinal(texto: string): string {
  return texto.trim().replace(/[.\s]+$/, "");
}

function enumerar(nombres: string[]): string {
  if (nombres.length <= 1) return nombres.join("");
  if (nombres.length > 3) return `${nombres.slice(0, 3).join(", ")} y ${nombres.length - 3} más`;
  return `${nombres.slice(0, -1).join(", ")} o ${nombres.at(-1)}`;
}

/**
 * La regla en una frase, como la va a usar el asistente. Sólo arma texto con
 * lo que cargó el dueño: React lo escapa al mostrarlo.
 */
function fraseDe(regla: Recomendacion, preguntas: PreguntaPedido[], nombreDe: (id: string) => string): string {
  const { disparador, accion } = regla;
  const textoPregunta = (id: string) => preguntas.find((p) => p.id === id)?.texto.trim();

  let cuando: string;
  if (disparador.tipo === "consulta") {
    cuando = disparador.necesidad.trim()
      ? `Cuando un cliente cuenta «${sinPuntoFinal(disparador.necesidad)}»`
      : "Cuando un cliente cuenta lo que describas abajo";
  } else if (disparador.tipo === "pregunta") {
    const pregunta = textoPregunta(disparador.preguntaId);
    const motivo = disparador.necesidad.trim() ? ` y cuenta «${sinPuntoFinal(disparador.necesidad)}»` : "";
    cuando = pregunta ? `Mientras elige en «${pregunta}»${motivo}` : "Mientras elige una opción (elegí la pregunta)";
  } else {
    const pregunta = preguntas.find((p) => p.id === disparador.preguntaId);
    const respuestas = pregunta?.opciones.filter((o) => disparador.opciones.includes(o.id)).map((o) => o.texto) ?? [];
    cuando = pregunta
      ? `Después de que responde «${pregunta.texto.trim()}»${respuestas.length > 0 ? ` con ${enumerar(respuestas)}` : ""}`
      : "Después de un paso del pedido (elegí la pregunta)";
  }

  let hace: string;
  if (accion.tipo === "recomendar") {
    const nombres = accion.productos.map(nombreDe);
    const opciones = accion.opciones ? preguntas.find((p) => p.id === accion.opciones?.preguntaId) : undefined;
    if (opciones) nombres.push(`una opción de «${opciones.texto.trim()}»`);
    hace = nombres.length > 0 ? `le recomienda ${enumerar(nombres)}` : "le recomienda lo que elijas en el paso 2";
  } else if (accion.tipo === "responder") {
    hace = accion.texto.trim() ? "le responde con tu texto" : "le responde con el texto que escribas";
  } else if (accion.tipo === "preguntar") {
    hace = accion.pregunta.trim() ? `le pregunta «${sinPuntoFinal(accion.pregunta)}»` : "le hace la pregunta que escribas";
  } else {
    const pregunta = textoPregunta(accion.preguntaId);
    hace = pregunta ? `sigue con «${pregunta}»` : "sigue con el paso que elijas";
  }

  let donde: string;
  if (regla.alcance === "global") donde = "en todo el catálogo";
  else if (regla.productos.length === 0) donde = "en los productos que marques en el paso 3";
  else if (regla.productos.length === 1) donde = `sólo en ${nombreDe(regla.productos[0])}`;
  else donde = `sólo en ${regla.productos.length} productos`;

  return `${cuando}, ${hace}, ${donde}.`;
}

function Quitar({ etiqueta, onClick }: Readonly<{ etiqueta: string; onClick: () => void }>) {
  return (
    <button
      type="button"
      aria-label={etiqueta}
      onClick={onClick}
      className="grid size-11 flex-none place-items-center rounded-full text-ink-secondary hover:bg-sunken"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" {...ICONO} strokeWidth={2.4}>
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  );
}

/** Opciones de una pregunta con casillas: vacío = todas. */
function ElegirOpciones({
  pregunta,
  elegidas,
  onCambio,
  leyenda,
  ayudaVacio,
}: Readonly<{ pregunta: PreguntaPedido; elegidas: string[]; onCambio: (ids: string[]) => void; leyenda: string; ayudaVacio: string }>) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-[12.5px] font-semibold text-ink-secondary">{leyenda}</legend>
      <div className="flex flex-wrap gap-2">
        {pregunta.opciones.map((opcion) => (
          <label key={opcion.id} className={SEGMENTO}>
            <input
              type="checkbox"
              className={CHECK}
              checked={elegidas.includes(opcion.id)}
              onChange={(e) =>
                onCambio(e.target.checked ? [...elegidas, opcion.id] : elegidas.filter((id) => id !== opcion.id))
              }
            />
            {opcion.texto}
          </label>
        ))}
      </div>
      {elegidas.length === 0 && <p className="text-[13px] text-ink-secondary">{ayudaVacio}</p>}
    </fieldset>
  );
}

function ElegirPregunta({
  preguntas,
  valor,
  onCambio,
  etiqueta,
}: Readonly<{ preguntas: PreguntaPedido[]; valor: string; onCambio: (id: string) => void; etiqueta: string }>) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={LABEL}>
        {etiqueta}
      </label>
      <select id={id} value={valor} onChange={(e) => onCambio(e.target.value)} className={INPUT}>
        <option value="">Elegí una pregunta</option>
        {preguntas.map((pregunta) => (
          <option key={pregunta.id} value={pregunta.id}>
            {pregunta.texto.trim() || "Pregunta sin texto"}
          </option>
        ))}
      </select>
    </div>
  );
}

function Ejemplos({ ejemplos, onCambio }: Readonly<{ ejemplos: string[]; onCambio: (ejemplos: string[]) => void }>) {
  const id = useId();
  const [nuevo, setNuevo] = useState("");
  const agregar = () => {
    const texto = nuevo.trim();
    if (!texto || ejemplos.length >= MAX_EJEMPLOS) return;
    if (!ejemplos.some((otro) => otro.toLocaleLowerCase("es") === texto.toLocaleLowerCase("es"))) onCambio([...ejemplos, texto]);
    setNuevo("");
  };
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[12.5px] font-semibold text-ink-secondary">
        Así lo dicen tus clientes <span className="font-normal">(opcional)</span>
      </span>
      {ejemplos.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Ejemplos">
          {ejemplos.map((ejemplo) => (
            <li key={ejemplo} className="flex min-h-9 items-center gap-0.5 rounded-full bg-sunken pr-0 pl-3 text-[13.5px] font-semibold text-ink">
              «{ejemplo}»
              <Quitar etiqueta={`Quitar el ejemplo ${ejemplo}`} onClick={() => onCambio(ejemplos.filter((otro) => otro !== ejemplo))} />
            </li>
          ))}
        </ul>
      )}
      {ejemplos.length < MAX_EJEMPLOS && (
        <div className="flex flex-wrap gap-2">
          <label htmlFor={id} className="sr-only">
            Nuevo ejemplo
          </label>
          <input
            id={id}
            value={nuevo}
            maxLength={LARGOS.ejemplo}
            onChange={(e) => setNuevo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                agregar();
              }
            }}
            placeholder="Por ejemplo: no puedo despegar los soportes"
            className={cn(INPUT, "min-w-0 flex-1")}
          />
          <Button type="button" variant="secondary" onClick={agregar} disabled={!nuevo.trim()}>
            Agregar
          </Button>
        </div>
      )}
    </div>
  );
}

/** Las propiedades de un producto u opción: filas de nombre y valor. */
function EditorPropiedades({
  titulo,
  propiedades,
  onCambio,
}: Readonly<{ titulo: string; propiedades: Propiedad[]; onCambio: (propiedades: Propiedad[]) => void }>) {
  const filas = propiedades.length > 0 ? propiedades : [];
  const cambiar = (indice: number, propiedad: Propiedad) => onCambio(filas.map((otra, i) => (i === indice ? propiedad : otra)));
  return (
    <div className="flex flex-col gap-2.5 rounded-md bg-sunken p-4">
      <span className="text-[14px] font-bold text-ink">{titulo}</span>
      {filas.length === 0 && <p className="text-[13px] text-ink-secondary">Sin propiedades cargadas.</p>}
      {filas.map((propiedad, indice) => (
        <div key={indice} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] items-center gap-2">
          <input
            aria-label={`Propiedad ${indice + 1} de ${titulo}`}
            value={propiedad.nombre}
            maxLength={LARGOS.propiedadNombre}
            placeholder="Solubilidad"
            onChange={(e) => cambiar(indice, { ...propiedad, nombre: e.target.value })}
            className={INPUT}
          />
          <input
            aria-label={`Valor de la propiedad ${indice + 1} de ${titulo}`}
            value={propiedad.valor}
            maxLength={LARGOS.propiedadValor}
            placeholder="En agua tibia"
            onChange={(e) => cambiar(indice, { ...propiedad, valor: e.target.value })}
            className={INPUT}
          />
          <Quitar
            etiqueta={`Quitar ${propiedad.nombre.trim() || "la propiedad"}`}
            onClick={() => onCambio(filas.filter((_, i) => i !== indice))}
          />
        </div>
      ))}
      {filas.length < MAX_PROPIEDADES_POR_ELEMENTO && (
        <div>
          <Button type="button" variant="ghost" size="sm" onClick={() => onCambio([...filas, { nombre: "", valor: "" }])}>
            + Agregar propiedad
          </Button>
        </div>
      )}
    </div>
  );
}

function EditorExcepcion({
  excepcion,
  nombre,
  candidatosProducto,
  candidatosOpcion,
  onCambio,
  onQuitar,
}: Readonly<{
  excepcion: Excepcion;
  nombre: string;
  candidatosProducto: ProductoElegible[];
  candidatosOpcion: Array<{ id: string; texto: string }>;
  onCambio: (excepcion: Excepcion) => void;
  onQuitar: () => void;
}>) {
  const id = useId();
  const alternar = (lista: string[], valor: string, si: boolean) => (si ? [...lista, valor] : lista.filter((otro) => otro !== valor));
  return (
    <li className="flex flex-col gap-3 rounded-md border border-primary bg-primary-subtle/40 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[14.5px] font-bold text-ink">{nombre}</span>
        <Quitar etiqueta={`Quitar la excepción de ${nombre}`} onClick={onQuitar} />
      </div>
      {(candidatosProducto.length > 0 || candidatosOpcion.length > 0) && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[13.5px] font-semibold text-ink">No recomendar en este producto</legend>
          <div className="flex flex-wrap gap-2">
            {candidatosProducto.map((producto) => (
              <label key={producto.id} className={SEGMENTO}>
                <input
                  type="checkbox"
                  className={CHECK}
                  checked={excepcion.excluirProductos.includes(producto.id)}
                  onChange={(e) => onCambio({ ...excepcion, excluirProductos: alternar(excepcion.excluirProductos, producto.id, e.target.checked) })}
                />
                {producto.nombre}
              </label>
            ))}
            {candidatosOpcion.map((opcion) => (
              <label key={opcion.id} className={SEGMENTO}>
                <input
                  type="checkbox"
                  className={CHECK}
                  checked={excepcion.excluirOpciones.includes(opcion.id)}
                  onChange={(e) => onCambio({ ...excepcion, excluirOpciones: alternar(excepcion.excluirOpciones, opcion.id, e.target.checked) })}
                />
                {opcion.texto}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div>
        <label htmlFor={`${id}-nota`} className={LABEL}>
          Aclaración para este producto (opcional)
        </label>
        <input
          id={`${id}-nota`}
          value={excepcion.nota ?? ""}
          maxLength={LARGOS.nota}
          placeholder="Este modelo no se hace en Pana."
          onChange={(e) => onCambio({ ...excepcion, nota: e.target.value || null })}
          className={INPUT}
        />
      </div>
    </li>
  );
}

const ACCIONES: Accion["tipo"][] = ["recomendar", "responder", "preguntar", "continuar"];

function accionVacia(tipo: Accion["tipo"]): Accion {
  if (tipo === "responder") return { tipo, texto: "" };
  if (tipo === "preguntar") return { tipo, pregunta: "" };
  if (tipo === "continuar") return { tipo, preguntaId: "" };
  return { tipo, productos: [], opciones: null, criterio: null };
}

export function EditorRecomendacion({
  regla,
  configuracion,
  preguntas,
  productos,
  onCambio,
  onPropiedades,
  onEliminar,
}: Readonly<{
  regla: Recomendacion;
  configuracion: ConfiguracionRecomendaciones;
  preguntas: PreguntaPedido[];
  productos: ProductoElegible[];
  onCambio: (regla: Recomendacion) => void;
  onPropiedades: (elemento: Elemento, propiedades: Propiedad[]) => void;
  onEliminar: () => void;
}>) {
  const id = useId();
  const [excepcionNueva, setExcepcionNueva] = useState("");
  // Lo opcional arranca plegado salvo que ya tenga algo cargado.
  const [avanzado, setAvanzado] = useState(regla.requisito !== null || regla.excepciones.length > 0);
  const conOpciones = preguntasConOpciones(preguntas);
  const porId = new Map(productos.map((producto) => [producto.id, producto]));
  const nombreDe = (productoId: string) => porId.get(productoId)?.nombre ?? "Producto que ya no está";
  const cambiar = (parcial: Partial<Recomendacion>) => onCambio({ ...regla, ...parcial });
  const { disparador, accion } = regla;

  const preguntaDelPaso = disparador.tipo === "paso" ? conOpciones.find((p) => p.id === disparador.preguntaId) : undefined;
  const necesidadActual = disparador.tipo === "paso" ? { necesidad: "", ejemplos: [] } : { necesidad: disparador.necesidad, ejemplos: disparador.ejemplos };

  /**
   * Al activarse en una pregunta, lo natural es recomendar sus opciones: si la
   * acción es recomendar y no apunta a otra pregunta elegida a mano, apunta a ésa.
   */
  const enPregunta = (preguntaId: string, anterior: string | null) => {
    const sigueLaPregunta =
      accion.tipo === "recomendar" && (!accion.opciones || accion.opciones.preguntaId === anterior);
    cambiar({
      disparador: { tipo: "pregunta", preguntaId, ...necesidadActual },
      ...(sigueLaPregunta && accion.tipo === "recomendar" && preguntaId
        ? { accion: { ...accion, opciones: { preguntaId, opcionIds: accion.opciones?.preguntaId === preguntaId ? accion.opciones.opcionIds : [] } } }
        : {}),
    });
  };
  const preguntaDeOpciones =
    accion.tipo === "recomendar" && accion.opciones ? conOpciones.find((p) => p.id === accion.opciones?.preguntaId) : undefined;
  const opcionesCandidatas =
    accion.tipo === "recomendar" && accion.opciones && preguntaDeOpciones
      ? preguntaDeOpciones.opciones.filter((o) => accion.opciones?.opcionIds.length === 0 || accion.opciones?.opcionIds.includes(o.id))
      : [];

  // Lo que consulta el asistente: los productos que puede recomendar, los vinculados y las opciones.
  const elementos: Array<{ elemento: Elemento; titulo: string }> = [];
  const vistos = new Set<string>();
  const sumar = (elemento: Elemento, titulo: string) => {
    const clave = claveDeElemento(elemento);
    if (vistos.has(clave)) return;
    vistos.add(clave);
    elementos.push({ elemento, titulo });
  };
  if (accion.tipo === "recomendar") for (const productoId of accion.productos) sumar({ tipo: "producto", productoId }, `${nombreDe(productoId)} · producto completo`);
  for (const productoId of regla.productos.slice(0, 20)) sumar({ tipo: "producto", productoId }, `${nombreDe(productoId)} · producto completo`);
  if (preguntaDeOpciones) {
    for (const opcion of opcionesCandidatas) {
      sumar({ tipo: "opcion", preguntaId: preguntaDeOpciones.id, opcionId: opcion.id }, `Opción «${opcion.texto}» de ${preguntaDeOpciones.texto}`);
    }
  }
  const cantidadPropiedades = elementos.reduce((total, { elemento }) => total + propiedadesDe(configuracion, elemento).length, 0);

  const conExcepciones = regla.alcance === "producto" && regla.productos.length > 1 && accion.tipo === "recomendar";
  const sinExcepcion = regla.productos.filter((productoId) => !regla.excepciones.some((e) => e.productoId === productoId));

  const resumenAjustes = [
    regla.requisito ? "Pide un dato antes" : "Sin dato previo",
    regla.retomarPedido ? "retoma el pedido" : "no retoma el pedido",
    elementos.length > 0 ? `${cantidadPropiedades} ${cantidadPropiedades === 1 ? "propiedad" : "propiedades"}` : null,
    conExcepciones ? `${regla.excepciones.length} ${regla.excepciones.length === 1 ? "excepción" : "excepciones"}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const disparadores = [
    ["consulta", "Cuando consulta algo", "Cuenta un problema o lo que necesita."],
    ["pregunta", "Mientras elige una opción", "Duda en una pregunta del pedido y cuenta por qué."],
    ["paso", "Después de un paso", "Ya respondió una pregunta del pedido."],
  ] as const;

  return (
    <section aria-label="Editar recomendación" className="@container flex flex-col overflow-hidden rounded-lg border border-line bg-card">
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4 @xl:px-6">
        <div className="min-w-[200px] flex-1">
          <label htmlFor={`${id}-nombre`} className="block text-[12.5px] font-semibold text-ink-secondary">
            Nombre (sólo lo ves vos)
          </label>
          <input
            id={`${id}-nombre`}
            value={regla.nombre}
            maxLength={LARGOS.nombre}
            placeholder="Soportes solubles"
            onChange={(e) => cambiar({ nombre: e.target.value })}
            className="w-full rounded-sm bg-transparent py-0.5 font-display text-[22px] font-extrabold text-ink placeholder:font-bold placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-semantic-border-focus)]"
          />
        </div>
        <label
          className={cn(
            "inline-flex min-h-11 cursor-pointer items-center gap-2.5 rounded-full border py-1 pr-4 pl-2 text-[14px] font-bold",
            regla.activa ? "border-success-subtle bg-success-subtle text-success-text" : "border-line bg-page text-ink-secondary",
          )}
        >
          <input
            type="checkbox"
            role="switch"
            checked={regla.activa}
            onChange={(e) => cambiar({ activa: e.target.checked })}
            className="relative h-[22px] w-9 flex-none cursor-pointer appearance-none rounded-full bg-line-strong transition-colors before:absolute before:top-[3px] before:left-[3px] before:size-4 before:rounded-full before:bg-card before:shadow-sm before:transition-[left] checked:bg-success checked:before:left-[17px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-semantic-border-focus)]"
          />
          {regla.activa ? "Activa en WhatsApp" : "Pausada"}
        </label>
        <button
          type="button"
          onClick={onEliminar}
          aria-label="Eliminar recomendación"
          title="Eliminar recomendación"
          className="grid size-11 flex-none place-items-center rounded-full text-ink-secondary hover:bg-danger-subtle hover:text-danger-text"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" {...ICONO}>
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
          </svg>
        </button>
      </div>

      <div className="flex flex-col gap-7 p-5 @xl:p-6">
        <div className="flex flex-col gap-1 rounded-md bg-sunken px-4 py-3.5" aria-live="polite">
          <span className="text-[12.5px] font-bold text-ink-secondary">Así lo va a usar el asistente</span>
          <p className="text-[15.5px] leading-[1.5] break-words text-ink">{fraseDe(regla, preguntas, nombreDe)}</p>
          {!regla.activa && (
            <p className="text-[13px] text-ink-secondary">Pausada: no la usa con tus clientes, pero podés probarla igual.</p>
          )}
        </div>

        <Paso id={`${id}-cuando`} numero={1} titulo="Cuándo se activa">
          <div role="radiogroup" aria-labelledby={`${id}-cuando`} className="grid gap-2.5 @lg:grid-cols-3">
            {disparadores.map(([tipo, titulo, detalle]) => {
              const bloqueada = tipo !== "consulta" && conOpciones.length === 0;
              return (
                <label key={tipo} className={OPCION}>
                  <input
                    type="radio"
                    name={`${id}-disparador`}
                    className={RADIO_OCULTO}
                    checked={disparador.tipo === tipo}
                    disabled={bloqueada}
                    onChange={() => {
                      if (tipo === "pregunta") {
                        enPregunta(conOpciones[0]?.id ?? "", null);
                        return;
                      }
                      cambiar({
                        disparador:
                          tipo === "consulta"
                            ? { tipo: "consulta", ...necesidadActual }
                            : { tipo: "paso", preguntaId: conOpciones[0]?.id ?? "", opciones: [] },
                      });
                    }}
                  />
                  <span className="text-[15px] font-bold text-ink">{titulo}</span>
                  <span className="text-[13px] leading-[1.4] text-ink-secondary">
                    {bloqueada ? "Primero creá una pregunta con opciones en Preguntas." : detalle}
                  </span>
                </label>
              );
            })}
          </div>

          {disparador.tipo === "consulta" && (
            <>
              <div>
                <label htmlFor={`${id}-necesidad`} className={LABEL}>
                  Qué cuenta el cliente
                </label>
                <textarea
                  id={`${id}-necesidad`}
                  rows={2}
                  value={disparador.necesidad}
                  maxLength={LARGOS.necesidad}
                  placeholder="Le cuesta despegar los soportes de la pieza."
                  onChange={(e) => cambiar({ disparador: { ...disparador, necesidad: e.target.value } })}
                  className={cn(INPUT, "min-h-[72px] py-2.5 leading-[1.5]")}
                />
                <p className="mt-1.5 text-[13px] text-ink-secondary">
                  Escribilo como se lo contarías a alguien del local. El asistente reconoce otras formas de decir lo mismo.
                </p>
              </div>
              <Ejemplos ejemplos={disparador.ejemplos} onCambio={(ejemplos) => cambiar({ disparador: { ...disparador, ejemplos } })} />
            </>
          )}

          {disparador.tipo === "pregunta" && (
            <>
              <div className="grid gap-3 @xl:grid-cols-2">
                <ElegirPregunta
                  preguntas={conOpciones}
                  valor={disparador.preguntaId}
                  etiqueta="Mientras le pregunta"
                  onCambio={(preguntaId) => enPregunta(preguntaId, disparador.preguntaId)}
                />
                <div>
                  <label htmlFor={`${id}-necesidad-pregunta`} className={LABEL}>
                    Y el cliente cuenta que
                  </label>
                  <input
                    id={`${id}-necesidad-pregunta`}
                    value={disparador.necesidad}
                    maxLength={LARGOS.necesidad}
                    placeholder="Tiene mascotas y le preocupa que arañen el sillón."
                    onChange={(e) => cambiar({ disparador: { ...disparador, necesidad: e.target.value } })}
                    className={INPUT}
                  />
                </div>
              </div>
              <p className={AYUDA}>
                También se activa si pide ayuda para elegir por ese motivo. Después de recomendar, le pregunta cuál quiere y la
                toma como su respuesta.
              </p>
              <Ejemplos ejemplos={disparador.ejemplos} onCambio={(ejemplos) => cambiar({ disparador: { ...disparador, ejemplos } })} />
            </>
          )}

          {disparador.tipo === "paso" && (
            <>
              <ElegirPregunta
                preguntas={conOpciones}
                valor={disparador.preguntaId}
                etiqueta="Después de la pregunta"
                onCambio={(preguntaId) => cambiar({ disparador: { tipo: "paso", preguntaId, opciones: [] } })}
              />
              {preguntaDelPaso && (
                <ElegirOpciones
                  pregunta={preguntaDelPaso}
                  elegidas={disparador.opciones}
                  leyenda="Si responde"
                  ayudaVacio="Sin marcar ninguna, se activa con cualquier respuesta."
                  onCambio={(opciones) => cambiar({ disparador: { ...disparador, opciones } })}
                />
              )}
              <p className={AYUDA}>Si el cliente cambia la respuesta, el asistente vuelve a evaluar esta regla.</p>
            </>
          )}
        </Paso>

        <Paso id={`${id}-hace`} numero={2} titulo="Qué hace el asistente">
          <div role="radiogroup" aria-labelledby={`${id}-hace`} className="flex flex-wrap gap-2">
            {ACCIONES.map((tipo) => (
              <label key={tipo} className={cn(SEGMENTO, "has-disabled:cursor-not-allowed has-disabled:opacity-60")}>
                <input
                  type="radio"
                  name={`${id}-accion`}
                  className={RADIO_OCULTO}
                  checked={accion.tipo === tipo}
                  disabled={tipo === "continuar" && preguntas.length === 0}
                  onChange={() => cambiar({ accion: accionVacia(tipo) })}
                />
                {ETIQUETA_ACCION[tipo]}
              </label>
            ))}
          </div>

          {accion.tipo === "responder" && (
            <div>
              <label htmlFor={`${id}-texto`} className={LABEL}>
                Respuesta
              </label>
              <textarea
                id={`${id}-texto`}
                rows={3}
                value={accion.texto}
                maxLength={LARGOS.texto}
                onChange={(e) => cambiar({ accion: { ...accion, texto: e.target.value } })}
                className={cn(INPUT, "min-h-[88px] py-2.5 leading-[1.5]")}
              />
              <p className="mt-1.5 text-[13px] text-ink-secondary">El asistente la adapta al tono de la charla, sin agregar datos.</p>
            </div>
          )}

          {accion.tipo === "preguntar" && (
            <div>
              <label htmlFor={`${id}-pregunta`} className={LABEL}>
                Pregunta
              </label>
              <input
                id={`${id}-pregunta`}
                value={accion.pregunta}
                maxLength={LARGOS.pregunta}
                placeholder="¿Buscás soportes que se disuelvan o que se separen a mano?"
                onChange={(e) => cambiar({ accion: { ...accion, pregunta: e.target.value } })}
                className={INPUT}
              />
            </div>
          )}

          {accion.tipo === "continuar" && (
            <ElegirPregunta
              preguntas={preguntas}
              valor={accion.preguntaId}
              etiqueta="Seguir con la pregunta"
              onCambio={(preguntaId) => cambiar({ accion: { tipo: "continuar", preguntaId } })}
            />
          )}

          {accion.tipo === "recomendar" && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12.5px] font-semibold text-ink-secondary">Productos que puede recomendar</span>
                  {regla.productos.length > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => cambiar({ accion: { ...accion, productos: [...new Set([...accion.productos, ...regla.productos])] } })}
                    >
                      Usar los productos de «Dónde aplica»
                    </Button>
                  )}
                </div>
                <ElegirProductos
                  elegidos={accion.productos}
                  productos={productos}
                  onCambio={(ids) => cambiar({ accion: { ...accion, productos: ids } })}
                />
                <p className="text-[13px] text-ink-secondary">
                  Sólo recomienda lo que esté disponible. Precios y stock salen de tu catálogo.
                </p>
              </div>
              {conOpciones.length > 0 && (
                <div className="flex flex-col gap-3">
                  <ElegirPregunta
                    preguntas={conOpciones}
                    valor={accion.opciones?.preguntaId ?? ""}
                    etiqueta="También puede recomendar opciones de (opcional)"
                    onCambio={(preguntaId) => cambiar({ accion: { ...accion, opciones: preguntaId ? { preguntaId, opcionIds: [] } : null } })}
                  />
                  {preguntaDeOpciones && accion.opciones && (
                    <ElegirOpciones
                      pregunta={preguntaDeOpciones}
                      elegidas={accion.opciones.opcionIds}
                      leyenda="Cuáles"
                      ayudaVacio="Sin marcar ninguna, puede recomendar cualquiera de esas opciones."
                      onCambio={(opcionIds) =>
                        cambiar({ accion: { ...accion, opciones: { preguntaId: preguntaDeOpciones.id, opcionIds } } })
                      }
                    />
                  )}
                </div>
              )}
              <div>
                <label htmlFor={`${id}-criterio`} className={LABEL}>
                  Cómo elegir entre ellos (opcional)
                </label>
                <input
                  id={`${id}-criterio`}
                  value={accion.criterio ?? ""}
                  maxLength={LARGOS.criterio}
                  placeholder="PVA para PLA; BVOH si la pieza es de nylon."
                  onChange={(e) => cambiar({ accion: { ...accion, criterio: e.target.value || null } })}
                  className={INPUT}
                />
              </div>
            </div>
          )}
        </Paso>

        <Paso id={`${id}-donde`} numero={3} titulo="Dónde aplica">
          <div role="radiogroup" aria-labelledby={`${id}-donde`} className="flex flex-wrap gap-2">
            {(
              [
                ["global", "En todo el catálogo"],
                ["producto", "Sólo en algunos productos"],
              ] as const
            ).map(([alcance, etiqueta]) => (
              <label key={alcance} className={SEGMENTO}>
                <input
                  type="radio"
                  name={`${id}-alcance`}
                  className={RADIO_OCULTO}
                  checked={regla.alcance === alcance}
                  onChange={() =>
                    cambiar({
                      alcance,
                      productos: alcance === "global" ? [] : regla.productos,
                      excepciones: alcance === "global" ? [] : regla.excepciones,
                    })
                  }
                />
                {etiqueta}
              </label>
            ))}
          </div>
          {regla.alcance === "producto" && (
            <>
              <ElegirProductos
                elegidos={regla.productos}
                productos={productos}
                onCambio={(ids) => cambiar({ productos: ids, excepciones: regla.excepciones.filter((e) => ids.includes(e.productoId)) })}
              />
              <p className={AYUDA}>
                Si varias reglas coinciden, gana la vinculada al producto que mira el cliente. Al editarla, cambia en todos estos
                productos.
              </p>
            </>
          )}
        </Paso>

        <div className="rounded-md border border-line">
          <button
            type="button"
            aria-expanded={avanzado}
            aria-controls={`${id}-avanzado`}
            onClick={() => setAvanzado(!avanzado)}
            className="flex min-h-14 w-full items-center justify-between gap-3 rounded-md px-4 py-2.5 text-left hover:bg-sunken"
          >
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[15px] font-bold text-ink">Ajustes opcionales</span>
              <span className="text-[13px] text-ink-secondary">{resumenAjustes}</span>
            </span>
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              aria-hidden="true"
              {...ICONO}
              strokeWidth={2.2}
              className={cn("flex-none transition-transform", avanzado && "rotate-180")}
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>

          {avanzado && (
            <div id={`${id}-avanzado`} className="flex flex-col px-4 pb-2">
              <Ajuste
                titulo="Necesita un dato antes"
                ayuda="Si falta un dato que cambia la respuesta, el asistente lo pregunta antes de confirmar."
              >
                <label className="flex cursor-pointer items-center gap-2.5 text-[14px] font-semibold text-ink">
                  <input
                    type="checkbox"
                    className={CHECK}
                    checked={regla.requisito !== null}
                    onChange={(e) => cambiar({ requisito: e.target.checked ? { dato: "", pregunta: "", siNoCumple: "explicar" } : null })}
                  />
                  Pedir un dato antes de responder
                </label>
                {regla.requisito && (
                  <div className="grid gap-3 @xl:grid-cols-2">
                    <div>
                      <label htmlFor={`${id}-dato`} className={LABEL}>
                        Dato
                      </label>
                      <input
                        id={`${id}-dato`}
                        value={regla.requisito.dato}
                        maxLength={LARGOS.dato}
                        placeholder="La impresora imprime con dos materiales"
                        onChange={(e) => cambiar({ requisito: { ...(regla.requisito as NonNullable<Recomendacion["requisito"]>), dato: e.target.value } })}
                        className={INPUT}
                      />
                    </div>
                    <div>
                      <label htmlFor={`${id}-pide`} className={LABEL}>
                        Si falta, preguntar
                      </label>
                      <input
                        id={`${id}-pide`}
                        value={regla.requisito.pregunta}
                        maxLength={LARGOS.pregunta}
                        placeholder="¿Tu impresora tiene doble extrusor?"
                        onChange={(e) => cambiar({ requisito: { ...(regla.requisito as NonNullable<Recomendacion["requisito"]>), pregunta: e.target.value } })}
                        className={INPUT}
                      />
                    </div>
                    <div className="@xl:col-span-2">
                      <label htmlFor={`${id}-no`} className={LABEL}>
                        Si no lo cumple
                      </label>
                      <select
                        id={`${id}-no`}
                        value={regla.requisito.siNoCumple}
                        onChange={(e) =>
                          cambiar({
                            requisito: {
                              ...(regla.requisito as NonNullable<Recomendacion["requisito"]>),
                              siNoCumple: e.target.value === "derivar" ? "derivar" : "explicar",
                            },
                          })
                        }
                        className={INPUT}
                      >
                        <option value="explicar">Explicarle que hace falta y no recomendar</option>
                        <option value="derivar">Pasarte la conversación</option>
                      </select>
                    </div>
                  </div>
                )}
              </Ajuste>

              <div className="border-t border-line py-4">
                <FilaInterruptor
                  titulo="Retomar el pedido"
                  ayuda="Si el cliente estaba armando un pedido, después de esto sigue donde había quedado."
                  checked={regla.retomarPedido}
                  onChange={(retomarPedido) => cambiar({ retomarPedido })}
                />
              </div>

              {elementos.length > 0 && (
                <Ajuste
                  titulo="Propiedades que consulta el asistente"
                  ayuda="Con estos datos elige y explica por qué recomienda algo. Un dato de una opción queda en esa opción. Se comparten entre recomendaciones."
                >
                  {elementos.map(({ elemento, titulo }) => (
                    <EditorPropiedades
                      key={claveDeElemento(elemento)}
                      titulo={titulo}
                      propiedades={propiedadesDe(configuracion, elemento)}
                      onCambio={(propiedades) => onPropiedades(elemento, propiedades)}
                    />
                  ))}
                </Ajuste>
              )}

              {conExcepciones && (
                <Ajuste
                  titulo="Excepciones por producto"
                  ayuda="Para un modelo puntual: no recomendar algo o agregar una aclaración. El resto sigue usando la regla."
                >
                  {regla.excepciones.length > 0 && (
                    <ul className="flex flex-col gap-3">
                      {regla.excepciones.map((excepcion) => (
                        <EditorExcepcion
                          key={excepcion.productoId}
                          excepcion={excepcion}
                          nombre={nombreDe(excepcion.productoId)}
                          candidatosProducto={accion.productos.map((productoId) => ({ id: productoId, nombre: nombreDe(productoId) }))}
                          candidatosOpcion={opcionesCandidatas}
                          onCambio={(cambiada) =>
                            cambiar({ excepciones: regla.excepciones.map((otra) => (otra.productoId === cambiada.productoId ? cambiada : otra)) })
                          }
                          onQuitar={() => cambiar({ excepciones: regla.excepciones.filter((otra) => otra.productoId !== excepcion.productoId) })}
                        />
                      ))}
                    </ul>
                  )}
                  {sinExcepcion.length > 0 && (
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="min-w-[220px] flex-1">
                        <label htmlFor={`${id}-excepcion`} className={LABEL}>
                          Agregar excepción para
                        </label>
                        <select id={`${id}-excepcion`} value={excepcionNueva} onChange={(e) => setExcepcionNueva(e.target.value)} className={INPUT}>
                          <option value="">Elegí un producto</option>
                          {sinExcepcion.map((productoId) => (
                            <option key={productoId} value={productoId}>
                              {nombreDe(productoId)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={!excepcionNueva}
                        onClick={() => {
                          cambiar({
                            excepciones: [...regla.excepciones, { productoId: excepcionNueva, excluirProductos: [], excluirOpciones: [], nota: null }],
                          });
                          setExcepcionNueva("");
                        }}
                      >
                        Agregar
                      </Button>
                    </div>
                  )}
                </Ajuste>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
