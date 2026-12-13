"use client";

import type { Ref } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { FilaInterruptor } from "@/components/ui/FilaInterruptor";
import { Icono, TextoConDatos, type GrupoDeDatos, type InsertarDato } from "@/components/ui/TextoConDatos";
import { cn } from "@/lib/cn";
import { variablesUsadas } from "@/lib/mensajes";
import { INPUT_FORM } from "@/lib/password";
import {
  esEditable,
  etiquetaDeEstado,
  explicacionDe,
  LARGO_MAX_NOMBRE,
  LARGO_MAX_TEXTO,
  LARGO_MAX_VALOR,
  partesDe,
  problemaDe,
  variableDeTrato,
  VARIABLES_TRATO,
  type DatosPlantilla,
  type Envio,
  type Plantilla,
  type VariablePropia,
} from "@/lib/plantillas";

const ENVIOS: { envio: Envio; texto: string; ayuda: string }[] = [
  { envio: "manual", texto: "La mandás vos", ayuda: "La elegís desde el chat de un cliente y completás lo que falte." },
  {
    envio: "pago",
    texto: "Pago aprobado",
    ayuda:
      "Sale cuando se aprueba un pago, si pasaron más de 24 horas desde el último mensaje del cliente. Cuando Meta la apruebe, vas a poder activarla: reemplaza a la que uses.",
  },
  {
    envio: "seguimiento",
    texto: "Seguimiento",
    ayuda:
      "Sale cuando un cliente dijo que compra más adelante: el día que dijo a las 10, a la hora que dijo, o a los 2 días si no dijo cuándo. Si no contesta, no se le vuelve a escribir. Cuando Meta la apruebe, vas a poder activarla.",
  },
];

/** Qué hace el interruptor de cada envío que sale solo. */
const AYUDA_ACTIVAR: Partial<Record<Envio, string>> = {
  pago: "Meta puede cobrarle cada mensaje entregado a tu cuenta de WhatsApp Business, según sus tarifas. Sólo se manda si la plantilla está aprobada.",
  seguimiento:
    "El asistente va a poder ofrecerle al cliente escribirle más adelante. Meta puede cobrarle cada mensaje entregado a tu cuenta de WhatsApp Business, según sus tarifas. Sólo se manda si la plantilla está aprobada.",
};

const ACCION = "min-h-11 cursor-pointer rounded-md px-3 text-sm font-bold disabled:opacity-50";

function gruposPara(envio: Envio, variables: VariablePropia[]): GrupoDeDatos[] {
  const propias = (tipo: VariablePropia["tipo"]) => variables.filter((variable) => variable.tipo === tipo);
  return [
    { titulo: "De Trato: se completan solas", datos: VARIABLES_TRATO.filter(({ envios }) => envios.includes(envio)) },
    { titulo: "Tuyas: con valor fijo", datos: propias("fija"), vacio: "Todavía no creaste ninguna." },
    {
      titulo: "Tuyas: se escriben al enviar",
      datos: envio === "manual" ? propias("enviar") : [],
      vacio: envio === "manual" ? "Todavía no creaste ninguna." : "No se pueden usar en una plantilla que sale sola.",
    },
  ];
}

/** Con qué se completa una variable del texto. Las propias se pueden escribir acá mismo. */
function FilaVariable({
  clave,
  negocio,
  variable,
  editable,
  onCambiar,
}: Readonly<{
  clave: string;
  negocio: string;
  variable: VariablePropia | undefined;
  editable: boolean;
  onCambiar: (valor: string) => void;
}>) {
  const deTrato = variableDeTrato(clave);
  const fija = variable?.tipo === "fija";
  // El ejemplo ya fue a Meta con la plantilla: después no cambia nada tocarlo.
  const conCampo = !deTrato && variable !== undefined && (fija || editable);
  const campo = `valor-${clave}`;
  let origen = "No existe";
  let ayuda = "Creala o sacala del texto.";
  if (deTrato) {
    origen = "La completa Trato";
    ayuda = `Ejemplo: ${clave === "negocio" ? negocio : deTrato.ejemplo}. ${deTrato.ayuda}`;
  } else if (variable && fija) {
    origen = "Valor fijo";
    ayuda = "Si lo cambiás, cambia en todas tus plantillas.";
  } else if (variable) {
    origen = "Se escribe al enviar";
    ayuda = editable
      ? "Meta lo necesita para revisar la plantilla. No uses datos de un cliente. El valor real lo escribís en cada envío."
      : "Te lo pedimos en cada envío.";
  }
  return (
    <li className="grid gap-x-4 gap-y-2 border-t border-line py-3.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-bold break-words text-ink">{deTrato?.etiqueta ?? variable?.etiqueta ?? `{${clave}}`}</span>
        <span className="text-[13px] text-ink-secondary">{origen}</span>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        {conCampo && (
          <>
            <label htmlFor={campo} className="text-[13px] font-semibold text-ink">
              {fija ? "Valor" : "Ejemplo para Meta"}
            </label>
            <input
              id={campo}
              value={variable.valor}
              maxLength={LARGO_MAX_VALOR}
              aria-describedby={`${campo}-ayuda`}
              onChange={(e) => onCambiar(e.target.value)}
              className={INPUT_FORM}
            />
          </>
        )}
        <span id={`${campo}-ayuda`} className="text-[13px] leading-[1.5] text-ink-secondary">
          {ayuda}
        </span>
      </div>
    </li>
  );
}

/** Copiar, y según de quién sea, eliminarla o dejar de usarla. */
function Acciones({
  plantilla,
  ocupado,
  onDuplicar,
  onEliminar,
  onDescartar,
}: Readonly<{
  plantilla: Plantilla;
  ocupado: boolean;
  onDuplicar: () => void;
  onEliminar: () => void;
  onDescartar: (descartada: boolean) => void;
}>) {
  return (
    <div className="-ml-3 flex flex-wrap gap-1">
      <button type="button" disabled={ocupado} onClick={onDuplicar} className={cn(ACCION, "text-primary-hover hover:bg-primary-subtle")}>
        {plantilla.deTrato ? "Hacer una copia" : "Duplicar"}
      </button>
      {plantilla.deTrato ? (
        <button
          type="button"
          disabled={ocupado}
          onClick={() => onDescartar(!plantilla.descartada)}
          className={cn(ACCION, plantilla.descartada ? "text-primary-hover hover:bg-primary-subtle" : "text-ink-secondary hover:bg-sunken")}
        >
          {plantilla.descartada ? "Volver a usarla" : "No usar esta plantilla"}
        </button>
      ) : (
        <button type="button" disabled={ocupado} onClick={onEliminar} className={cn(ACCION, "text-danger-text hover:bg-danger-subtle")}>
          Eliminar
        </button>
      )}
    </div>
  );
}

/**
 * Una plantilla: cómo se manda, el texto y con qué se completa cada variable.
 * Las propias que ya están en Meta no se editan (se copian), salvo el valor de
 * las variables fijas. Las de Trato se pueden cambiar: al guardar se vuelven
 * una propia nueva. También se pueden dejar de usar.
 */
export function EditorPlantilla({
  plantilla,
  variables,
  negocio,
  conectada,
  activa,
  modificada,
  ocupado,
  insertar,
  onCambio,
  onVariable,
  onCrearVariable,
  onDuplicar,
  onEliminar,
  onRevision,
  onActivar,
  onDescartar,
}: Readonly<{
  plantilla: Plantilla;
  variables: VariablePropia[];
  negocio: string;
  conectada: boolean;
  activa: boolean;
  /** Tiene cambios sin guardar. */
  modificada: boolean;
  ocupado: boolean;
  insertar: Ref<InsertarDato>;
  onCambio: (cambios: Partial<DatosPlantilla>) => void;
  onVariable: (clave: string, valor: string) => void;
  onCrearVariable: () => void;
  onDuplicar: () => void;
  onEliminar: () => void;
  onRevision: () => void;
  onActivar: (activa: boolean) => void;
  onDescartar: (descartada: boolean) => void;
}>) {
  const editable = esEditable(plantilla);
  const { texto: estado, tono } = etiquetaDeEstado(plantilla);
  const usadas = [...new Set(variablesUsadas(plantilla.texto))];
  const problema = editable ? problemaDe(plantilla, variables) : null;
  // Una de Trato sin cambios se prepara tal cual; cambiada, se manda como una propia nueva.
  const sinPreparar = plantilla.deTrato && !plantilla.descartada && !modificada && plantilla.estado === "no_existe";
  const conRevision = plantilla.deTrato ? sinPreparar || (editable && modificada) : editable;
  let textoRevision = sinPreparar ? "Preparar plantilla" : "Mandar a revisión";
  if (ocupado) textoRevision = "Un momento…";
  const largo = plantilla.texto.trim().length;
  const conError = tono === "danger";
  const etiquetas = new Map([...variables, ...VARIABLES_TRATO].map(({ clave, etiqueta }) => [clave, `[${etiqueta}]`]));

  return (
    <section
      aria-labelledby="titulo-plantilla"
      className="flex min-w-0 flex-col gap-6 rounded-lg border border-line bg-card p-5 shadow-sm md:p-6"
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <h2 id="titulo-plantilla" className="min-w-0 font-display text-[22px] leading-[1.3] font-bold text-ink [overflow-wrap:anywhere]">
            {plantilla.nombre.trim() || "Plantilla sin nombre"}
          </h2>
          <Badge tone={tono}>{estado}</Badge>
        </div>
        <output
          className={cn(
            "block text-sm leading-[1.55]",
            conError ? "rounded-sm bg-danger-subtle px-3 py-2.5 text-danger-text" : "text-ink-secondary",
          )}
        >
          {explicacionDe(plantilla, conectada)}
        </output>
        <Acciones
          plantilla={plantilla}
          ocupado={ocupado}
          onDuplicar={onDuplicar}
          onEliminar={onEliminar}
          onDescartar={onDescartar}
        />
      </div>

      {plantilla.deTrato && modificada && (
        <p className="rounded-sm bg-primary-subtle px-3 py-2.5 text-[13.5px] leading-[1.5] text-ink">
          Al guardar, tus cambios quedan en una plantilla tuya y ésta de Trato deja de usarse.
        </p>
      )}

      {editable ? (
        <>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="nombre-plantilla" className="text-sm font-bold text-ink">
              Nombre
            </label>
            <input
              id="nombre-plantilla"
              value={plantilla.nombre}
              maxLength={LARGO_MAX_NOMBRE}
              aria-describedby="ayuda-nombre"
              onChange={(e) => onCambio({ nombre: e.target.value })}
              className={INPUT_FORM}
            />
            <p id="ayuda-nombre" className="text-[13px] text-ink-secondary">
              Sólo lo ves vos.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <h3 id="como-se-manda" className="text-sm font-bold text-ink">
              Cómo se manda
            </h3>
            <fieldset aria-labelledby="como-se-manda" className="grid min-w-0 grid-cols-3 gap-1 rounded-md bg-sunken p-1">
              {ENVIOS.map(({ envio, texto }) => (
                <button
                  key={envio}
                  type="button"
                  aria-pressed={plantilla.envio === envio}
                  onClick={() => onCambio({ envio })}
                  className={cn(
                    "min-h-11 cursor-pointer rounded-[9px] px-1.5 text-sm leading-tight font-bold transition-colors",
                    plantilla.envio === envio ? "bg-card text-ink shadow-sm" : "text-ink-secondary hover:text-ink",
                  )}
                >
                  {texto}
                </button>
              ))}
            </fieldset>
            <p className="text-[13px] text-ink-secondary">
              {ENVIOS.find(({ envio }) => envio === plantilla.envio)?.ayuda}
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor="texto-plantilla" className="text-sm font-bold text-ink">
                Texto del mensaje
              </label>
              <span className="text-[13px] text-ink-secondary tabular-nums">
                {largo} / {LARGO_MAX_TEXTO.toLocaleString("es-AR")}
              </span>
            </div>
            <TextoConDatos
              key={plantilla.id}
              id="texto-plantilla"
              insertarRef={insertar}
              valor={plantilla.texto}
              onCambio={(texto) => onCambio({ texto })}
              grupos={gruposPara(plantilla.envio, variables)}
              accion={
                <button
                  type="button"
                  onClick={onCrearVariable}
                  className="inline-flex min-h-11 flex-none cursor-pointer items-center gap-1.5 self-start rounded-full border border-dashed border-primary-hover bg-card px-3 text-[13px] font-bold text-primary-hover hover:bg-primary-subtle"
                >
                  <Icono d={["M12 5v14", "M5 12h14"]} />
                  Crear variable
                </button>
              }
              filas={6}
              maxLength={LARGO_MAX_TEXTO}
              placeholder="Hola, {nombre}. Te escribimos de {negocio} por…"
              invalido={problema !== null && largo > 0}
              describedBy="ayuda-texto"
            />
            <p id="ayuda-texto" className="text-[13px] leading-[1.5] text-ink-secondary">
              Tocá una variable para insertarla donde está el cursor. El texto tiene que empezar y terminar con palabras, no
              con una variable.
            </p>
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-bold text-ink">Texto del mensaje</h3>
          <p className="rounded-md bg-sunken px-4 py-3.5 text-[15px] leading-[1.55] whitespace-pre-line text-ink [overflow-wrap:anywhere]">
            {partesDe(plantilla.texto, etiquetas).map((parte) => (
              <span key={parte.posicion} className={cn(parte.dato && "font-bold text-primary-active")}>
                {parte.texto}
              </span>
            ))}
          </p>
        </div>
      )}

      {usadas.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="font-display text-[17px] font-bold text-ink">Qué va en cada variable</h3>
          <ul className="flex flex-col">
            {usadas.map((clave) => (
              <FilaVariable
                key={clave}
                clave={clave}
                negocio={negocio}
                variable={variables.find((variable) => variable.clave === clave)}
                editable={editable}
                onCambiar={(valor) => onVariable(clave, valor)}
              />
            ))}
          </ul>
        </div>
      )}

      {/* Si Meta la pausó estando activa, también se tiene que poder apagar. */}
      {plantilla.envio !== "manual" && !modificada && ((plantilla.estado === "aprobada" && !plantilla.descartada) || activa) && (
        <FilaInterruptor
          titulo="Usar esta plantilla"
          ayuda={AYUDA_ACTIVAR[plantilla.envio] ?? ""}
          checked={activa}
          onChange={onActivar}
        />
      )}

      {plantilla.envio === "manual" && plantilla.estado === "aprobada" && !plantilla.descartada && (
        <p className="border-t border-line pt-5 text-[13px] leading-[1.5] text-ink-secondary">
          Para mandarla, abrí el chat del cliente en Inicio y tomá el control. Si pasaron más de 24 horas desde su último
          mensaje, vas a ver el botón «Mandar plantilla».
        </p>
      )}

      {conRevision && (
        <div className="flex flex-col gap-3.5 border-t border-line pt-5">
          {problema && (
            <p role="alert" className="rounded-sm bg-danger-subtle px-3 py-2 text-[13.5px] font-semibold text-danger-text">
              {problema}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex-1 basis-52 text-[13px] leading-[1.5] text-ink-secondary">
              {conectada
                ? "Mientras Meta la revisa no se puede usar ni cambiar el texto."
                : "Para mandarla a revisión, conectá tu WhatsApp Business."}
            </p>
            <Button
              className="min-h-11 max-sm:w-full"
              disabled={ocupado || problema !== null || !conectada}
              onClick={onRevision}
            >
              {textoRevision}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
