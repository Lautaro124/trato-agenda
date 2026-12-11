"use client";

import { useParams } from "next/navigation";
import { EditorEdicion } from "@/components/admin/EditorEdicion";
import { MarcoAdmin } from "@/components/admin/MarcoAdmin";

/** Editor de una edición del email de novedades, con vista previa en vivo. */
export default function EdicionNovedadesPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <MarcoAdmin titulo="Edición de novedades">
      <EditorEdicion id={id} />
    </MarcoAdmin>
  );
}
