import { partesDe } from "@/lib/plantillas";

/** Cómo le llega la plantilla al cliente, con los datos completados resaltados. */
export function VistaPreviaPlantilla({
  titulo,
  negocio,
  texto,
  valores,
  nota,
}: Readonly<{
  titulo: string;
  negocio: string;
  texto: string;
  valores: ReadonlyMap<string, string>;
  nota?: string;
}>) {
  return (
    <section aria-label={titulo} className="flex min-w-0 flex-col gap-2.5">
      <h3 className="font-display text-[15px] font-bold text-ink">{titulo}</h3>
      <div className="overflow-hidden rounded-[20px] border border-line bg-card shadow-md">
        <div className="flex items-center gap-2.5 bg-success-text px-4 py-3 text-white">
          <span
            aria-hidden
            className="grid size-[34px] flex-none place-items-center rounded-full bg-success-subtle text-sm font-extrabold text-success-text"
          >
            {(negocio.trim()[0] ?? "T").toUpperCase()}
          </span>
          <span className="truncate text-[15px] font-bold">{negocio}</span>
        </div>
        <div className="flex min-h-[220px] flex-col gap-2.5 bg-[#efe7dc] px-3 pt-4 pb-5">
          <span className="self-center rounded-sm bg-page px-2.5 py-0.5 text-xs font-semibold text-ink-secondary">Hoy</span>
          <p className="max-w-[90%] self-end rounded-[12px_4px_12px_12px] bg-[#d9f3e2] px-3 py-2 text-sm whitespace-pre-line text-ink shadow-sm [overflow-wrap:anywhere]">
            {texto.trim()
              ? partesDe(texto.trim(), valores).map((parte) =>
                  parte.dato ? (
                    <mark key={parte.posicion} className="rounded-[4px] bg-[var(--color-primitive-coral-100)] font-bold text-ink">
                      {parte.texto}
                    </mark>
                  ) : (
                    <span key={parte.posicion}>{parte.texto}</span>
                  ),
                )
              : "Acá vas a ver tu mensaje."}
          </p>
        </div>
      </div>
      {nota && <p className="text-[13px] leading-[1.5] text-ink-secondary">{nota}</p>}
    </section>
  );
}
