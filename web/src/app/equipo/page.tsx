"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AppHeader } from "@/components/AppHeader";
import { useAvisos } from "@/components/ui/Avisos";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { apiFetch } from "@/lib/api";
import {
  CLAVES_ROL,
  nombreDeRol,
  seccionesVisibles,
  type NivelAcceso,
  type Permisos,
  type RolEquipo,
} from "@/lib/equipo";
import { INPUT_FORM } from "@/lib/password";
import { useRequireSession, type Usuario } from "@/lib/session";

type Miembro = {
  id: string;
  nombre: string;
  email: string;
  rol: string;
  estado: "pendiente" | "activo";
  ultimoAccesoAt: string | null;
};
type Rol = { clave: RolEquipo; nombre: string; permisos: Permisos; personalizado: boolean };
type Equipo = { miembros: Miembro[]; roles: Rol[]; emailDisponible: boolean };
type LinkDeAcceso = { link: string; venceAt: string; emailEnviado: boolean };

async function mensajeDe(res: Response, porDefecto: string): Promise<string> {
  const cuerpo = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
  const mensaje = Array.isArray(cuerpo?.message) ? cuerpo.message[0] : cuerpo?.message;
  return res.status < 500 && mensaje ? mensaje : porDefecto;
}

function Cargando() {
  return (
    <main className="grid min-h-dvh place-items-center bg-page">
      <p className="text-sm text-muted">Cargando tu equipo…</p>
    </main>
  );
}

export default function EquipoPage() {
  const { user, status } = useRequireSession();
  if (status !== "authenticated" || !user) return <Cargando />;
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader active="equipo" user={user} />
      <PanelEquipo user={user} />
    </div>
  );
}

function PanelEquipo({ user }: Readonly<{ user: Usuario }>) {
  const [equipo, setEquipo] = useState<Equipo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<(LinkDeAcceso & { nombre: string }) | null>(null);

  const cargar = () =>
    apiFetch("/equipo")
      .then(async (res) => {
        if (!res.ok) throw new Error();
        setEquipo((await res.json()) as Equipo);
      })
      .catch(() => setError("No pudimos cargar tu equipo. Probá de nuevo en un rato."));

  useEffect(() => {
    void cargar();
  }, []);

  return (
    <main className="flex-1 bg-page p-5 md:pb-8">
      <div className="mx-auto flex max-w-[960px] flex-col gap-5">
        <header>
          <h1 className="mb-1 font-display text-[27px] leading-[1.15] font-bold tracking-[-0.025em] text-ink">Equipo</h1>
          <p className="text-sm leading-[1.6] text-ink-secondary">
            Sumá a las personas que trabajan con vos. Cada una entra con su email y su contraseña, y ve sólo las
            secciones de su rol. El plan, los pagos, WhatsApp y tu cuenta quedan sólo para vos.
          </p>
        </header>

        {error && (
          <p role="alert" className="rounded-md border border-line bg-sunken px-3 py-2 text-[13.5px] text-danger-text">
            {error}
          </p>
        )}

        {equipo && (
          <>
            <Invitar
              emailDisponible={equipo.emailDisponible}
              alInvitar={(r) => {
                setLink(r);
                void cargar();
              }}
            />
            {link && <LinkGenerado link={link} alCerrar={() => setLink(null)} />}
            <Miembros
              miembros={equipo.miembros}
              emailDisponible={equipo.emailDisponible}
              alCambiar={() => void cargar()}
              alGenerarLink={setLink}
            />
            <Roles roles={equipo.roles} asistentes={user.asistentes} alCambiar={() => void cargar()} />
          </>
        )}
        {!equipo && !error && <p className="text-sm text-muted">Cargando…</p>}
      </div>
    </main>
  );
}

function SelectorRol({ valor, onCambio, id }: Readonly<{ valor: string; onCambio: (rol: RolEquipo) => void; id?: string }>) {
  return (
    <select id={id} value={valor} onChange={(e) => onCambio(e.target.value as RolEquipo)} className={INPUT_FORM}>
      {CLAVES_ROL.map((clave) => (
        <option key={clave} value={clave}>
          {nombreDeRol(clave)}
        </option>
      ))}
    </select>
  );
}

function Invitar({
  emailDisponible,
  alInvitar,
}: Readonly<{ emailDisponible: boolean; alInvitar: (r: LinkDeAcceso & { nombre: string }) => void }>) {
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [rol, setRol] = useState<RolEquipo>("atencion");
  const [enviarEmail, setEnviarEmail] = useState(emailDisponible);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function invitar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setEnviando(true);
    setError(null);
    try {
      const res = await apiFetch("/equipo/miembros", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre, email, rol, enviarEmail }),
      });
      if (!res.ok) {
        setError(await mensajeDe(res, "No pudimos sumar a esa persona."));
        return;
      }
      const r = (await res.json()) as LinkDeAcceso;
      alInvitar({ ...r, nombre });
      setNombre("");
      setEmail("");
    } catch {
      setError("No se pudo conectar con Trato.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section className="rounded-lg border border-line bg-card p-4" aria-labelledby="titulo-invitar">
      <h2 id="titulo-invitar" className="mb-3 font-display text-lg font-bold text-ink">
        Sumar a alguien
      </h2>
      <form onSubmit={(e) => void invitar(e)} className="grid gap-3 md:grid-cols-[1fr_1fr_180px_auto] md:items-end">
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink-secondary">
          Nombre
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} required maxLength={80} className={INPUT_FORM} />
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink-secondary">
          Email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            maxLength={254}
            className={INPUT_FORM}
          />
        </label>
        <div className="flex flex-col gap-1">
          <label htmlFor="rol-nuevo" className="text-[13px] font-semibold text-ink-secondary">
            Rol
          </label>
          <SelectorRol id="rol-nuevo" valor={rol} onCambio={setRol} />
        </div>
        <Button type="submit" disabled={enviando || !nombre.trim() || !email.trim()}>
          {enviando ? "Sumando…" : "Sumar"}
        </Button>
      </form>
      {emailDisponible && (
        <label className="mt-3 flex items-center gap-2 text-[13.5px] text-ink-secondary">
          <input type="checkbox" checked={enviarEmail} onChange={(e) => setEnviarEmail(e.target.checked)} />
          Mandarle el link por email
        </label>
      )}
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-danger-text">
          {error}
        </p>
      )}
    </section>
  );
}

function LinkGenerado({ link, alCerrar }: Readonly<{ link: LinkDeAcceso & { nombre: string }; alCerrar: () => void }>) {
  const { avisar } = useAvisos();
  const vence = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long" }).format(new Date(link.venceAt));

  async function copiar() {
    try {
      await navigator.clipboard.writeText(link.link);
      avisar("Link copiado.", "exito");
    } catch {
      avisar("No se pudo copiar: seleccionalo y copialo a mano.", "error");
    }
  }

  return (
    <section role="status" className="rounded-lg border border-line bg-primary-subtle p-4">
      <p className="mb-2 text-[14px] text-ink">
        {link.emailEnviado ? `Le mandamos el link por email a ${link.nombre}. ` : ""}
        Compartile este link a {link.nombre} para que elija su contraseña. Sirve una sola vez y vence el {vence}.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input readOnly value={link.link} aria-label="Link de acceso" onFocus={(e) => e.target.select()} className={INPUT_FORM} />
        <Button variant="secondary" onClick={() => void copiar()}>
          Copiar
        </Button>
        <Button variant="ghost" onClick={alCerrar}>
          Listo
        </Button>
      </div>
    </section>
  );
}

function Miembros({
  miembros,
  emailDisponible,
  alCambiar,
  alGenerarLink,
}: Readonly<{
  miembros: Miembro[];
  emailDisponible: boolean;
  alCambiar: () => void;
  alGenerarLink: (r: LinkDeAcceso & { nombre: string }) => void;
}>) {
  const { confirmar, avisar } = useAvisos();

  async function cambiarRol(m: Miembro, rol: RolEquipo) {
    const res = await apiFetch(`/equipo/miembros/${encodeURIComponent(m.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rol }),
    }).catch(() => null);
    if (!res?.ok) avisar("No pudimos cambiar el rol.", "error");
    alCambiar();
  }

  async function nuevoLink(m: Miembro) {
    const ok = await confirmar({
      titulo: `¿Generar un link nuevo para ${m.nombre}?`,
      texto:
        m.estado === "activo"
          ? "Con el link elige una contraseña nueva; al usarlo se cierran sus sesiones abiertas. El link anterior deja de servir."
          : "El link anterior deja de servir.",
      confirmar: "Generar link",
      tono: "cuidado",
    });
    if (!ok) return;
    const res = await apiFetch(`/equipo/miembros/${encodeURIComponent(m.id)}/link`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enviarEmail: emailDisponible }),
    }).catch(() => null);
    if (!res?.ok) {
      avisar("No pudimos generar el link.", "error");
      return;
    }
    alGenerarLink({ ...((await res.json()) as LinkDeAcceso), nombre: m.nombre });
  }

  async function quitar(m: Miembro) {
    const ok = await confirmar({
      titulo: `¿Sacar a ${m.nombre} del equipo?`,
      texto: "Deja de poder entrar en el momento. Si vuelve, lo sumás de nuevo.",
      confirmar: "Sacar del equipo",
      tono: "peligro",
    });
    if (!ok) return;
    const res = await apiFetch(`/equipo/miembros/${encodeURIComponent(m.id)}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) avisar("No pudimos sacarlo del equipo.", "error");
    alCambiar();
  }

  return (
    <section className="rounded-lg border border-line bg-card p-4" aria-labelledby="titulo-miembros">
      <h2 id="titulo-miembros" className="mb-3 font-display text-lg font-bold text-ink">
        Tu equipo
      </h2>
      {miembros.length === 0 ? (
        <p className="text-[14px] text-ink-secondary">Todavía no sumaste a nadie.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line" aria-label="Miembros del equipo">
          {miembros.map((m) => (
            <li key={m.id} className="flex flex-col gap-3 py-3 md:flex-row md:items-center">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-semibold text-ink">
                  {m.nombre}
                  {m.estado === "pendiente" && <Badge tone="warning">Sin entrar todavía</Badge>}
                </p>
                <p className="truncate text-[13px] text-ink-secondary">{m.email}</p>
              </div>
              <div className="w-full md:w-44">
                <label className="sr-only" htmlFor={`rol-${m.id}`}>
                  Rol de {m.nombre}
                </label>
                <SelectorRol id={`rol-${m.id}`} valor={m.rol} onCambio={(rol) => void cambiarRol(m, rol)} />
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => void nuevoLink(m)}>
                  {m.estado === "pendiente" ? "Nuevo link" : "Restablecer acceso"}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void quitar(m)}>
                  Sacar
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const OPCIONES: Array<{ valor: NivelAcceso | ""; label: string }> = [
  { valor: "", label: "Sin acceso" },
  { valor: "ver", label: "Ver" },
  { valor: "editar", label: "Ver y editar" },
];

function Roles({
  roles,
  asistentes,
  alCambiar,
}: Readonly<{ roles: Rol[]; asistentes: Usuario["asistentes"]; alCambiar: () => void }>) {
  const { avisar } = useAvisos();
  const secciones = seccionesVisibles(asistentes);

  async function guardar(rol: Rol, permisos: Permisos) {
    const res = await apiFetch(`/equipo/roles/${rol.clave}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ permisos }),
    }).catch(() => null);
    if (!res?.ok) avisar("No pudimos guardar los permisos.", "error");
    alCambiar();
  }

  async function restaurar(rol: Rol) {
    const res = await apiFetch(`/equipo/roles/${rol.clave}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) avisar("No pudimos restaurar el rol.", "error");
    alCambiar();
  }

  return (
    <section className="rounded-lg border border-line bg-card p-4" aria-labelledby="titulo-roles">
      <h2 id="titulo-roles" className="mb-1 font-display text-lg font-bold text-ink">
        Qué ve cada rol
      </h2>
      <p className="mb-4 text-[13.5px] text-ink-secondary">
        Los cambios corren en el momento para todas las personas con ese rol.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] border-collapse text-[13.5px]">
          <thead>
            <tr>
              <th scope="col" className="py-2 pr-3 text-left font-semibold text-ink-secondary">
                Sección
              </th>
              {roles.map((rol) => (
                <th key={rol.clave} scope="col" className="px-2 py-2 text-left font-semibold text-ink">
                  {rol.nombre}
                  {rol.personalizado && (
                    <button
                      type="button"
                      onClick={() => void restaurar(rol)}
                      className="ml-2 cursor-pointer text-[12px] font-normal text-link"
                    >
                      Restaurar
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {secciones.map((s) => (
              <tr key={s.clave} className="border-t border-line">
                <th scope="row" className="py-2 pr-3 text-left align-top font-normal">
                  <span className="block font-semibold text-ink">{s.nombre}</span>
                  <span className="text-[12.5px] text-ink-secondary">{s.detalle}</span>
                </th>
                {roles.map((rol) => (
                  <td key={rol.clave} className="px-2 py-2 align-top">
                    <select
                      aria-label={`${s.nombre} para ${rol.nombre}`}
                      value={rol.permisos[s.clave] ?? ""}
                      onChange={(e) => {
                        const valor = e.target.value as NivelAcceso | "";
                        const permisos: Permisos = { ...rol.permisos };
                        if (valor) permisos[s.clave] = valor;
                        else delete permisos[s.clave];
                        void guardar(rol, permisos);
                      }}
                      className={INPUT_FORM}
                    >
                      {OPCIONES.map((o) => (
                        <option key={o.valor} value={o.valor}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
