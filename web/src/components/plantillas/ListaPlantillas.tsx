import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/cn";
import { etiquetaDeEstado, type Envio, type Plantilla } from "@/lib/plantillas";

const CUANDO: Record<Envio, string> = {
  manual: "La mandás vos desde un chat",
  pago: "Cuando se aprueba un pago",
  seguimiento: "Cuando un cliente posterga la compra",
};

/** Las plantillas de la cuenta y las de Trato, con su estado en Meta. */
export function ListaPlantillas({
  plantillas,
  elegida,
  onElegir,
  className,
}: Readonly<{
  plantillas: Plantilla[];
  elegida: string | null;
  onElegir: (id: string) => void;
  className?: string;
}>) {
  const grupos = [
    { titulo: "Tuyas", filas: plantillas.filter((plantilla) => !plantilla.deTrato) },
    { titulo: "De Trato", filas: plantillas.filter((plantilla) => plantilla.deTrato) },
  ];
  return (
    <nav aria-label="Lista de plantillas" className={cn("flex min-w-0 flex-col gap-5", className)}>
      {grupos.map(({ titulo, filas }) => (
        <div key={titulo} className="flex flex-col gap-2">
          <h2 className="font-display text-[15px] font-bold text-ink">{titulo}</h2>
          {filas.length === 0 && (
            <p className="rounded-md border border-dashed border-line-strong bg-card px-4 py-3.5 text-[13px] text-ink-secondary">
              Todavía no creaste ninguna. Podés empezar de cero o copiar una de Trato.
            </p>
          )}
          {filas.map((plantilla) => {
            const activa = plantilla.id === elegida;
            const { texto, tono } = etiquetaDeEstado(plantilla);
            return (
              <button
                key={plantilla.id}
                type="button"
                aria-current={activa ? "true" : undefined}
                onClick={() => onElegir(plantilla.id)}
                className={cn(
                  "flex flex-col items-start gap-1.5 rounded-md border-[1.5px] px-4 py-3.5 text-left transition-colors",
                  activa ? "border-primary bg-primary-subtle" : "border-line bg-card hover:bg-sunken",
                )}
              >
                <span className="max-w-full text-[15px] leading-[1.35] font-bold break-words text-ink">
                  {plantilla.nombre.trim() || "Plantilla sin nombre"}
                </span>
                <span className="text-[13px] text-ink-secondary">{CUANDO[plantilla.envio]}</span>
                <Badge tone={tono}>{texto}</Badge>
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
