"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useAvisos } from "@/components/ui/Avisos";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { apiFetch } from "@/lib/api";

type Conexion = { id: string; app: string; dominio: string | null; creadaAt: string; ultimoUsoAt: string | null };
type Estado = { urlMcp: string; conexiones: Conexion[] };

type App = "claude" | "chatgpt";

const APPS: Record<App, { nombre: string; url: string; pasos: Array<{ titulo: string; detalle: string }>; aviso?: string }> = {
  claude: {
    nombre: "Claude",
    url: "https://claude.ai/settings/connectors",
    pasos: [
      { titulo: "En Claude, andá a Personalizar › Conectores", detalle: "Funciona en la web, en la app de escritorio y en el celular." },
      { titulo: "Tocá «Agregar conector personalizado»", detalle: "De nombre poné Trato y pegá la dirección." },
      {
        titulo: "Tocá Conectar y aprobá el acceso",
        detalle: "Se abre Trato: confirmás y volvés a Claude. Para probar, pedile «mostrame qué preguntas tengo y cómo está Soporte».",
      },
    ],
  },
  chatgpt: {
    nombre: "ChatGPT",
    url: "https://chatgpt.com/",
    pasos: [
      { titulo: "En ChatGPT, andá a Configuración › Apps", detalle: "Buscá la opción para agregar un servidor MCP propio." },
      { titulo: "Pegá la dirección", detalle: "De nombre poné Trato y elegí OAuth para iniciar sesión." },
      {
        titulo: "Tocá Crear, después Conectar, y aprobá el acceso",
        detalle: "Se abre Trato: confirmás y volvés a ChatGPT. Para probar, pedile «mostrame qué preguntas tengo y cómo está Soporte».",
      },
    ],
    aviso: "Según tu plan, ChatGPT puede pedirte activar el modo desarrollador para agregar conectores propios.",
  },
};

function hace(fecha: string): string {
  const dias = Math.floor((Date.now() - new Date(fecha).getTime()) / 86_400_000);
  if (dias <= 0) return "hoy";
  if (dias === 1) return "ayer";
  return `hace ${dias} días`;
}

/**
 * Conectar ChatGPT, Claude u otra app de IA a la cuenta por MCP: las
 * conexiones activas (con su botón para cortarlas) y el modal con los pasos.
 */
export function SeccionConexionesIA() {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState(false);
  const boton = useRef<HTMLButtonElement>(null);
  const { confirmar, avisar } = useAvisos();

  const cargar = useCallback(() => {
    apiFetch("/conexiones-ia")
      .then((res) => (res.ok ? (res.json() as Promise<Estado>) : Promise.reject(new Error("no se pudo"))))
      .then(setEstado)
      .catch(() => setError("No pudimos cargar las conexiones. Probá de nuevo en un rato."));
  }, []);

  useEffect(cargar, [cargar]);

  const desconectar = async (conexion: Conexion) => {
    const ok = await confirmar({
      titulo: `¿Desconectar ${conexion.app}?`,
      texto: "Deja de poder ver y cambiar tu configuración. Si la querés usar de nuevo, la volvés a conectar.",
      confirmar: "Desconectar",
      cancelar: "Mantener",
      tono: "cuidado",
    });
    if (!ok) return;
    const res = await apiFetch(`/conexiones-ia/${encodeURIComponent(conexion.id)}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok && res?.status !== 404) {
      setError("No pudimos desconectarla. Probá de nuevo.");
      return;
    }
    setEstado((previo) => (previo ? { ...previo, conexiones: previo.conexiones.filter((c) => c.id !== conexion.id) } : previo));
    avisar(`Desconectaste ${conexion.app}.`);
  };

  return (
    <section aria-labelledby="titulo-conexiones-ia" className="rounded-lg border border-line bg-card p-5">
      <div className="mb-2 flex items-center gap-2">
        <h2 id="titulo-conexiones-ia" className="font-display text-[15px] font-bold text-ink">
          ChatGPT y Claude
        </h2>
        <Badge tone="primary">Nuevo</Badge>
      </div>
      <p className="text-[13.5px] leading-[1.6] text-ink-secondary">
        Conectá tu cuenta y pedile a la IA que configure tu perfil comercial y el saludo, Soporte y sus tipos de ticket, tus
        preguntas y, si vendés, tu catálogo: productos, fotos, promociones, descuentos, envíos, recomendaciones y anuncios. Los permisos para cada cambio los pide
        tu app de IA. No ve tus chats, tus clientes, sus tickets, tus pedidos ni tus cobros.
      </p>

      {error && (
        <p role="alert" className="mt-3 text-[13px] text-danger-text">
          {error}
        </p>
      )}

      {estado && estado.conexiones.length > 0 && (
        <ul className="mt-4 flex flex-col gap-2">
          {estado.conexiones.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-page px-3 py-2.5">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[14px] font-semibold text-ink">{c.app}</span>
                <span className="text-[12.5px] text-ink-secondary">
                  {c.dominio ? `${c.dominio} · ` : ""}conectada {hace(c.creadaAt)}
                  {c.ultimoUsoAt ? ` · usada ${hace(c.ultimoUsoAt)}` : ""}
                </span>
              </span>
              <Badge tone="success">Conectada</Badge>
              <Button variant="secondary" size="sm" onClick={() => void desconectar(c)}>
                Desconectar
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4">
        <Button ref={boton} variant="secondary" disabled={!estado} onClick={() => setAbierto(true)}>
          Conectar con ChatGPT o Claude
        </Button>
      </div>

      {abierto && estado && (
        <ModalConectarIA
          urlMcp={estado.urlMcp}
          onCerrar={() => {
            setAbierto(false);
            boton.current?.focus();
            // Si conectó mientras tanto (en otra pestaña), que aparezca en la lista.
            cargar();
          }}
        />
      )}
    </section>
  );
}

function ModalConectarIA({ urlMcp, onCerrar }: Readonly<{ urlMcp: string; onCerrar: () => void }>) {
  const panel = useRef<HTMLDivElement>(null);
  const [app, setApp] = useState<App>("claude");
  const [copiada, setCopiada] = useState(false);
  const elegida = APPS[app];

  useEffect(() => {
    panel.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  const copiar = () => {
    void navigator.clipboard
      ?.writeText(urlMcp)
      .then(() => setCopiada(true))
      .catch(() => setCopiada(false));
  };

  const alTeclado = (e: KeyboardEvent) => {
    if (e.key === "Escape") onCerrar();
  };

  const alTecladoPestanas = (e: KeyboardEvent) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") setApp((a) => (a === "claude" ? "chatgpt" : "claude"));
  };

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-30 flex items-end justify-center bg-black/35 sm:items-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCerrar();
      }}
      onKeyDown={alTeclado}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="conectar-ia-titulo"
        tabIndex={-1}
        className="flex max-h-[92dvh] w-full flex-col rounded-t-[20px] bg-card shadow-lg outline-none sm:max-w-xl sm:rounded-lg"
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-5">
          <div className="flex flex-col gap-1">
            <h2 id="conectar-ia-titulo" className="font-display text-[20px] font-bold text-ink">
              Conectar Trato con tu IA
            </h2>
            <p className="text-[13.5px] leading-[1.5] text-ink-secondary">
              Lo hacés una sola vez. Después le pedís los cambios a la IA como en cualquier chat.
            </p>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="grid size-11 flex-none cursor-pointer place-items-center rounded-full bg-sunken text-ink hover:bg-[var(--color-primitive-neutral-200)]"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>

        <div className="flex flex-col gap-4 overflow-y-auto px-5 py-4">
          <div role="tablist" aria-label="App de IA" className="flex gap-1 self-start rounded-md bg-sunken p-1">
            {(Object.keys(APPS) as App[]).map((clave) => (
              <button
                key={clave}
                type="button"
                role="tab"
                id={`pestana-${clave}`}
                aria-selected={app === clave}
                aria-controls="pasos-conectar-ia"
                tabIndex={app === clave ? 0 : -1}
                onClick={() => setApp(clave)}
                onKeyDown={alTecladoPestanas}
                className={
                  app === clave
                    ? "min-h-10 cursor-pointer rounded-sm bg-card px-4 text-[14px] font-semibold text-ink shadow-sm"
                    : "min-h-10 cursor-pointer rounded-sm px-4 text-[14px] font-semibold text-ink-secondary hover:text-ink"
                }
              >
                {APPS[clave].nombre}
              </button>
            ))}
          </div>

          <ol id="pasos-conectar-ia" role="tabpanel" aria-labelledby={`pestana-${app}`} className="flex flex-col gap-3.5">
            <li className="flex items-start gap-3">
              <Numero n={1} />
              <div className="flex min-w-0 flex-1 flex-col gap-2 pt-0.5">
                <span className="text-[14.5px] font-semibold text-ink">Copiá esta dirección</span>
                <div className="flex gap-2">
                  <label htmlFor="url-mcp" className="sr-only">
                    Dirección del conector
                  </label>
                  <input
                    id="url-mcp"
                    readOnly
                    value={urlMcp}
                    onFocus={(e) => e.currentTarget.select()}
                    className="min-w-0 flex-1 rounded-sm border border-line bg-page px-3 py-2 font-mono text-[13px] text-ink"
                  />
                  <Button variant="secondary" onClick={copiar}>
                    {copiada ? "Copiada" : "Copiar"}
                  </Button>
                </div>
              </div>
            </li>
            {elegida.pasos.map((paso, i) => (
              <li key={paso.titulo} className="flex items-start gap-3">
                <Numero n={i + 2} />
                <div className="flex flex-col gap-0.5 pt-0.5">
                  <span className="text-[14.5px] font-semibold text-ink">{paso.titulo}</span>
                  <span className="text-[13.5px] leading-[1.5] text-ink-secondary">{paso.detalle}</span>
                </div>
              </li>
            ))}
          </ol>

          <p className="rounded-md bg-page px-3.5 py-3 text-[13px] leading-[1.5] text-ink-secondary">
            La IA puede ver y cambiar tu perfil comercial (nombres, local y datos de contacto), el saludo, la configuración de
            Soporte, tus preguntas y, si vendés, tu catálogo: productos, fotos, promociones, descuentos, cuotas, envíos, recomendaciones y anuncios. No ve chats, clientes, tickets, pedidos ni
            cobros. Los cambios se hacen en el momento: si querés aprobarlos antes, configuralo en
            los permisos de tu app de IA.
            {elegida.aviso ? ` ${elegida.aviso}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-line px-5 py-4">
          <Button variant="secondary" onClick={onCerrar}>
            Cerrar
          </Button>
          <a
            href={elegida.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-md border border-transparent bg-primary px-4 py-2 font-body text-[15px] leading-none font-semibold whitespace-nowrap text-primary-on shadow-sm hover:bg-primary-hover active:bg-primary-active"
          >
            Abrir {elegida.nombre}
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M15 3h6v6" />
              <path d="M10 14 21 3" />
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
            </svg>
          </a>
        </div>
      </div>
    </div>
  );
}

function Numero({ n }: Readonly<{ n: number }>) {
  return (
    <span
      aria-hidden
      className="grid size-[26px] flex-none place-items-center rounded-full bg-primary-subtle text-[13px] font-bold text-primary-active"
    >
      {n}
    </span>
  );
}
