"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { MarcoAcceso } from "@/components/MarcoAcceso";
import { Button } from "@/components/ui/Button";
import { apiFetch } from "@/lib/api";
import { INPUT_FORM } from "@/lib/password";

function mensajeDeError(status: number): string {
  if (status === 401) return "El email o la contraseña no son correctos.";
  if (status === 429) return "Demasiados intentos. Probá en unos minutos.";
  if (status === 400) return "Revisá el email.";
  return "No se pudo entrar.";
}

/** Entrar como parte del equipo de una cuenta, con el email y la contraseña del link de invitación. */
export default function EntrarEquipoPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function entrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setEnviando(true);
    setError(null);
    try {
      const res = await apiFetch("/equipo/acceso/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        setError(mensajeDeError(res.status));
        setEnviando(false);
        return;
      }
      const { destino } = (await res.json()) as { destino: string };
      window.location.href = destino;
    } catch {
      setError("No se pudo conectar con Trato.");
      setEnviando(false);
    }
  }

  return (
    <MarcoAcceso titulo="Entrá a tu equipo">
      <p className="mb-5 text-sm leading-[1.6] text-ink-secondary">
        Con el email y la contraseña que elegiste desde el link que te mandaron.
      </p>
      <form onSubmit={(e) => void entrar(e)} aria-label="Entrar al equipo" className="flex flex-col gap-2.5">
        <input
          type="email"
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email"
          aria-label="Email"
          required
          className={INPUT_FORM}
        />
        <input
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Contraseña"
          aria-label="Contraseña"
          required
          className={INPUT_FORM}
        />
        {error && (
          <p role="alert" className="text-[13px] text-danger-text">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" fullWidth disabled={enviando || !email || !password}>
          {enviando ? "Entrando…" : "Entrar"}
        </Button>
      </form>
      <p className="mt-4 text-[13px] leading-[1.55] text-ink-secondary">
        ¿Te olvidaste la contraseña? Pedile un link nuevo a quien te sumó al equipo.
      </p>
      <Link href="/entrar" className="mt-3 inline-block text-[13px] text-link">
        Soy el dueño de la cuenta
      </Link>
    </MarcoAcceso>
  );
}
