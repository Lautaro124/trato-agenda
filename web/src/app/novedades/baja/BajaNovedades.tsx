"use client";

import Link from "next/link";
import { useState } from "react";
import { Wordmark } from "@/components/Wordmark";
import { Button } from "@/components/ui/Button";
import { apiFetch } from "@/lib/api";
import { EMAIL_SOPORTE } from "@/lib/contacto";

type Estado = "pregunta" | "enviando" | "baja" | "alta" | "error" | "invalido";

async function cambiar(ruta: "/novedades/baja" | "/novedades/alta", token: string): Promise<Estado | null> {
  try {
    const res = await apiFetch(ruta, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ t: token }),
    });
    if (res.status === 400) return "invalido";
    return res.ok ? null : "error";
  } catch {
    return "error";
  }
}

export function BajaNovedades({ token }: Readonly<{ token: string | null }>) {
  const [estado, setEstado] = useState<Estado>(token ? "pregunta" : "invalido");

  async function ejecutar(ruta: "/novedades/baja" | "/novedades/alta", siSale: Estado) {
    if (!token) return;
    setEstado("enviando");
    setEstado((await cambiar(ruta, token)) ?? siSale);
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-page p-5">
      <section
        aria-labelledby="titulo-baja"
        className="flex w-full max-w-[420px] flex-col gap-3 rounded-lg border border-line bg-card p-6 shadow-md"
      >
        <div className="mb-3">
          <Wordmark size={24} />
        </div>

        {estado === "pregunta" || estado === "enviando" ? (
          <>
            <h1 id="titulo-baja" className="font-display text-2xl font-bold tracking-[-0.02em] text-ink">
              ¿Dejar de recibir las novedades?
            </h1>
            <p className="text-sm leading-[1.6] text-ink-secondary">
              No te vamos a mandar más los emails con lo nuevo de Trato. Los de tu cuenta, como los
              códigos de acceso o los avisos de seguridad, te siguen llegando.
            </p>
            <Button
              onClick={() => void ejecutar("/novedades/baja", "baja")}
              disabled={estado === "enviando"}
              fullWidth
            >
              {estado === "enviando" ? "Dándote de baja…" : "Darme de baja"}
            </Button>
          </>
        ) : null}

        {estado === "baja" ? (
          <>
            <h1 id="titulo-baja" className="font-display text-2xl font-bold tracking-[-0.02em] text-ink">
              Listo, te diste de baja
            </h1>
            <p role="status" className="text-sm leading-[1.6] text-ink-secondary">
              No vas a recibir más los emails de novedades. Si fue sin querer, podés volver a
              suscribirte.
            </p>
            <Button variant="secondary" onClick={() => void ejecutar("/novedades/alta", "alta")} fullWidth>
              Volver a suscribirme
            </Button>
          </>
        ) : null}

        {estado === "alta" ? (
          <>
            <h1 id="titulo-baja" className="font-display text-2xl font-bold tracking-[-0.02em] text-ink">
              Te volviste a suscribir
            </h1>
            <p role="status" className="text-sm leading-[1.6] text-ink-secondary">
              Vas a seguir recibiendo las novedades de Trato por email.
            </p>
          </>
        ) : null}

        {estado === "invalido" || estado === "error" ? (
          <>
            <h1 id="titulo-baja" className="font-display text-2xl font-bold tracking-[-0.02em] text-ink">
              {estado === "invalido" ? "El link no es válido" : "No pudimos guardar el cambio"}
            </h1>
            <p role="alert" className="text-sm leading-[1.6] text-ink-secondary">
              {estado === "invalido"
                ? "Abrí el link tal como llegó en el email. Si sigue sin andar, escribinos y te damos de baja nosotros: "
                : "Probá de nuevo en unos minutos. Si sigue sin andar, escribinos: "}
              <a href={`mailto:${EMAIL_SOPORTE}`} className="text-link">
                {EMAIL_SOPORTE}
              </a>
              .
            </p>
            {estado === "error" ? (
              <Button variant="secondary" onClick={() => setEstado("pregunta")} fullWidth>
                Volver a intentar
              </Button>
            ) : null}
          </>
        ) : null}

        <Link href="/" className="mt-2 text-[13px] text-link">
          Ir a Trato
        </Link>
      </section>
    </main>
  );
}
