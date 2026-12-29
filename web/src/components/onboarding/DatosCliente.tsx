"use client";

import { useId, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import {
  CAMPOS_ESTANDAR,
  IDENTIFICADORES,
  LARGO_MAX_ETIQUETA,
  MAX_CAMPOS_PERSONALIZADOS,
  type DatosClienteState,
} from "@/lib/datos-cliente";
import { chip } from "./controles";

/**
 * Qué datos le pide el asistente de ventas al cliente. Lo usan el paso
 * "Datos del cliente" de /contanos y la sección de /cuenta.
 *
 * Se arma en tres bloques: cómo identificarlo (siempre), para el envío (sólo
 * si hace envíos) y otros datos. Así se nota qué cambia al elegir "Sí" o "No".
 */

const TILDE = (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

const ICONO_CAMION = (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" />
    <path d="M15 18H9" />
    <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14" />
    <circle cx="17" cy="18" r="2" />
    <circle cx="7" cy="18" r="2" />
  </svg>
);

const ICONO_LOCAL = (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7" />
    <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
    <path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4" />
    <path d="M2 7h20" />
    <path d="M22 7v3a2 2 0 0 1-2 2a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7" />
  </svg>
);

const ICONO_SIN_UBICACION = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M20 10c0 4.99-5.54 10.19-7.4 11.8a1 1 0 0 1-1.2 0C9.54 20.19 4 14.99 4 10a8 8 0 0 1 16 0" />
    <circle cx="12" cy="10" r="3" />
    <path d="m4 4 16 16" />
  </svg>
);

const ICONO_INFO = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="10" />
    <path d="M12 16v-4" />
    <path d="M12 8h.01" />
  </svg>
);

/** El punto de un radio dibujado: relleno cuando está elegido. */
function PuntoRadio({ activo, chico }: Readonly<{ activo: boolean; chico?: boolean }>) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid flex-none place-items-center rounded-full border-2",
        chico ? "size-[18px]" : "size-[22px]",
        activo ? "border-primary bg-primary" : "border-line-strong bg-card",
      )}
    >
      {activo && <span className={cn("rounded-full bg-primary-on", chico ? "size-2" : "size-2.5")} />}
    </span>
  );
}

function TarjetaEnvios({
  activo,
  titulo,
  descripcion,
  icono,
  onElegir,
}: Readonly<{
  activo: boolean;
  titulo: string;
  descripcion: string;
  icono: ReactNode;
  onElegir: () => void;
}>) {
  const id = useId();
  return (
    <button
      type="button"
      role="radio"
      aria-checked={activo}
      aria-labelledby={`${id}-titulo`}
      aria-describedby={`${id}-descripcion`}
      onClick={onElegir}
      className={cn(
        "flex cursor-pointer flex-col items-start gap-2 rounded-lg border-2 px-5 py-[18px] text-left",
        activo ? "border-primary bg-primary-subtle shadow-sm" : "border-line bg-card hover:border-line-strong",
      )}
    >
      <span className="flex w-full items-center justify-between">
        <span
          className={cn(
            "grid size-10 place-items-center rounded-md",
            activo ? "bg-primary text-primary-on" : "bg-sunken text-ink-secondary",
          )}
        >
          {icono}
        </span>
        <PuntoRadio activo={activo} />
      </span>
      <span id={`${id}-titulo`} className="font-display text-[17px] font-bold text-ink">
        {titulo}
      </span>
      <span id={`${id}-descripcion`} className="text-[14px] leading-[1.5] text-ink-secondary">
        {descripcion}
      </span>
    </button>
  );
}

function HaceEnvios({ datos }: Readonly<{ datos: DatosClienteState }>) {
  const id = useId();
  return (
    <div className="flex flex-col gap-3">
      <p id={id} className="text-[15px] font-bold text-ink">
        ¿Hacés envíos?
      </p>
      <div role="radiogroup" aria-labelledby={id} className="grid gap-3 sm:grid-cols-2">
        <TarjetaEnvios
          activo={datos.haceEnvios}
          titulo="Sí, hago envíos"
          descripcion="Mandás los pedidos a domicilio. El asistente le pide al cliente la dirección y lo necesario para el envío."
          icono={ICONO_CAMION}
          onElegir={() => datos.setHaceEnvios(true)}
        />
        <TarjetaEnvios
          activo={!datos.haceEnvios}
          titulo="No hago envíos"
          descripcion="El cliente retira el pedido o lo coordinás en persona. El asistente sólo le pide cómo identificarlo."
          icono={ICONO_LOCAL}
          onElegir={() => datos.setHaceEnvios(false)}
        />
      </div>
    </div>
  );
}

function Encabezado({ id, titulo, children }: Readonly<{ id?: string; titulo: string; children: ReactNode }>) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-[15px] font-bold text-ink">{titulo}</p>
      <p id={id} className="text-[13px] leading-[1.5] text-ink-secondary">
        {children}
      </p>
    </div>
  );
}

function Identificador({ datos }: Readonly<{ datos: DatosClienteState }>) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2.5">
      <Encabezado id={id} titulo="Para identificarlo">
        Elegí cómo querés que te diga quién es. Lo pide en todos los pedidos; el teléfono ya lo tenés por WhatsApp.
      </Encabezado>
      <div role="radiogroup" aria-labelledby={id} className="grid gap-2 sm:grid-cols-3">
        {IDENTIFICADORES.map((opcion) => {
          const activo = datos.identificador === opcion.valor;
          return (
            <button
              key={opcion.valor}
              type="button"
              role="radio"
              aria-checked={activo}
              aria-label={opcion.etiqueta}
              onClick={() => datos.setIdentificador(opcion.valor)}
              className={cn(
                "flex min-h-[60px] cursor-pointer items-center gap-2.5 rounded-md border-2 px-3.5 py-2.5 text-left",
                activo ? "border-primary bg-primary-subtle" : "border-line bg-card hover:border-line-strong",
              )}
            >
              <PuntoRadio activo={activo} chico />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className={cn("text-[14px] text-ink", activo ? "font-bold" : "font-semibold")}>{opcion.etiqueta}</span>
                <span className="text-[12.5px] text-ink-secondary">{opcion.ejemplo}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** El chip "Obligatorio" de un campo tildado: apagado, el asistente lo pide pero no lo exige. */
function ChipObligatorio({
  etiqueta,
  obligatorio,
  onCambio,
}: Readonly<{
  etiqueta: string;
  obligatorio: boolean;
  onCambio: (obligatorio: boolean) => void;
}>) {
  return (
    <button
      type="button"
      aria-pressed={obligatorio}
      aria-label={`${etiqueta} obligatorio`}
      onClick={() => onCambio(!obligatorio)}
      className={cn(chip(obligatorio), "flex-none whitespace-nowrap")}
    >
      Obligatorio
    </button>
  );
}

function FilaCampo({
  etiqueta,
  activo,
  onAlternar,
  children,
}: Readonly<{
  etiqueta: string;
  activo: boolean;
  onAlternar?: () => void;
  children?: ReactNode;
}>) {
  const marca = (
    <span
      aria-hidden
      className={cn(
        "grid size-[18px] flex-none place-items-center rounded-[6px] border",
        activo ? "border-primary bg-primary text-primary-on" : "border-line-strong bg-card",
      )}
    >
      {activo && TILDE}
    </span>
  );
  const texto = (
    <span className={cn("min-w-0 flex-1 text-[14px] break-words text-ink", activo && "font-semibold")}>{etiqueta}</span>
  );
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2.5 rounded-sm border px-[13px] py-[9px]",
        activo ? "border-primary bg-primary-subtle" : "border-line bg-card hover:border-line-strong",
      )}
    >
      {onAlternar ? (
        <button
          type="button"
          aria-pressed={activo}
          onClick={onAlternar}
          className="flex min-h-8 min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left select-none"
        >
          {marca}
          {texto}
        </button>
      ) : (
        <span className="flex min-h-8 min-w-0 flex-1 items-center gap-2.5">
          {marca}
          {texto}
        </span>
      )}
      {children}
    </div>
  );
}

/** Una fila por campo estándar del grupo (de envío o no), con su chip si está tildado. */
function CamposEstandar({ datos, envio }: Readonly<{ datos: DatosClienteState; envio: boolean }>) {
  return (
    <>
      {CAMPOS_ESTANDAR.filter((campo) => campo.envio === envio).map((campo) => {
        const obligatorio = datos.estandar[campo.tipo];
        const activo = obligatorio !== undefined;
        return (
          <FilaCampo key={campo.tipo} etiqueta={campo.etiqueta} activo={activo} onAlternar={() => datos.alternarEstandar(campo.tipo)}>
            {activo && (
              <ChipObligatorio
                etiqueta={campo.etiqueta}
                obligatorio={obligatorio}
                onCambio={(valor) => datos.fijarObligatorioEstandar(campo.tipo, valor)}
              />
            )}
          </FilaCampo>
        );
      })}
    </>
  );
}

function ParaElEnvio({ datos, puedeRetirar }: Readonly<{ datos: DatosClienteState; puedeRetirar?: boolean }>) {
  const conRetiro =
    "Si también se puede retirar en tu local, el asistente pregunta primero «¿envío o retiro?» y pide estos datos sólo si elige envío.";
  const sinRetiro = "Como no hay retiro en el local, todos los pedidos van con envío: el asistente pide estos datos siempre.";
  let retiro = puedeRetirar ? conRetiro : sinRetiro;
  if (puedeRetirar === undefined) retiro = `${conRetiro} Si no hay retiro, los pide siempre.`;
  return (
    <div className="flex flex-col gap-2.5 border-t border-line pt-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-[1_1_280px]">
          <Encabezado titulo="Para el envío">
            Tildá lo que necesitás para mandar el pedido. «Obligatorio» quiere decir que no cierra el pedido sin ese dato.
          </Encabezado>
        </div>
        <span className="inline-flex flex-none items-center gap-1.5 rounded-full bg-success-subtle px-2.5 py-1 text-[12.5px] font-semibold text-success-text">
          <span className="[&>svg]:size-3.5">{ICONO_CAMION}</span>
          <span>Porque hacés envíos</span>
        </span>
      </div>
      <div className="flex flex-col gap-1.5">
        <CamposEstandar datos={datos} envio />
      </div>
      <p className="mt-1 text-[13px] leading-[1.5] text-ink-secondary">{retiro}</p>
    </div>
  );
}

function SinEnvio() {
  return (
    <div role="note" className="flex items-start gap-3 rounded-md bg-sunken px-4 py-3.5">
      <span className="mt-px flex-none text-ink-secondary">{ICONO_SIN_UBICACION}</span>
      <div className="flex flex-col gap-0.5">
        <p className="text-[14px] font-bold text-ink">No le pide dirección</p>
        <p className="text-[13px] leading-[1.5] text-ink-secondary">
          Como no hacés envíos, no hace falta código postal, dirección, provincia ni país. Si cambiás a «Sí, hago
          envíos», los podés elegir acá.
        </p>
      </div>
    </div>
  );
}

function OtrosDatos({ datos }: Readonly<{ datos: DatosClienteState }>) {
  return (
    <div className="flex flex-col gap-2.5 border-t border-line pt-5">
      <Encabezado titulo="Otro dato que necesites">
        Opcional. Por ejemplo: talle, color preferido o entre qué calles vive.
      </Encabezado>
      <div className="flex flex-col gap-1.5">
        <CamposEstandar datos={datos} envio={false} />
        {datos.personalizados.map((campo) => (
          <FilaCampo key={campo.etiqueta} etiqueta={campo.etiqueta} activo>
            <ChipObligatorio
              etiqueta={campo.etiqueta}
              obligatorio={campo.obligatorio}
              onCambio={(valor) => datos.fijarObligatorioPersonalizado(campo.etiqueta, valor)}
            />
            <button
              type="button"
              aria-label={`Quitar ${campo.etiqueta}`}
              onClick={() => datos.quitarPersonalizado(campo.etiqueta)}
              className="grid size-8 flex-none cursor-pointer place-items-center rounded-full text-ink-secondary hover:bg-sunken hover:text-ink"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden>
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </FilaCampo>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <input
          value={datos.nuevo}
          onChange={(e) => datos.cambiarNuevo(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              datos.agregarPersonalizado();
            }
          }}
          maxLength={LARGO_MAX_ETIQUETA}
          disabled={datos.personalizadosLlenos}
          aria-label="Nuevo dato del cliente"
          placeholder="Agregar otro dato"
          className="box-border min-w-0 flex-1 rounded-md border border-line bg-card px-[13px] py-[11px] font-body text-[13.5px] text-ink outline-none focus:border-[var(--color-semantic-border-focus)] disabled:bg-sunken"
        />
        <Button variant="secondary" size="md" onClick={datos.agregarPersonalizado} disabled={datos.personalizadosLlenos}>
          Agregar
        </Button>
      </div>
      {datos.avisoNuevo && (
        <output className="block text-[12.5px] text-danger-text">{datos.avisoNuevo}</output>
      )}
      {datos.personalizadosLlenos && (
        <p className="text-[12.5px] text-muted">Llegaste al máximo de {MAX_CAMPOS_PERSONALIZADOS} datos propios.</p>
      )}
      <p className="flex items-start gap-2 text-[12.5px] leading-[1.5] text-ink-secondary">
        <span className="mt-0.5 flex-none">{ICONO_INFO}</span>
        <span>
          No se puede pedir DNI, pasaporte ni otros documentos de identidad, números de tarjeta o de cuenta bancaria:
          las políticas de WhatsApp no lo permiten.
        </span>
      </p>
    </div>
  );
}

/** "Le pide el nombre y, para mandarle el pedido, código postal y dirección." */
function resumen(datos: DatosClienteState): string {
  const frase = IDENTIFICADORES.find((opcion) => opcion.valor === datos.identificador)?.frase ?? "el nombre";
  const etiquetas = datos.campos.map(({ etiqueta }) =>
    etiqueta === etiqueta.toUpperCase() ? etiqueta : etiqueta[0].toLowerCase() + etiqueta.slice(1),
  );
  const lista = etiquetas.length > 1 ? `${etiquetas.slice(0, -1).join(", ")} y ${etiquetas.at(-1)}` : (etiquetas[0] ?? "");
  if (etiquetas.length === 0) {
    return datos.haceEnvios ? `Le pide sólo ${frase}. Tildá qué necesitás para el envío.` : `Le pide sólo ${frase}. Nada de dirección.`;
  }
  return datos.haceEnvios ? `Le pide ${frase} y, para el pedido, ${lista}.` : `Le pide ${frase} y ${lista}. Nada de dirección.`;
}

/**
 * `puedeRetirar`: lo que dice el paso "Tu local". Sin saberlo (en /cuenta, que
 * edita el local en otra sección) la explicación cubre los dos casos.
 */
/**
 * Con `enColumnas` (la tarjeta ancha de /cuenta) los bloques van en dos
 * columnas sobre paneles, sin otra tarjeta adentro de la tarjeta.
 */
export function EditorDatosCliente({
  datos,
  puedeRetirar,
  enColumnas = false,
  sinEnvios = false,
}: Readonly<{
  datos: DatosClienteState;
  puedeRetirar?: boolean;
  enColumnas?: boolean;
  /** Cuenta de servicios: no se manda nada, así que no se pregunta por envíos. */
  sinEnvios?: boolean;
}>) {
  if (enColumnas) {
    const panel = "flex flex-col gap-6 rounded-md bg-page p-4 sm:p-5";
    return (
      <div className="flex flex-col gap-6">
        {!sinEnvios && <HaceEnvios datos={datos} />}
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <div className={panel}>
            <Identificador datos={datos} />
            {sinEnvios ? null : datos.haceEnvios ? <ParaElEnvio datos={datos} puedeRetirar={puedeRetirar} /> : <SinEnvio />}
          </div>
          <div className="flex flex-col gap-5">
            <div className={panel}>
              <OtrosDatos datos={datos} />
            </div>
            <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-md border border-dashed border-line-strong px-5 py-4">
              <span className="text-[13px] font-bold text-ink-secondary">En resumen</span>
              <span aria-live="polite" className="text-[14px] leading-[1.5] text-ink">
                {resumen(datos)}
              </span>
            </p>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="flex max-w-[720px] flex-col gap-6">
      {!sinEnvios && <HaceEnvios datos={datos} />}

      <div className="flex flex-col gap-6 rounded-lg border border-line bg-card p-5 shadow-sm sm:p-6">
        <Identificador datos={datos} />
        {sinEnvios ? null : datos.haceEnvios ? <ParaElEnvio datos={datos} puedeRetirar={puedeRetirar} /> : <SinEnvio />}
        <OtrosDatos datos={datos} />
      </div>

      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-md border border-dashed border-line-strong px-5 py-4">
        <span className="text-[13px] font-bold text-ink-secondary">En resumen</span>
        <span aria-live="polite" className="text-[14px] leading-[1.5] text-ink">
          {resumen(datos)}
        </span>
      </p>
    </div>
  );
}
