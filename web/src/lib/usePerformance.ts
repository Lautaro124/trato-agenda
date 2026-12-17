"use client";

import { useEffect, useSyncExternalStore } from "react";
import { ErrorDeApi } from "@/lib/productos";
import { ERROR_DE_CARGA, obtenerPerformance, type FiltrosPerformance, type Performance } from "@/lib/performance";
import { claveDia } from "@/lib/ventas";

/**
 * Las respuestas de `GET /performance` que comparten las tarjetas del panel:
 * varias tarjetas con el mismo período piden una sola vez. Un período que
 * llega hasta hoy se refresca solo cada 30 s, sólo con la pestaña a la vista.
 */

export type EstadoPerformance = { datos: Performance | null; error: string | null; recibida: number | null };

const EN_VIVO_CADA_MS = 30_000;
const VACIO: EstadoPerformance = { datos: null, error: null, recibida: null };

type Entrada = EstadoPerformance & { pidiendo: boolean };

const cache = new Map<string, Entrada>();
const oyentes = new Map<string, Set<() => void>>();

function avisar(clave: string) {
  for (const oyente of oyentes.get(clave) ?? []) oyente();
}

function pedir(clave: string, deFondo: boolean) {
  const actual = cache.get(clave);
  if (actual?.pidiendo) return;
  cache.set(clave, { ...(actual ?? VACIO), pidiendo: true });
  obtenerPerformance(JSON.parse(clave) as FiltrosPerformance)
    .then((datos) => cache.set(clave, { datos, error: null, recibida: Date.now(), pidiendo: false }))
    .catch((err: unknown) => {
      const previo = cache.get(clave) ?? { ...VACIO, pidiendo: false };
      // Un refresco de fondo que falla deja a la vista lo último que llegó.
      const mensaje = err instanceof ErrorDeApi ? err.message : ERROR_DE_CARGA;
      const error = deFondo && previo.datos ? null : mensaje;
      cache.set(clave, { ...previo, error, pidiendo: false });
    })
    .finally(() => avisar(clave));
}

/** Vuelve a pedir todo lo que se mostró (el botón Reintentar). */
export function reintentarPerformance() {
  for (const [clave, entrada] of cache) {
    if (entrada.error) {
      cache.set(clave, { ...entrada, error: null });
      pedir(clave, false);
      avisar(clave);
    }
  }
}

function claveDe(filtros: FiltrosPerformance | null): string | null {
  return filtros ? JSON.stringify({ desde: filtros.desde, hasta: filtros.hasta, moneda: filtros.moneda, zona: filtros.zona }) : null;
}

export function usePerformance(filtros: FiltrosPerformance | null): EstadoPerformance {
  const clave = claveDe(filtros);

  const estado = useSyncExternalStore(
    (oyente) => {
      if (!clave) return () => {};
      const lista = oyentes.get(clave) ?? new Set();
      lista.add(oyente);
      oyentes.set(clave, lista);
      return () => lista.delete(oyente);
    },
    () => (clave ? (cache.get(clave) ?? VACIO) : VACIO),
    () => VACIO,
  );

  useEffect(() => {
    if (!clave) return;
    const entrada = cache.get(clave);
    if (!entrada || (!entrada.datos && !entrada.error && !entrada.pidiendo)) pedir(clave, false);
    const { hasta } = JSON.parse(clave) as FiltrosPerformance;
    if (hasta < claveDia(new Date())) return;
    const refrescar = () => {
      const e = cache.get(clave);
      if (document.visibilityState === "visible" && (!e?.recibida || Date.now() - e.recibida >= EN_VIVO_CADA_MS - 1000)) pedir(clave, true);
    };
    const timer = setInterval(refrescar, EN_VIVO_CADA_MS);
    document.addEventListener("visibilitychange", refrescar);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refrescar);
    };
  }, [clave]);

  return estado;
}
