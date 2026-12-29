import { useEffect, useRef } from "react";

/** Lleva el cursor a un campo que aparece porque el dueño lo pidió (agregar una opción, crear una etiqueta). */
export function useFocoAlAbrir(activo: boolean) {
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (activo) campo.current?.focus();
  }, [activo]);
  return campo;
}
