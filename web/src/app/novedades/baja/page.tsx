import type { Metadata } from "next";
import { BajaNovedades } from "./BajaNovedades";

export const metadata: Metadata = {
  title: "Novedades por email — Trato",
  // El link lleva el token de la cuenta: que no quede indexado ni se filtre como referrer.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * Destino del link "Darme de baja de las novedades" del pie de esos emails.
 * Sin sesión: la autoriza el token firmado `t`. La baja es un botón y no se
 * hace al cargar, para que el prefetch de los clientes de correo no la dispare.
 */
export default async function BajaNovedadesPage({
  searchParams,
}: {
  searchParams: Promise<{ [clave: string]: string | string[] | undefined }>;
}) {
  const { t } = await searchParams;
  return <BajaNovedades token={typeof t === "string" ? t : null} />;
}
