"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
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
}: {
  aprendizaje: Aprendizaje;
  /** Con cambios sin guardar no se acepta: la regla se guarda en el servidor y pisaría la edición. */
  hayCambios: boolean;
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
    <section aria-labelledby="aprendidas" className="flex flex-col gap-3">
      <div className="flex max-w-[720px] flex-col gap-1">
        <h2 id="aprendidas" className="font-display text-[17px] font-bold text-ink">
          Sugeridas a partir de tus chats
        </h2>
        <p className="text-[13.5px] text-ink-secondary">
          Trato lee qué necesitan tus clientes y qué terminan comprando. Cuando varios chats cuentan lo mismo, te propone
          una recomendación. Las que aceptás siguen sumando ejemplos y productos de los chats nuevos hasta que las
          edites. Sólo se usan los chats de tu cuenta.
        </p>
      </div>

      <FilaInterruptor
        titulo="Autopiloto"
        ayuda="Activa sola una sugerencia cuando la contaron al menos 10 clientes y 6 compraron (hasta 2 por día), y te avisa. Las demás esperan a que las revises."
        checked={autopiloto}
        onChange={(activo) => void cambiar(activo)}
        className="max-w-[720px] bg-card"
      />

      {sugeridas.length > 0 && (
        <ul className="grid gap-3 lg:grid-cols-2">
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
      )}

      {enCamino.length > 0 && (
        <details className="rounded-lg border border-line bg-card p-4">
          <summary className="cursor-pointer font-display text-[15px] font-bold text-ink">
            Lo que preguntan y todavía no tiene recomendación ({enCamino.length})
          </summary>
          <p className="mt-2 text-[13px] text-ink-secondary">
            Se convierte en sugerencia cuando lo cuentan al menos 5 chats y 3 compran. Si ya sabés qué recomendar, podés
            crear la recomendación vos.
          </p>
          <ul className="mt-3 flex flex-col gap-2">
            {enCamino.map((necesidad) => (
              <li key={necesidad.id} className="flex flex-wrap items-baseline justify-between gap-2 border-t border-line pt-2">
                <span className="text-[14px] text-ink">{necesidad.necesidad}</span>
                <span className="text-[12.5px] text-muted">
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
              </li>
            ))}
          </ul>
        </details>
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

  return (
    <li>
      <article
        aria-label={`Sugerencia: ${sugerencia.necesidad}`}
        className="flex h-full flex-col gap-3 rounded-lg border border-line bg-card p-4 shadow-sm"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="info">Sugerida</Badge>
          <span className="text-[12.5px] text-muted">
            {chats(sugerencia.chats)} · {compras(sugerencia.compras)}
          </span>
        </div>
        <h3 className="font-display text-[16px] font-semibold text-ink">{sugerencia.necesidad}</h3>

        {sugerencia.ejemplos.length > 0 && (
          <div>
            <p className="text-[12.5px] font-semibold text-ink-secondary">Cómo lo dijeron</p>
            <ul className="mt-1 flex flex-col gap-0.5">
              {sugerencia.ejemplos.slice(0, 3).map((ejemplo) => (
                <li key={ejemplo} className="text-[13.5px] text-ink-secondary italic">
                  «{ejemplo}»
                </li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <p className="text-[12.5px] font-semibold text-ink-secondary">Recomendaría</p>
          {sinProductos ? (
            <p className="mt-1 text-[13.5px] text-danger-text">Lo que compraban estos clientes ya no está en tu catálogo.</p>
          ) : (
            <ul className="mt-1 flex flex-col gap-0.5">
              {sugerencia.productos.map((producto) => (
                <li key={producto.id} className="text-[14px] text-ink">
                  <strong>{producto.nombre}</strong>{" "}
                  <span className="text-[12.5px] text-muted">
                    ({producto.pedidos === 1 ? "lo pidió 1 chat" : `lo pidieron ${producto.pedidos} chats`})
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
          <Button size="sm" disabled={bloqueada} onClick={() => void aceptar(true)}>
            Activar
          </Button>
          <Button size="sm" variant="secondary" disabled={bloqueada} onClick={() => void aceptar(false)}>
            Agregar pausada para revisar
          </Button>
          <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => void descartar()}>
            Descartar
          </Button>
        </div>
      </article>
    </li>
  );
}
