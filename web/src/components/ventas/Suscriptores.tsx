"use client";

import { useEffect, useRef, useState } from "react";
import { useAvisos } from "@/components/ui/Avisos";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ErrorDeApi } from "@/lib/productos";
import {
  cancelarSuscriptor,
  ETIQUETA_SUSCRIPTOR,
  listarSuscriptores,
  sigueViva,
  type EstadoSuscriptor,
  type ListadoSuscriptores,
  type Suscriptor,
} from "@/lib/suscriptores";
import { claveDia, diaCorto } from "@/lib/ventas";

const TONO: Record<EstadoSuscriptor, "success" | "warning" | "neutral"> = {
  pendiente: "neutral",
  activa: "success",
  pausada: "warning",
  cancelada: "neutral",
  terminada: "neutral",
};

const dia = (iso: string) => diaCorto(claveDia(new Date(iso)));

/** "3 de 6 cobros · próximo el 26/1". */
function detalle({ cobros, cobrosHechos, proximoCobroAt, finalizadaAt }: Suscriptor): string {
  const cuantos = cobros === null ? `${cobrosHechos}` : `${cobrosHechos} de ${cobros}`;
  return [
    `${cuantos} ${(cobros ?? cobrosHechos) === 1 ? "cobro" : "cobros"}`,
    proximoCobroAt && `próximo el ${dia(proximoCobroAt)}`,
    finalizadaAt && `terminó el ${dia(finalizadaAt)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Los clientes que contrataron una suscripción por el chat. Sin ninguno, la sección no aparece. */
export function Suscriptores() {
  const { confirmar, avisar } = useAvisos();
  const [pagina, setPagina] = useState(1);
  const [recargas, setRecargas] = useState(0);
  const [datos, setDatos] = useState<ListadoSuscriptores | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelando, setCancelando] = useState<string | null>(null);
  const seccion = useRef<HTMLElement>(null);

  useEffect(() => {
    const ctrl = { cancelado: false };
    listarSuscriptores(pagina)
      .then((listado) => {
        if (ctrl.cancelado) return;
        setDatos(listado);
        setError(null);
      })
      .catch(() => !ctrl.cancelado && setError("No pudimos cargar las suscripciones."));
    return () => {
      ctrl.cancelado = true;
    };
  }, [pagina, recargas]);

  // El aviso lleva a `/ventas#suscripciones`, y al abrir la página la sección todavía no está.
  const cargado = datos !== null;
  useEffect(() => {
    if (cargado && window.location.hash === "#suscripciones") seccion.current?.scrollIntoView();
  }, [cargado]);

  const cancelar = async (suscriptor: Suscriptor) => {
    const confirmado = await confirmar({
      titulo: `¿Cancelar la suscripción de ${suscriptor.nombreCliente ?? "este cliente"}?`,
      texto: `Mercado Pago deja de cobrarle ${suscriptor.nombreProducto}. No se puede reactivar: tendría que contratarla de nuevo. Lo que ya pagó no se devuelve.`,
      confirmar: "Sí, cancelar",
      cancelar: "Mantener",
    });
    if (!confirmado) return;
    setCancelando(suscriptor.id);
    try {
      await cancelarSuscriptor(suscriptor.id);
      avisar("Cancelaste la suscripción. Avisale al cliente.");
      setRecargas((n) => n + 1);
    } catch (err) {
      avisar(err instanceof ErrorDeApi ? err.message : "No pudimos cancelar la suscripción.", "error");
    } finally {
      setCancelando(null);
    }
  };

  if (error && !datos) {
    return (
      <p role="alert" className="text-sm text-danger-text">
        {error}
      </p>
    );
  }
  if (!datos || datos.total === 0) return null;
  const paginas = Math.max(1, Math.ceil(datos.total / datos.porPagina));

  return (
    <section ref={seccion} id="suscripciones" aria-labelledby="titulo-suscripciones" className="flex scroll-mt-20 flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="titulo-suscripciones" className="font-display text-[17px] font-bold text-ink">
          Suscripciones
        </h2>
        <span className="text-[12.5px] text-muted">{datos.activas === 1 ? "1 activa" : `${datos.activas} activas`}</span>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger-text">
          {error}
        </p>
      )}
      <ul aria-label="Suscripciones" className="flex flex-col divide-y divide-line overflow-hidden rounded-lg border border-line bg-card">
        {datos.suscripciones.map((suscriptor) => (
          <li key={suscriptor.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 text-[14px] font-semibold break-words text-ink">{suscriptor.nombreCliente ?? "Sin nombre"}</span>
                {suscriptor.dePrueba && <Badge tone="info">Prueba</Badge>}
                <Badge tone={TONO[suscriptor.estado]}>{ETIQUETA_SUSCRIPTOR[suscriptor.estado]}</Badge>
              </div>
              <p className="text-[13px] break-words text-ink-secondary">
                {suscriptor.nombreProducto} · {suscriptor.precio}
              </p>
              <p className="text-[12.5px] text-muted">{detalle(suscriptor)}</p>
              {!suscriptor.conectada && sigueViva(suscriptor.estado) && (
                <p className="mt-1 text-[12.5px] text-warning-text">
                  La cobra una cuenta de Mercado Pago que ya no está conectada: mirala o cancelala desde esa cuenta.
                </p>
              )}
            </div>
            {suscriptor.conectada && sigueViva(suscriptor.estado) && (
              <Button
                variant="secondary"
                size="sm"
                className="self-start sm:self-center"
                aria-label={`Cancelar la suscripción de ${suscriptor.nombreCliente ?? "un cliente sin nombre"}`}
                disabled={cancelando !== null}
                onClick={() => void cancelar(suscriptor)}
              >
                {cancelando === suscriptor.id ? "Cancelando…" : "Cancelar"}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {paginas > 1 && (
        <nav aria-label="Páginas de suscripciones" className="flex items-center justify-center gap-3">
          <Button variant="secondary" size="sm" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>
            Anterior
          </Button>
          <span className="text-[13px] text-ink-secondary">
            Página {pagina} de {paginas}
          </span>
          <Button variant="secondary" size="sm" disabled={pagina >= paginas} onClick={() => setPagina(pagina + 1)}>
            Siguiente
          </Button>
        </nav>
      )}
    </section>
  );
}
