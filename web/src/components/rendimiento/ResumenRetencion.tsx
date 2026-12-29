"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { formatearMonto } from "@/lib/productos";
import { obtenerResumenRetencion, type ResumenRetencion as Resumen } from "@/lib/retencion";

const SEGMENTO = "cursor-pointer rounded-sm px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap";

/** Cómo terminaron los pedidos de baja de suscripciones: va al pie de Rendimiento en las cuentas de servicios. */
export function ResumenRetencion() {
  const [dias, setDias] = useState<30 | 90>(30);
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelado = false;
    obtenerResumenRetencion(dias)
      .then((leido) => {
        if (cancelado) return;
        setResumen(leido);
        setError(false);
      })
      .catch(() => !cancelado && setError(true));
    return () => {
      cancelado = true;
    };
  }, [dias]);

  const porcentaje = (parte: number, total: number) => (total > 0 ? Math.round((parte / total) * 100) : 0);

  return (
    <section aria-labelledby="retencion" className="flex flex-col gap-4 rounded-lg border border-line bg-card p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="retencion" className="font-display text-[21px] font-semibold text-ink">Retención de suscripciones</h2>
          <p className="text-[13.5px] text-ink-secondary">Clientes que pidieron la baja y qué pasó después.</p>
        </div>
        <div role="group" aria-label="Período" className="flex gap-1 rounded-md bg-sunken p-1">
          {([30, 90] as const).map((valor) => (
            <button
              key={valor}
              type="button"
              aria-pressed={dias === valor}
              onClick={() => setDias(valor)}
              className={cn(SEGMENTO, dias === valor ? "bg-card text-ink shadow-sm" : "text-ink-secondary")}
            >
              {valor} días
            </button>
          ))}
        </div>
      </div>

      {error && <p className="text-[13.5px] text-danger-text">No pudimos cargar la retención. Probá de nuevo en un rato.</p>}
      {!error && !resumen && <p className="text-[13.5px] text-muted">Cargando…</p>}
      {resumen && resumen.pedidos === 0 && (
        <p className="rounded-md border border-dashed border-line-strong px-4 py-6 text-center text-[13.5px] text-ink-secondary">
          En este período nadie pidió la baja. <Link href="/retencion" className="font-semibold text-primary">Configurá las ofertas</Link>
        </p>
      )}
      {resumen && resumen.pedidos > 0 && (
        <>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
            <Dato titulo="Pedidos de baja" valor={String(resumen.pedidos)} />
            <Dato titulo="Se quedaron" valor={String(resumen.retenidos)} detalle={`${porcentaje(resumen.retenidos, resumen.pedidos)}% de los pedidos`} />
            <Dato titulo="Descuento promedio" valor={resumen.descuentoPromedio === null ? "—" : `${resumen.descuentoPromedio}%`} detalle="De las rebajas aceptadas" />
            <Dato titulo="Seguís cobrando" valor={formatearMonto(resumen.ingresoRetenidoCentavos)} detalle="Por cobro, ya con la rebaja" />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-separate border-spacing-0 overflow-clip rounded-md border border-line text-[13px]">
              <thead>
                <tr className="bg-sunken text-left">
                  <th scope="col" className="w-[40%] border-b border-line p-3 font-semibold">Motivo</th>
                  <th scope="col" className="w-[20%] border-b border-line p-3 text-right font-semibold">Pedidos</th>
                  <th scope="col" className="w-[20%] border-b border-line p-3 text-right font-semibold">Se quedaron</th>
                  <th scope="col" className="w-[20%] border-b border-line p-3 text-right font-semibold">Descuento promedio</th>
                </tr>
              </thead>
              <tbody>
                {resumen.porMotivo.map((fila) => (
                  <tr key={fila.motivo}>
                    <th scope="row" className="border-b border-line p-3 text-left font-semibold">{fila.nombre}</th>
                    <td className="border-b border-line p-3 text-right tabular-nums">{fila.pedidos}</td>
                    <td className="border-b border-line p-3 text-right tabular-nums">
                      {fila.retenidos} · {porcentaje(fila.retenidos, fila.pedidos)}%
                    </td>
                    <td className="border-b border-line p-3 text-right tabular-nums">{fila.descuentoPromedio === null ? "—" : `${fila.descuentoPromedio}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap gap-6">
            <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-3">
              <h3 className="text-[15px] font-semibold text-ink">Dónde se cerró</h3>
              {[
                { etiqueta: "Oferta 1", valor: resumen.porEscalon.escalon1, color: "bg-success" },
                { etiqueta: "Oferta 2", valor: resumen.porEscalon.escalon2, color: "bg-warning" },
                { etiqueta: "Tope", valor: resumen.porEscalon.escalon3, color: "bg-primary" },
                { etiqueta: "Se quedó sin rebaja", valor: resumen.porEscalon.sinRebaja, color: "bg-success-text" },
                { etiqueta: "Se dio de baja", valor: resumen.porEscalon.baja, color: "bg-muted" },
              ].map((barra) => (
                <div key={barra.etiqueta} className="flex flex-col gap-1.5">
                  <span className="flex justify-between text-[13px] text-ink">
                    <span>{barra.etiqueta}</span>
                    <strong className="tabular-nums">{barra.valor}</strong>
                  </span>
                  <span className="block h-2.5 rounded-full bg-sunken">
                    <span className={cn("block h-full rounded-full", barra.color)} style={{ width: `${porcentaje(barra.valor, resumen.pedidos)}%` }} />
                  </span>
                </div>
              ))}
            </div>
            <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-3">
              <h3 className="text-[15px] font-semibold text-ink">Después de la rebaja</h3>
              <p className="flex justify-between text-[15px] text-ink">
                <span>Rebajas que ya terminaron</span>
                <strong className="tabular-nums">{resumen.despues.terminadas}</strong>
              </p>
              <p className="flex justify-between text-[15px] text-ink">
                <span>Siguen pagando precio de lista</span>
                <strong className="tabular-nums text-success-text">{resumen.despues.siguen}</strong>
              </p>
              <p className="flex justify-between text-[15px] text-ink">
                <span>Se dieron de baja igual</span>
                <strong className="tabular-nums text-danger-text">{resumen.despues.volvieronABaja}</strong>
              </p>
              <Link href="/retencion" className="text-[13px] font-semibold text-primary">
                Ajustar las ofertas
              </Link>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function Dato({ titulo, valor, detalle }: Readonly<{ titulo: string; valor: string; detalle?: string }>) {
  return (
    <div className="flex flex-col gap-1 rounded-md border border-line bg-page p-4">
      <span className="text-[13px] text-ink-secondary">{titulo}</span>
      <strong className="font-display text-[27px] text-ink">{valor}</strong>
      {detalle && <span className="text-[12px] text-ink-secondary">{detalle}</span>}
    </div>
  );
}
