/**
 * Un producto que se cobra por suscripción. Espejo de
 * `api/src/comercio/suscripcion-producto.rules.ts`: si cambian las
 * frecuencias o los topes, cambiar los dos.
 */
export type FrecuenciaSuscripcion = "semanal" | "quincenal" | "mensual" | "trimestral" | "semestral" | "anual";

export type SuscripcionProducto = {
  frecuencia: FrecuenciaSuscripcion;
  /** Cuántos cobros se hacen; null = hasta que el cliente cancele. */
  cobros: number | null;
  /** Días gratis antes del primer cobro; null = se cobra al suscribirse. */
  diasPrueba: number | null;
};

export const FRECUENCIAS: Array<{ valor: FrecuenciaSuscripcion; texto: string; periodo: string }> = [
  { valor: "semanal", texto: "Semanal", periodo: "por semana" },
  { valor: "quincenal", texto: "Quincenal", periodo: "por quincena" },
  { valor: "mensual", texto: "Mensual", periodo: "por mes" },
  { valor: "trimestral", texto: "Trimestral", periodo: "cada 3 meses" },
  { valor: "semestral", texto: "Semestral", periodo: "cada 6 meses" },
  { valor: "anual", texto: "Anual", periodo: "por año" },
];

export const COBROS_MAX = 99;
export const DIAS_PRUEBA_MAX = 999;

/** "por mes", "cada 3 meses": lo que acompaña al precio de cada cobro. */
export function periodoDe(frecuencia: FrecuenciaSuscripcion): string {
  return FRECUENCIAS.find((f) => f.valor === frecuencia)?.periodo ?? "";
}

/** "7 días gratis · hasta que cancele", "Sin prueba gratis · 6 cobros". */
export function condicionesDe({ cobros, diasPrueba }: SuscripcionProducto): string {
  const dias = diasPrueba === 1 ? "1 día gratis" : `${diasPrueba} días gratis`;
  const duracion = cobros === 1 ? "1 cobro" : `${cobros} cobros`;
  return `${diasPrueba === null ? "Sin prueba gratis" : dias} · ${cobros === null ? "hasta que cancele" : duracion}`;
}
