import { apiFetch } from "@/lib/api";
import { ErrorDeApi } from "@/lib/productos";

/** Espejo de `ESTADOS_SUSCRIPCION_CLIENTE` en la API. */
export type EstadoSuscriptor = "pendiente" | "activa" | "pausada" | "cancelada" | "terminada";

/** Espejo de `SuscriptorPublico` en la API. */
export type Suscriptor = {
  id: string;
  estado: EstadoSuscriptor;
  nombreProducto: string;
  /** Ya escrito por la API: "$ 45.000 por mes". */
  precio: string;
  nombreCliente: string | null;
  telefonoCliente: string | null;
  cobros: number | null;
  cobrosHechos: number;
  proximoCobroAt: string | null;
  finalizadaAt: string | null;
  createdAt: string;
  /** Contratada desde la prueba del Home: Mercado Pago la cobra igual. */
  dePrueba: boolean;
  /** false si la cobra una cuenta de Mercado Pago que ya no está conectada. */
  conectada: boolean;
};

export type ListadoSuscriptores = {
  suscripciones: Suscriptor[];
  total: number;
  activas: number;
  pagina: number;
  porPagina: number;
};

export const ETIQUETA_SUSCRIPTOR: Record<EstadoSuscriptor, string> = {
  pendiente: "Falta que la autorice",
  activa: "Activa",
  pausada: "En pausa",
  cancelada: "Cancelada",
  terminada: "Terminada",
};

/** Las que todavía pueden cobrar: son las que se pueden cancelar. */
export function sigueViva(estado: EstadoSuscriptor): boolean {
  return estado === "pendiente" || estado === "activa" || estado === "pausada";
}

export async function listarSuscriptores(pagina: number): Promise<ListadoSuscriptores> {
  const res = await apiFetch(`/suscripciones-clientes?pagina=${pagina}`);
  if (!res.ok) throw new ErrorDeApi("No pudimos cargar las suscripciones.");
  return (await res.json()) as ListadoSuscriptores;
}

export async function cancelarSuscriptor(id: string): Promise<void> {
  const res = await apiFetch(`/suscripciones-clientes/${encodeURIComponent(id)}/cancelar`, { method: "POST" });
  if (res.ok) return;
  const cuerpo = (await res.json().catch(() => null)) as { message?: string } | null;
  throw new ErrorDeApi(res.status < 500 && cuerpo?.message ? cuerpo.message : "No pudimos cancelar la suscripción.");
}
