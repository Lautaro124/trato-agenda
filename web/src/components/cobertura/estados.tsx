import type { EstadoCobertura } from "@/lib/cobertura";

export const ESTADOS: ReadonlyArray<{ valor: EstadoCobertura; titulo: string; ayuda: string; corto: string }> = [
  { valor: "atiende", titulo: "Atiendo acá", ayuda: "Prestás el servicio hoy.", corto: "atendés" },
  { valor: "proximamente", titulo: "Próximamente", ayuda: "Pensás llegar más adelante.", corto: "próximamente" },
  { valor: "no_llega", titulo: "No llego", ayuda: "No trabajás en esa zona.", corto: "no llegás" },
];

export const CORTO: Record<EstadoCobertura, string> = { atiende: "atendés", proximamente: "próximamente", no_llega: "no llegás" };

/** Los colores de cada estado: además del color, cada uno lleva su ícono y su texto. */
export const TONO: Record<EstadoCobertura, string> = {
  atiende: "border-[var(--color-primitive-green-700)] bg-[var(--color-primitive-green-600)] text-white",
  proximamente: "border-dashed border-[var(--color-primitive-amber-500)] bg-warning-subtle text-warning-text",
  no_llega: "border-line bg-sunken text-[var(--color-primitive-neutral-700)] line-through",
};

export function IconoEstado({ estado, size = 14 }: Readonly<{ estado: EstadoCobertura; size?: number }>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={estado === "atiende" ? 3 : 2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="flex-none"
    >
      {estado === "atiende" && <path d="M20 6 9 17l-5-5" />}
      {estado === "proximamente" && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </>
      )}
      {estado === "no_llega" && (
        <>
          <path d="M18 6 6 18" />
          <path d="m6 6 12 12" />
        </>
      )}
    </svg>
  );
}
