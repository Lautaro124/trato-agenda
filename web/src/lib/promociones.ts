import { apiFetch } from "./api";
import {
  MAX_CUOTAS,
  MIN_CUOTAS,
  RECARGO_MAX_PORCENTAJE,
  type CuotasProducto,
} from "./condiciones-pago";
import type { Descuento, DescuentoAGuardar } from "./descuentos";
import { ErrorDeApi } from "./productos";

/**
 * Promociones y cuotas: lo que la pantalla /promociones junta en un solo
 * lugar. Las promos usan /descuentos (lib/descuentos.ts), el efectivo
 * /condiciones-pago y el envío gratis es de cada zona (/envios); acá van las
 * cuotas de catálogo o categoría y el resumen. Espejo de
 * api/src/comercio/promociones.service.ts y cuotas-promociones.types.ts.
 */

/** Promociones de cuotas por cuenta, el mismo tope que la API. */
export const MAX_CUOTAS_PROMOCIONES = 10;

/** Las cantidades que se ofrecen para elegir en el formulario. */
export const CANTIDADES_CUOTAS = [2, 3, 6, 9, 12, 18, 24] as const;

export type CuotasPromocion = {
  id: string;
  /** null = todo el catálogo. */
  categoria: string | null;
  recargoPorcentaje: number;
  planes: number[];
  activo: boolean;
};

export type CuotasPromocionAGuardar = Omit<CuotasPromocion, "id">;

export type ProductoConCondiciones = {
  id: string;
  nombre: string;
  precioCentavos: number;
  moneda: string;
  descuento: { etiqueta: string; activo: boolean; hasta: string | null } | null;
  cuotas: string | null;
};

export type EnvioGratis = {
  zonaId: string;
  nombre: string;
  gratisDesdeCentavos: number;
  moneda: string;
  activa: boolean;
};

export type ResumenPromociones = {
  promociones: Descuento[];
  cuotas: CuotasPromocion[];
  efectivoPorcentaje: number | null;
  productos: ProductoConCondiciones[];
  productosRestantes: number;
  enviosGratis: EnvioGratis[];
};

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const cuerpo = (await res.json().catch(() => null)) as {
      message?: string | string[];
    } | null;
    const mensaje = Array.isArray(cuerpo?.message)
      ? cuerpo.message[0]
      : cuerpo?.message;
    throw new ErrorDeApi(
      res.status < 500 && mensaje
        ? mensaje
        : "No pudimos completar la operación.",
    );
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

const JSON_HEADERS = { "Content-Type": "application/json" };

export function obtenerResumenPromociones() {
  return apiFetch("/promociones").then((res) => json<ResumenPromociones>(res));
}

export function guardarCuotasPromocion(
  cuotas: CuotasPromocionAGuardar,
  id?: string,
) {
  return apiFetch(id ? `/cuotas-promociones/${id}` : "/cuotas-promociones", {
    method: id ? "PUT" : "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify(cuotas),
  }).then((res) => json<CuotasPromocion>(res));
}

export function activarCuotasPromocion(id: string, activo: boolean) {
  return apiFetch(`/cuotas-promociones/${id}`, {
    method: "PATCH",
    headers: JSON_HEADERS,
    body: JSON.stringify({ activo }),
  }).then((res) => json<CuotasPromocion>(res));
}

export function eliminarCuotasPromocion(id: string) {
  return apiFetch(`/cuotas-promociones/${id}`, { method: "DELETE" }).then(
    (res) => json<void>(res),
  );
}

/** "3 y 6 cuotas sin interés", "12 cuotas con 20% de recargo". */
export function tituloCuotas(
  cuotas: Pick<CuotasPromocion, "planes" | "recargoPorcentaje">,
): string {
  const lista =
    cuotas.planes.length === 1
      ? String(cuotas.planes[0])
      : `${cuotas.planes.slice(0, -1).join(", ")} y ${cuotas.planes.at(-1)}`;
  const recargo =
    cuotas.recargoPorcentaje === 0
      ? "sin interés"
      : `con ${cuotas.recargoPorcentaje}% de recargo`;
  return `${lista} cuotas ${recargo}`;
}

/** Las mismas reglas que normalizarCuotasPromocion en la API, o null si se puede guardar. */
export function problemaDeCuotasPromocion(datos: {
  recargoPorcentaje: number | null;
  planes: number[];
}): string | null {
  const recargo = datos.recargoPorcentaje;
  if (
    recargo === null ||
    !Number.isInteger(recargo) ||
    recargo < 0 ||
    recargo > RECARGO_MAX_PORCENTAJE
  ) {
    return `El recargo tiene que ser de 0% a ${RECARGO_MAX_PORCENTAJE}%.`;
  }
  if (datos.planes.length === 0)
    return "Elegí al menos una cantidad de cuotas.";
  if (
    datos.planes.some(
      (plan) =>
        !Number.isInteger(plan) || plan < MIN_CUOTAS || plan > MAX_CUOTAS,
    )
  ) {
    return `Las cuotas tienen que ser de ${MIN_CUOTAS} a ${MAX_CUOTAS}.`;
  }
  return null;
}

/** Productos que se pueden cambiar de una vez (como MAX_PRODUCTOS_A_LA_VEZ de la API). */
export const MAX_PRODUCTOS_A_LA_VEZ = 100;

/**
 * Las mismas cuotas o el mismo descuento como propios de varios productos.
 * Se guardan igual que desde el editor de cada producto.
 */
export function aplicarAProductos(datos: {
  productoIds: string[];
  cuotas?: CuotasProducto | null;
  descuento?: DescuentoAGuardar | null;
}) {
  return apiFetch("/promociones/productos", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  }).then((res) => json<{ actualizados: number }>(res));
}
