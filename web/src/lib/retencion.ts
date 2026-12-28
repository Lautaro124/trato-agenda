import { apiFetch } from "@/lib/api";
import { ErrorDeApi } from "@/lib/productos";

/*
 * Retención de suscripciones: las rebajas que ofrece el asistente cuando un
 * cliente pide la baja. El catálogo de motivos y los topes vienen de la API
 * (api/src/comercio/retencion.rules.ts), que además valida todo al guardar.
 */

export type Escalon = { porcentaje: number; cobros: number };
export type MotivoConfigurado = { activo: boolean; escalones: Escalon[] };

export type ConfigRetencion = {
  activa: boolean;
  topePorcentaje: number;
  topeCobros: number;
  mesesEntreRetenciones: number;
  cobrosMinimos: number;
  motivos: Record<string, MotivoConfigurado>;
};

export type MotivoDelCatalogo = { clave: string; nombre: string; preguntas: string[]; regla: string | null };

export type Retencion = {
  config: ConfigRetencion;
  motivos: MotivoDelCatalogo[];
  limites: { maxPorcentaje: number; maxCobros: number; maxEscalones: number };
};

export type ResumenRetencion = {
  pedidos: number;
  retenidos: number;
  conRebaja: number;
  sinRebaja: number;
  bajas: number;
  descuentoPromedio: number | null;
  ingresoRetenidoCentavos: number;
  porMotivo: Array<{ motivo: string; nombre: string; pedidos: number; retenidos: number; descuentoPromedio: number | null }>;
  porEscalon: { escalon1: number; escalon2: number; escalon3: number; sinRebaja: number; baja: number };
  despues: { terminadas: number; siguen: number; volvieronABaja: number };
};

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const cuerpo = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
    const mensaje = Array.isArray(cuerpo?.message) ? cuerpo.message[0] : cuerpo?.message;
    throw new ErrorDeApi(res.status < 500 && mensaje ? mensaje : "No pudimos completar la operación.");
  }
  return (await res.json()) as T;
}

export async function obtenerRetencion(): Promise<Retencion> {
  return json(await apiFetch("/retencion"));
}

export async function guardarRetencion(config: ConfigRetencion): Promise<Retencion> {
  return json(
    await apiFetch("/retencion", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(config) }),
  );
}

export async function obtenerResumenRetencion(dias: 30 | 90): Promise<ResumenRetencion> {
  return json(await apiFetch(`/retencion/resumen?dias=${dias}`));
}

/** Lo que paga el cliente con la rebaja: mismo redondeo que la API (pesos enteros, nunca menos de $1). */
export function precioConRebaja(precioCentavos: number, porcentaje: number): number {
  const rebajado = Math.round((precioCentavos * (100 - porcentaje)) / 100 / 100) * 100;
  return Math.max(100, Math.min(rebajado, precioCentavos));
}
