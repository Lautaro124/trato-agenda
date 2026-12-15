"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { FilaInterruptor } from "@/components/ui/FilaInterruptor";
import { useAvisos } from "@/components/ui/Avisos";
import { ErrorDeApi } from "@/lib/productos";
import {
  aceptarSugerencia,
  cambiarAutopiloto,
  descartarSugerencia,
  type Aprendizaje,
  type ConfiguracionRecomendaciones,
  type SugerenciaAprendida,
} from "@/lib/recomendaciones";

function chats(n: number): string {
  return n === 1 ? "1 chat" : `${n} chats`;
}

function compras(n: number): string {
  return n === 1 ? "1 compró" : `${n} compraron`;
}

/**
 * Lo que el asistente aprendió de los chats: sugerencias de reglas para
 * aceptar (pausadas o activas) o descartar, y las necesidades que todavía no
 * juntan evidencia. Mismo ciclo que los anuncios: el sistema propone y el
 * dueño decide.
 */
export function SugerenciasAprendidas({
  aprendizaje,
  hayCambios,
  alAceptar,
  alDescartar,
  alCambiar,
  alCrear,
}: {
  aprendizaje: Aprendizaje;
  /** Con cambios sin guardar no se acepta: la regla se guarda en el servidor y pisaría la edición. */
  hayCambios: boolean;
  /** Arma a mano una recomendación nueva a partir de una necesidad que todavía junta evidencia. */
  alCrear: (necesidad: string) => void;
  alAceptar: (sugerenciaId: string, configuracion: ConfiguracionRecomendaciones, reglaId: string) => void;
  alDescartar: (sugerenciaId: string) => void;
  /** Lo que devolvió la API al prender o apagar el autopiloto (puede haber activado sugerencias). */
  alCambiar: (aprendizaje: Aprendizaje) => void;
}) {
  const { avisar } = useAvisos();
  const { sugeridas, enCamino, autopiloto } = aprendizaje;
  const [cambiando, setCambiando] = useState(false);

  const cambiar = async (activo: boolean) => {
    if (cambiando) return;
    if (activo && hayCambios) {
      avisar("Guardá tus cambios antes de prender el autopiloto: puede agregar recomendaciones.", "error");
      return;
    }
    setCambiando(true);
    try {
      const nuevo = await cambiarAutopiloto(activo);
      alCambiar(nuevo);
      const activadas = nuevo.aprendidas.length - aprendizaje.aprendidas.length;
      avisar(
        activo
          ? activadas > 0
            ? `Autopiloto prendido: activamos ${activadas === 1 ? "1 recomendación" : `${activadas} recomendaciones`} con mucha evidencia.`
            : "Autopiloto prendido."
          : "Autopiloto apagado: las sugerencias esperan a que las revises.",
        "exito",
      );
    } catch (e) {
      avisar(e instanceof ErrorDeApi ? e.message : "No pudimos cambiar el autopiloto. Probá de nuevo.", "error");
    } finally {
      setCambiando(false);
    }
  };

  return (
    <section aria-labelledby="aprendidas" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-line bg-card px-5 py-4">
        <div className="flex max-w-[640px] min-w-[260px] flex-1 flex-col gap-1">
          <h2 id="aprendidas" className="font-display text-[16px] font-bold text-ink">
            Trato lee tus chats y te propone recomendaciones
          </h2>
          <p className="text-[13.5px] leading-[1.5] text-ink-secondary">
            Cuando varios clientes cuentan lo mismo y terminan comprando algo, aparece acá. Las que aceptás siguen sumando
            ejemplos y productos de los chats nuevos hasta que las edites. Sólo se usan los chats de tu cuenta.
          </p>
        </div>
        <FilaInterruptor
          titulo={autopiloto ? "Autopiloto prendido" : "Autopiloto apagado"}
          ayuda="Activa sola una sugerencia cuando la contaron al menos 10 clientes y 6 compraron (hasta 2 por día), y te avisa."
          checked={autopiloto}
          onChange={(activo) => void cambiar(activo)}
          className="max-w-[420px] min-w-[260px] flex-1"
        />
      </div>

      {sugeridas.length > 0 ? (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {sugeridas.map((sugerencia) => (
            <Sugerencia
              key={sugerencia.id}
              sugerencia={sugerencia}
              hayCambios={hayCambios}
              alAceptar={alAceptar}
              alDescartar={alDescartar}
            />
          ))}
        </ul>
      ) : (
        <p className="rounded-lg border border-dashed border-line-strong px-5 py-6 text-[14px] text-ink-secondary">
          Por ahora no hay sugerencias nuevas. Aparecen cuando al menos 5 chats cuentan lo mismo y 3 terminan comprando.
        </p>
      )}

      {enCamino.length > 0 && (
        <section aria-labelledby="en-camino" className="flex flex-col gap-2 rounded-lg border border-line bg-card px-5 py-4">
          <div className="flex flex-col gap-0.5">
            <h2 id="en-camino" className="font-display text-[16px] font-bold text-ink">
              Todavía juntando evidencia ({enCamino.length})
            </h2>
            <p className="text-[13.5px] text-ink-secondary">
              Pasan a sugerencia con 5 chats y 3 compras. Si ya sabés qué recomendar, creala vos.
            </p>
          </div>
          <ul className="flex flex-col">
            {enCamino.map((necesidad) => (
              <li key={necesidad.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line py-2 first:border-t-0">
                <span className="min-w-[220px] flex-1 text-[14.5px] text-ink">{necesidad.necesidad}</span>
                <span className="text-[12.5px] text-ink-secondary">
                  {chats(necesidad.chats)} · {compras(necesidad.compras)}
                  {necesidad.faltan.chats > 0 || necesidad.faltan.compras > 0
                    ? ` · faltan ${[
                        necesidad.faltan.chats > 0 ? chats(necesidad.faltan.chats) : null,
                        necesidad.faltan.compras > 0
                          ? `${necesidad.faltan.compras} ${necesidad.faltan.compras === 1 ? "compra" : "compras"}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" y ")}`
                    : ""}
                </span>
                <Button size="sm" variant="ghost" onClick={() => alCrear(necesidad.necesidad)} className="min-h-10">
                  Crear
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}

function Sugerencia({
  sugerencia,
  hayCambios,
  alAceptar,
  alDescartar,
}: {
  sugerencia: SugerenciaAprendida;
  hayCambios: boolean;
  alAceptar: (sugerenciaId: string, configuracion: ConfiguracionRecomendaciones, reglaId: string) => void;
  alDescartar: (sugerenciaId: string) => void;
}) {
  const { avisar, confirmar } = useAvisos();
  const [ocupado, setOcupado] = useState(false);

  const aceptar = async (activar: boolean) => {
    setOcupado(true);
    try {
      const { configuracion, reglaId } = await aceptarSugerencia(sugerencia.id, activar);
      alAceptar(sugerencia.id, configuracion, reglaId);
      avisar(
        activar
          ? "Recomendación activada: el asistente ya la usa."
          : "Recomendación agregada pausada. Revisala, probala y activala cuando quieras.",
        "exito",
      );
    } catch (e) {
      avisar(e instanceof ErrorDeApi ? e.message : "No pudimos agregar la recomendación. Probá de nuevo.", "error");
      setOcupado(false);
    }
  };

  const descartar = async () => {
    const ok = await confirmar({
      titulo: "¿Descartar la sugerencia?",
      texto: "No te la vamos a volver a proponer. Podés crear una recomendación parecida a mano cuando quieras.",
      confirmar: "Sí, descartar",
      tono: "neutro",
    });
    if (!ok) return;
    setOcupado(true);
    try {
      await descartarSugerencia(sugerencia.id);
      alDescartar(sugerencia.id);
    } catch (e) {
      avisar(e instanceof ErrorDeApi ? e.message : "No pudimos descartar la sugerencia. Probá de nuevo.", "error");
      setOcupado(false);
    }
  };

  const sinProductos = sugerencia.regla === null;
  const bloqueada = ocupado || hayCambios || sinProductos;
  const conversion = sugerencia.chats > 0 ? Math.round((sugerencia.compras / sugerencia.chats) * 100) : 0;

  return (
    <li>
      <article
        aria-label={`Sugerencia: ${sugerencia.necesidad}`}
        className="flex h-full flex-col gap-3.5 rounded-lg border border-line bg-card p-5 shadow-sm"
      >
        <div className="flex flex-col gap-2">
          <h3 className="font-display text-[17px] leading-snug font-bold text-ink">{sugerencia.necesidad}</h3>
          <div className="flex items-center gap-2.5 text-[12.5px] text-ink-secondary">
            <span aria-hidden="true" className="h-1.5 flex-1 overflow-hidden rounded-full bg-sunken">
              <span className="block h-full rounded-full bg-success" style={{ width: `${conversion}%` }} />
            </span>
            {chats(sugerencia.chats)} · {compras(sugerencia.compras)}
          </div>
        </div>

        {sugerencia.ejemplos.length > 0 && (
          <div className="flex flex-col gap-1">
            <p className="text-[12.5px] font-bold text-ink-secondary">Cómo lo dijeron</p>
            <ul className="flex flex-col gap-0.5">
              {sugerencia.ejemplos.slice(0, 3).map((ejemplo) => (
                <li key={ejemplo} className="text-[14px] text-ink-secondary italic">
                  «{ejemplo}»
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-col gap-1">
          <p className="text-[12.5px] font-bold text-ink-secondary">Recomendaría</p>
          {sinProductos ? (
            <p className="text-[14px] text-danger-text">Lo que compraron ya no está en tu catálogo.</p>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {sugerencia.productos.map((producto) => (
                <li key={producto.id} className="text-[14px] text-ink">
                  <strong>{producto.nombre}</strong>{" "}
                  <span className="text-[12.5px] text-ink-secondary">
                    · {producto.pedidos === 1 ? "lo pidió 1 chat" : `lo pidieron ${producto.pedidos} chats`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {hayCambios && !sinProductos && (
          <p className="text-[12.5px] text-warning-text">Guardá tus cambios antes de agregar una sugerencia.</p>
        )}

        <div className="mt-auto flex flex-wrap gap-2">
          {!sinProductos && (
            <>
              <Button size="sm" className="min-h-10" disabled={bloqueada} onClick={() => void aceptar(true)}>
                Activar
              </Button>
              <Button size="sm" className="min-h-10" variant="secondary" disabled={bloqueada} onClick={() => void aceptar(false)}>
                Agregar pausada
              </Button>
            </>
          )}
          <Button size="sm" className="min-h-10" variant="ghost" disabled={ocupado} onClick={() => void descartar()}>
            Descartar
          </Button>
        </div>
      </article>
    </li>
  );
}
