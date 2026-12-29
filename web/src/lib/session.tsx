"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { API_URL, apiFetch } from "./api";
import type { Asistente } from "./asistentes";
import type { Rubro } from "./rubro";
import { primerDestino, puedeVerRuta, type Permisos } from "./equipo";
import type { ClaveTutorial } from "./tutoriales";

/**
 * Espejo de `UsuarioPublico` en la API: nunca incluye el refresh token de Google.
 * Una cuenta creada sólo con WhatsApp no tiene email; una de Google puede no
 * tener teléfono hasta que vincula.
 */
export type Usuario = {
  id: string;
  email: string | null;
  name: string | null;
  avatarUrl: string | null;
  phoneNumber: string | null;
  /** Dónde vive la agenda: Google Calendar o la base de Trato. */
  calendario: "google" | "local";
  /** Si hay contraseña para entrar con el número (nunca el hash). */
  tienePassword: boolean;
  /** Cuenta de WhatsApp que todavía no eligió contraseña. */
  debePonerPassword: boolean;
  /** El asistente principal, con el que se configuró la cuenta. null antes del onboarding. */
  tipoAsistente: "agenda" | "ventas" | null;
  /** Los prendidos en «Tus asistentes»: definen la navegación. Vacío antes del onboarding. */
  asistentes: Asistente[];
  /** Qué vende una cuenta de ventas (lib/rubro.ts). null antes del onboarding. */
  rubro: Rubro | null;
  /** Recorridos guiados que ya vio o salteó: no se vuelven a abrir solos. */
  tutorialesVistos: ClaveTutorial[];
  /** Email verificado para recuperar el acceso sin WhatsApp (LAU-109). Distinto de `email`, que es el de Google. */
  emailRecuperacion: string | null;
  /** Si la API puede mandar emails y la cuenta tiene número: se ofrece sumar el email de recuperación. */
  puedeSumarEmailRecuperacion: boolean;
  /** Cuenta de WhatsApp sin Google ni email de recuperación: se le muestra el aviso para sumarlo. */
  debeSumarEmailRecuperacion: boolean;
  /** Puede entrar al panel de administrador (ADMIN_EMAILS). Sólo muestra el acceso: la API lo vuelve a chequear. */
  esAdmin: boolean;
  /** La sesión es de un empleado del equipo: su rol y qué secciones ve. Null para el dueño. */
  miembro: { nombre: string; email: string; rol: string; permisos: Permisos } | null;
};

/**
 * "loading" es un estado real, no un detalle: sin él los guards mandarían a
 * /entrar en el primer render, antes de que `/auth/me` conteste.
 */
export type SessionStatus = "loading" | "authenticated" | "anonymous";

type SessionValue = {
  user: Usuario | null;
  status: SessionStatus;
  signIn: () => void;
  signOut: () => Promise<void>;
  /** Vuelve a pedir `/auth/me`: después de algo que cambia al usuario sin recargar la página. */
  refrescar: () => Promise<void>;
};

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<Usuario | null>(null);
  const [status, setStatus] = useState<SessionStatus>("loading");

  // La sesión vive en la cookie, no en React: hay que preguntarle a la API
  // en cada carga de página quién está del otro lado.
  useEffect(() => {
    const ctrl = new AbortController();

    apiFetch("/auth/me", { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) {
          // 401 es lo normal cuando no hay cookie: no es un error a reportar.
          setUser(null);
          setStatus("anonymous");
          return;
        }
        setUser((await res.json()) as Usuario);
        setStatus("authenticated");
      })
      .catch(() => {
        if (ctrl.signal.aborted) return;
        // La API caída se trata igual que no tener sesión.
        setUser(null);
        setStatus("anonymous");
      });

    return () => ctrl.abort();
  }, []);

  /** Navegación completa del browser: el consentimiento de Google es cross-origin. */
  const signIn = useCallback(() => {
    // API_URL apunta a otro origen (la API), no a una ruta de Next: router.push
    // no puede salir del origen del front, así que la regla no aplica acá.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = `${API_URL}/auth/google`;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } finally {
      setUser(null);
      setStatus("anonymous");
      router.replace("/entrar");
    }
  }, [router]);

  const refrescar = useCallback(async () => {
    const res = await apiFetch("/auth/me").catch(() => null);
    if (res?.ok) setUser((await res.json()) as Usuario);
  }, []);

  const value = useMemo(
    () => ({ user, status, signIn, signOut, refrescar }),
    [user, status, signIn, signOut, refrescar],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession necesita estar dentro de <SessionProvider>");
  return ctx;
}

/**
 * Igual que useSession, pero patea a /entrar si no hay sesión, y a un miembro
 * del equipo lo saca de las pantallas que su rol no ve. Mientras redirige
 * devuelve "loading": la pantalla no llega a pedir lo que la API le negaría.
 */
export function useRequireSession(): SessionValue {
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const { user, status } = session;
  const fuera = status === "authenticated" && user !== null && !puedeVerRuta(user, pathname);

  useEffect(() => {
    if (status === "anonymous") router.replace("/entrar");
    else if (fuera && user) router.replace(primerDestino(user));
  }, [status, fuera, user, router]);

  return useMemo(() => (fuera ? { ...session, status: "loading" as const } : session), [fuera, session]);
}

/** "+5491122334455" para mostrar; el número se guarda sin "+". */
export function telefonoVisible(telefono: string): string {
  return `+${telefono}`;
}

/**
 * Ya conectó WhatsApp: el número se escribe al conectarlo por la API oficial
 * (o, en las cuentas de antes, al escanear el QR). A esa cuenta no hay que
 * mandarla a /vincular durante el alta; si se desconectó, el panel se lo avisa. El admin tampoco necesita vincular: entra a administrar,
 * no a atender clientes; si quiere, igual puede hacerlo desde Vinculación.
 */
export function yaVinculoWhatsapp(user: Usuario): boolean {
  return user.esAdmin || user.phoneNumber !== null;
}

/** Cómo se identifica la cuenta en la UI: email si hay, si no el número. */
export function identificador(user: Usuario): string {
  if (user.miembro) return user.miembro.nombre;
  if (user.email) return user.email;
  if (user.phoneNumber) return telefonoVisible(user.phoneNumber);
  return user.name ?? "Tu cuenta";
}

/** Iniciales para el avatar cuando Google no manda foto. */
export function iniciales(user: Usuario): string {
  const base = user.name ?? user.email?.split("@")[0] ?? "";
  const partes = base.split(/[\s._-]+/).filter(Boolean);

  const letras = partes.slice(0, 2).map((p) => p[0]);
  return (letras.join("") || identificador(user).replace("+", "")[0] || "T").toUpperCase();
}
