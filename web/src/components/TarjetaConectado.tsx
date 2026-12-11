"use client";

import { Button } from "@/components/ui/Button";

function StateCard({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="flex h-[400px] w-full max-w-[300px] flex-col items-center justify-center gap-4 rounded-lg border border-line bg-card p-6 text-center shadow-md">
      {children}
    </div>
  );
}

/** Qué puede probar el dueño apenas conecta, según el tipo de asistente. */
const PRUEBA: Record<"agenda" | "ventas" | "ninguno", string> = {
  agenda: "Ya podés escribirle al asistente y pedirle un turno.",
  ventas: "Ya podés escribirle al asistente y consultarle por un producto.",
  ninguno: "Ya podés escribirle al asistente para probarlo.",
};

export function ConnectedCard({
  phone,
  tipoAsistente,
  onContinue,
}: Readonly<{
  phone: string;
  tipoAsistente: "agenda" | "ventas" | null;
  onContinue: () => void;
}>) {
  return (
    <StateCard>
      <span className="grid size-16 place-items-center rounded-full bg-success-subtle">
        <span className="h-3.5 w-[26px] -translate-y-[3px] rotate-[-45deg] rounded-[2px] border-b-[3px] border-l-[3px] border-success" />
      </span>
      <div>
        <h3 className="mb-1.5 font-display text-[19px] font-bold text-ink">
          WhatsApp conectado
        </h3>
        <p className="text-[13px] leading-[1.55] text-ink-secondary">
          {PRUEBA[tipoAsistente ?? "ninguno"]}
        </p>
      </div>
      <div className="flex items-center gap-2 rounded-full bg-sunken px-3 py-[7px] text-[12.5px] text-ink">
        <span className="size-[7px] rounded-full bg-success" />
        {phone}
      </div>
      <Button variant="primary" size="md" fullWidth onClick={onContinue}>
        Ir al inicio
      </Button>
    </StateCard>
  );
}
