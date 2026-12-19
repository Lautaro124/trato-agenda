"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { aBorradorCobro, aCobroManual, CamposCobroManual, type BorradorCobro } from "./ControlesCobroManual";
import { apiFetch } from "@/lib/api";
import {
  guardarCondicionesPago,
  obtenerCondicionesPago,
  problemaDeCobroManual,
  type CobroManual,
  type CondicionesPago,
} from "@/lib/condiciones-pago";
import { ErrorDeApi } from "@/lib/productos";

/** La forma de cobro elegida: una sola de las tres. */
type ModoCobro = "link" | CobroManual["modo"];

/** Los campos de los dos modos manuales se guardan aunque no estén elegidos: cambiar de opción no borra lo escrito. */
type Borrador = { modo: ModoCobro; alias: string; titular: string; mensaje: string };

/**
 * Lo guardado como una de las tres opciones. Una cuenta de antes, con link y un
 * cobro manual de respaldo, se ve como "Link de pago" si Mercado Pago está
 * conectado; sin conectar, el link no cobra y se ve el cobro manual.
 */
function aBorrador(condiciones: CondicionesPago, mpConectado: boolean): Borrador {
  const campos = aBorradorCobro(condiciones.cobroManual);
  const manual = condiciones.cobroManual?.modo;
  const modo: ModoCobro = manual && (!condiciones.ofreceLink || !mpConectado) ? manual : "link";
  return { modo, alias: campos.alias, titular: campos.titular, mensaje: campos.mensaje };
}

/** Lo que viaja a la API: con el link no queda cobro manual (dólares y efectivo se coordinan por el chat). */
function aGuardar(borrador: Borrador): { ofreceLink: boolean; cobroManual: CobroManual | null } {
  if (borrador.modo === "link") return { ofreceLink: true, cobroManual: null };
  return { ofreceLink: false, cobroManual: aCobroManual({ ...borrador, modo: borrador.modo }) };
}

const MODOS: Array<{ valor: ModoCobro; texto: string; detalle: string; icono: string }> = [
  {
    valor: "link",
    texto: "Link de pago",
    detalle: "Trato lo gestiona con Mercado Pago: el cobro se registra solo.",
    icono: "MP",
  },
  { valor: "transferencia", texto: "Transferencia", detalle: "Le pasa tu alias para transferir.", icono: "$" },
  { valor: "otro_canal", texto: "Otro canal", detalle: "Le manda tu mensaje para cobrarle por otro lado.", icono: "↗" },
];

/**
 * Cómo cobra el asistente (LAU-34): con el link de Mercado Pago, por
 * transferencia o por otro canal; una sola. El descuento en efectivo
 * (Promociones) y las cuotas (EditorProducto) son del catálogo.
 */
export function SeccionFormasDePago() {
  const [guardado, setGuardado] = useState<CondicionesPago | null>(null);
  const [mpConectado, setMpConectado] = useState<boolean | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    // Desde el paso del Home (/cuenta#formas-de-pago): la sección se monta después
    // de la sesión, así que el navegador puede no haber encontrado el ancla.
    if (window.location.hash === "#formas-de-pago") {
      document.getElementById("formas-de-pago")?.scrollIntoView({ block: "start" });
    }
    obtenerCondicionesPago()
      .then(setGuardado)
      .catch(() => setError(true));
    apiFetch("/mercadopago/estado")
      .then((res) => (res.ok ? (res.json() as Promise<{ conectada: boolean }>) : null))
      .then((estado) => setMpConectado(estado?.conectada ?? false))
      .catch(() => setMpConectado(false));
  }, []);

  return (
    <section
      id="formas-de-pago"
      aria-label="Formas de pago"
      className="flex scroll-mt-20 flex-col rounded-lg border border-line bg-card p-5"
    >
      <h2 className="mb-2 font-display text-[15px] font-bold text-ink">Formas de pago</h2>
      <p className="mb-4 text-[13.5px] leading-[1.6] text-ink-secondary">
        Elegí cómo le cobra tu asistente a tus clientes. Los totales los calcula Trato.
      </p>
      {guardado && mpConectado !== null ? (
        // Se monta con lo guardado: el editor toma su estado inicial una sola vez.
        <Editor guardado={guardado} mpConectado={mpConectado} onGuardado={setGuardado} />
      ) : (
        <p className="text-[13px] text-muted">{error ? "No pudimos cargar esta sección." : "Cargando…"}</p>
      )}
    </section>
  );
}

function Editor({
  guardado,
  mpConectado,
  onGuardado,
}: {
  guardado: CondicionesPago;
  mpConectado: boolean;
  onGuardado: (condiciones: CondicionesPago) => void;
}) {
  const [borrador, setBorrador] = useState<Borrador>(() => aBorrador(guardado, mpConectado));
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; tono: "ok" | "error" } | null>(null);

  const aEnviar = aGuardar(borrador);
  const problema = borrador.modo === "link" ? null : problemaDeCobroManual(aEnviar.cobroManual);
  const hayCambios = JSON.stringify(aEnviar) !== JSON.stringify(aGuardar(aBorrador(guardado, mpConectado)));

  const cambiar = (cambio: Partial<BorradorCobro> | Partial<Borrador>) =>
    setBorrador((previo) => ({ ...previo, ...(cambio as Partial<Borrador>) }));

  const guardar = () => {
    if (problema) return;
    setGuardando(true);
    setAviso(null);
    guardarCondicionesPago(aEnviar)
      .then((nuevas) => {
        onGuardado(nuevas);
        setBorrador((previo) => ({ ...aBorrador(nuevas, mpConectado), alias: previo.alias, titular: previo.titular, mensaje: previo.mensaje }));
        setAviso({ texto: "Listo: tu asistente ya cobra de esta forma.", tono: "ok" });
      })
      .catch((e: unknown) =>
        setAviso({
          texto: e instanceof ErrorDeApi ? e.message : "No pudimos guardar los cambios. Probá de nuevo.",
          tono: "error",
        }),
      )
      .finally(() => setGuardando(false));
  };

  return (
    <>
      <fieldset>
        <legend className="mb-2 text-[13.5px] font-semibold text-ink">¿Cómo cobrás?</legend>
        <div className="flex flex-col gap-2">
          {MODOS.map((opcion) => {
            const elegido = borrador.modo === opcion.valor;
            return (
              <label
                key={opcion.valor}
                className={cn(
                  "relative flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--color-semantic-border-focus)]",
                  elegido ? "border-primary bg-primary-subtle" : "border-line bg-card hover:bg-page",
                )}
              >
                <input
                  type="radio"
                  name="forma-de-cobro"
                  value={opcion.valor}
                  checked={elegido}
                  onChange={() => cambiar({ modo: opcion.valor })}
                  className="absolute inset-0 m-0 cursor-pointer appearance-none opacity-0"
                />
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-9 flex-none place-items-center rounded-full text-[12.5px] font-bold",
                    elegido ? "bg-primary text-primary-on" : "bg-sunken text-ink-secondary",
                  )}
                >
                  {opcion.icono}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-semibold text-ink">{opcion.texto}</span>
                  <span className="block text-[12px] leading-[1.4] text-muted">{opcion.detalle}</span>
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-[18px] flex-none place-items-center rounded-full border-2",
                    elegido ? "border-primary" : "border-line",
                  )}
                >
                  {elegido && <span className="size-2 rounded-full bg-primary" />}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {borrador.modo === "link" &&
        (mpConectado ? (
          <p className="mt-3 rounded-md bg-success-subtle px-3 py-2 text-[12.5px] leading-[1.5] text-success-text">
            <strong>Mercado Pago conectado.</strong> Tu asistente le manda al cliente un link de pago a tu nombre y la
            venta se registra sola cuando se acredita. Los pedidos en dólares o en efectivo se coordinan por el chat.
          </p>
        ) : (
          <p className="mt-3 rounded-md bg-warning-subtle px-3 py-2 text-[12.5px] leading-[1.5] text-warning-text">
            Para cobrar con link, conectá Mercado Pago arriba, en Conexiones. Hasta entonces, tu asistente anota los
            pedidos y los cobros se coordinan por el chat.
          </p>
        ))}
      <CamposCobroManual cobro={borrador} onCambio={cambiar} conMensaje />

      <p className="mt-4 text-[12.5px] leading-[1.5] text-muted">
        Las cuotas se configuran en cada producto, en{" "}
        <Link href="/productos" className="font-semibold text-primary-hover underline">
          Productos
        </Link>
        . Son sólo para productos en pesos
        {borrador.modo === "link" && mpConectado
          ? ": si son sin interés, activalas también en tu cuenta de Mercado Pago (el costo lo absorbés vos)."
          : ": tu asistente informa el total y vos cobrás."}
      </p>

      <div className="mt-auto flex flex-wrap items-center gap-3 pt-5">
        <Button variant="secondary" size="md" onClick={guardar} disabled={!hayCambios || guardando || problema !== null}>
          {guardando ? "Guardando…" : "Guardar formas de pago"}
        </Button>
        {hayCambios && problema && (
          <p role="alert" className="text-[13px] text-danger-text">
            {problema}
          </p>
        )}
        {aviso && (
          <p role="status" className={aviso.tono === "ok" ? "text-[13px] text-success-text" : "text-[13px] text-danger-text"}>
            {aviso.texto}
          </p>
        )}
      </div>
    </>
  );
}
