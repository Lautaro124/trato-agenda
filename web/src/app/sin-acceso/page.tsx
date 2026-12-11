"use client";

import { MarcoAcceso } from "@/components/MarcoAcceso";
import { Button } from "@/components/ui/Button";
import { useSession } from "@/lib/session";

/** A donde va un miembro del equipo cuyo rol no tiene ninguna sección abierta. */
export default function SinAccesoPage() {
  const { signOut } = useSession();
  return (
    <MarcoAcceso titulo="Todavía no tenés acceso">
      <p className="mb-5 text-sm leading-[1.6] text-ink-secondary">
        Tu rol no tiene ninguna sección abierta. Pedile al dueño de la cuenta que te dé acceso desde Equipo.
      </p>
      <Button variant="secondary" fullWidth onClick={() => void signOut()}>
        Cerrar sesión
      </Button>
    </MarcoAcceso>
  );
}
