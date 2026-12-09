"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { MarcoAcceso } from "@/components/MarcoAcceso";
import { Button } from "@/components/ui/Button";
import { apiFetch } from "@/lib/api";
import { INPUT_FORM, PASSWORD_MIN, problemaDePassword } from "@/lib/password";

type Invitacion = { nombre: string; email: string; cuenta: string | null };
type Estado = { tipo: "cargando" } | { tipo: "invalida"; texto: string } | { tipo: "lista"; token: string; invitacion: Invitacion };

const INVALIDA = "El link no es válido o ya venció. Pedile uno nuevo a quien te invitó.";

/**
 * El link de acceso del equipo: el token viaja en el fragmento (#), que no
 * llega a ningún servidor ni queda en el Referer, y se borra de la barra en
 * cuanto se lee. Sirve para entrar la primera vez y para restablecer el acceso.
 */
export default function InvitacionPage() {
  const tokenLeido = useRef<string | null>(null);
  const [estado, setEstado] = useState<Estado>({ tipo: "cargando" });
  const [password, setPassword] = useState("");
  const [confirmacion, setConfirmacion] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // En un ref: StrictMode corre el efecto dos veces y la segunda ya no tiene el fragmento.
    tokenLeido.current ??= window.location.hash.slice(1);
    const token = tokenLeido.current;
    window.history.replaceState(null, "", window.location.pathname);
    // Todo en la promesa: el estado se actualiza cuando contesta la API, no en el cuerpo del efecto.
    Promise.resolve()
      .then(() =>
        token
          ? apiFetch("/equipo/acceso/invitacion", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ token }),
            })
          : null,
      )
      .then(async (res) => {
        if (!res) return setEstado({ tipo: "invalida", texto: INVALIDA });
        if (res.status === 429) return setEstado({ tipo: "invalida", texto: "Demasiados intentos. Probá en unos minutos." });
        if (!res.ok) return setEstado({ tipo: "invalida", texto: INVALIDA });
        setEstado({ tipo: "lista", token, invitacion: (await res.json()) as Invitacion });
      })
      .catch(() => setEstado({ tipo: "invalida", texto: "No se pudo conectar con Trato." }));
  }, []);

  async function aceptar(e: FormEvent<HTMLFormElement>, token: string) {
    e.preventDefault();
    const problema = problemaDePassword(password, confirmacion);
    if (problema) {
      setError(problema);
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      const res = await apiFetch("/equipo/acceso/invitacion/aceptar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      if (!res.ok) {
        setError(res.status === 429 ? "Demasiados intentos. Probá en unos minutos." : INVALIDA);
        setEnviando(false);
        return;
      }
      const { destino } = (await res.json()) as { destino: string };
      // Navegación completa: SessionProvider sólo pregunta /auth/me al montar.
      window.location.href = destino;
    } catch {
      setError("No se pudo conectar con Trato.");
      setEnviando(false);
    }
  }

  if (estado.tipo === "cargando") {
    return (
      <MarcoAcceso titulo="Un momento…">
        <p className="text-sm text-muted">Revisando el link.</p>
      </MarcoAcceso>
    );
  }
  if (estado.tipo === "invalida") {
    return (
      <MarcoAcceso titulo="No pudimos abrir el link">
        <p role="alert" className="mb-4 text-sm leading-[1.6] text-ink-secondary">
          {estado.texto}
        </p>
        <Link href="/entrar/equipo" className="text-[14px] text-link">
          Ya tengo contraseña: entrar
        </Link>
      </MarcoAcceso>
    );
  }

  const { invitacion, token } = estado;
  return (
    <MarcoAcceso titulo={`Hola, ${invitacion.nombre}`}>
      <p className="mb-5 text-sm leading-[1.6] text-ink-secondary">
        {invitacion.cuenta ? `${invitacion.cuenta} te sumó a su equipo en Trato.` : "Te sumaron a un equipo en Trato."}{" "}
        Elegí una contraseña para entrar con <strong className="text-ink">{invitacion.email}</strong>.
      </p>
      <form onSubmit={(e) => void aceptar(e, token)} className="flex flex-col gap-2.5">
        {/* Para que el gestor de contraseñas la guarde con el email correcto. */}
        <input type="email" autoComplete="username" value={invitacion.email} readOnly hidden />
        <input
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={`Contraseña (mínimo ${PASSWORD_MIN} caracteres)`}
          aria-label="Contraseña"
          required
          className={INPUT_FORM}
        />
        <input
          type="password"
          autoComplete="new-password"
          value={confirmacion}
          onChange={(e) => setConfirmacion(e.target.value)}
          placeholder="Repetila"
          aria-label="Repetí la contraseña"
          required
          className={INPUT_FORM}
        />
        {error && (
          <p role="alert" className="text-[13px] text-danger-text">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" fullWidth disabled={enviando || !password || !confirmacion}>
          {enviando ? "Entrando…" : "Guardar y entrar"}
        </Button>
      </form>
    </MarcoAcceso>
  );
}
