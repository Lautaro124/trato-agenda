"use client";

import { useEffect, useRef, useState } from "react";
import { useAvisos } from "@/components/ui/Avisos";
import { cn } from "@/lib/cn";
import { FORMATOS_FOTO } from "@/lib/imagenes";
import { subirImagenPregunta, urlImagenPregunta } from "@/lib/preguntas";
import { ErrorDeApi } from "@/lib/productos";

const ICONO = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

function IconoCamara() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" {...ICONO}>
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" />
      <circle cx="12" cy="13" r="3" />
    </svg>
  );
}

/**
 * La imagen de una pregunta, de una opción o de una respuesta: se sube apenas
 * se elige (la API la recomprime) y queda guardada con las preguntas.
 */
export function SlotImagen({
  imagenId,
  descripcion,
  onCambio,
}: Readonly<{ imagenId: string | null; descripcion: string; onCambio: (id: string | null) => void }>) {
  const { avisar } = useAvisos();
  const entrada = useRef<HTMLInputElement>(null);
  const [subiendo, setSubiendo] = useState(false);
  // La subida tarda: al terminar se aplica sobre lo que haya escrito mientras
  // tanto, y si el lugar ya no está (se quitó la respuesta), no se aplica.
  const alSubir = useRef<typeof onCambio | null>(null);
  useEffect(() => {
    alSubir.current = onCambio;
    return () => {
      alSubir.current = null;
    };
  });

  const elegir = async (archivo: File | undefined) => {
    if (!archivo) return;
    setSubiendo(true);
    try {
      const nueva = await subirImagenPregunta(archivo);
      alSubir.current?.(nueva);
    } catch (error) {
      avisar(error instanceof ErrorDeApi ? error.message : "No pudimos subir la imagen. Probá de nuevo.", "error");
    } finally {
      setSubiendo(false);
      if (entrada.current) entrada.current.value = "";
    }
  };

  return (
    <div className="relative flex-none">
      <input
        ref={entrada}
        type="file"
        accept={FORMATOS_FOTO}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => void elegir(e.target.files?.[0])}
      />
      <button
        type="button"
        disabled={subiendo}
        onClick={() => entrada.current?.click()}
        aria-label={imagenId ? `Cambiar la imagen de ${descripcion}` : `Agregar imagen a ${descripcion}`}
        className={cn(
          "flex size-14 cursor-pointer flex-col items-center justify-center gap-0.5 overflow-hidden rounded-sm border bg-sunken text-[10.5px] font-semibold text-ink-secondary hover:bg-card disabled:cursor-wait",
          imagenId ? "border-line" : "border-dashed border-line-strong",
        )}
      >
        {imagenId && !subiendo ? (
          // eslint-disable-next-line @next/next/no-img-element -- la sirve la API con la cookie de sesión
          <img src={urlImagenPregunta(imagenId)} alt="" className="size-full object-cover" />
        ) : (
          <>
            <IconoCamara />
            {subiendo ? "Subiendo…" : "Imagen"}
          </>
        )}
      </button>
      {imagenId && !subiendo && (
        <button
          type="button"
          onClick={() => onCambio(null)}
          aria-label={`Quitar la imagen de ${descripcion}`}
          className="absolute -top-2 -right-2 grid size-6 cursor-pointer place-items-center rounded-full border border-line-strong bg-card text-ink shadow-sm hover:bg-sunken"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" {...ICONO} strokeWidth={3}>
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      )}
    </div>
  );
}
