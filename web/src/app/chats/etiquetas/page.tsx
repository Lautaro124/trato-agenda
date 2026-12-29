"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { PuntoEtiqueta } from "@/components/chats/EtiquetasChat";
import { INPUT, LABEL } from "@/components/productos/EditorProducto";
import { useAvisos } from "@/components/ui/Avisos";
import { Button } from "@/components/ui/Button";
import { FilaInterruptor } from "@/components/ui/FilaInterruptor";
import { tiene } from "@/lib/asistentes";
import { cn } from "@/lib/cn";
import {
  borrarEtiqueta,
  COLORES_ETIQUETA,
  crearEtiqueta,
  DESCRIPCION_ETIQUETA_TRATO,
  editarEtiqueta,
  ETIQUETAS_TRATO,
  FONDO_COLOR,
  guardarEtiquetasTrato,
  LARGO_MAX_DESCRIPCION_ETIQUETA,
  LARGO_MAX_NOMBRE_ETIQUETA,
  listarEtiquetas,
  MAX_ETIQUETAS,
  NOMBRE_COLOR,
  obtenerEtiquetasTrato,
  type DatosEtiqueta,
  type EtiquetaChat,
  type EtiquetaTrato,
} from "@/lib/etiquetas";
import { ErrorDeApi } from "@/lib/productos";
import { useRequireSession } from "@/lib/session";

/** Qué se está editando: una etiqueta existente o una nueva. */
type Edicion = { id: string | null; datos: DatosEtiqueta };

function mensajeDe(err: unknown, porDefecto: string): string {
  return err instanceof ErrorDeApi ? err.message : porDefecto;
}

export default function EtiquetasPage() {
  const { user, status } = useRequireSession();

  if (status !== "authenticated" || !user) {
    return (
      <main className="grid min-h-dvh place-items-center bg-page p-6">
        <p className="text-sm text-muted">Cargando tus etiquetas…</p>
      </main>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader active="inicio" user={user} />
      <Etiquetas esVentas={tiene(user, "ventas")} />
    </div>
  );
}

/**
 * Las etiquetas manuales de los chats, como en WhatsApp Business: cada una
 * con nombre, color y una descripción para acordarte de cuándo usarla. Se
 * ponen desde el chat abierto y filtran la lista de chats.
 */
function Etiquetas({ esVentas }: Readonly<{ esVentas: boolean }>) {
  const { avisar } = useAvisos();
  const [etiquetas, setEtiquetas] = useState<EtiquetaChat[] | null>(null);
  const [error, setError] = useState(false);
  const [edicion, setEdicion] = useState<Edicion | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [aBorrar, setABorrar] = useState<string | null>(null);

  useEffect(() => {
    listarEtiquetas().then(setEtiquetas, () => setError(true));
  }, []);

  const nueva = () => {
    // El primer color que todavía no usa ninguna etiqueta.
    const usados = new Set(etiquetas?.map((etiqueta) => etiqueta.color));
    const color = COLORES_ETIQUETA.find((c) => !usados.has(c)) ?? COLORES_ETIQUETA[0];
    setEdicion({ id: null, datos: { nombre: "", descripcion: null, color } });
  };

  const guardar = async () => {
    if (!edicion) return;
    const datos: DatosEtiqueta = {
      nombre: edicion.datos.nombre.trim(),
      descripcion: edicion.datos.descripcion?.trim() || null,
      color: edicion.datos.color,
    };
    if (!datos.nombre) {
      avisar("Poné un nombre para la etiqueta.", "error");
      return;
    }
    setGuardando(true);
    try {
      if (edicion.id) {
        const editada = await editarEtiqueta(edicion.id, datos);
        setEtiquetas((previas) => previas?.map((etiqueta) => (etiqueta.id === editada.id ? editada : etiqueta)) ?? null);
        avisar("Listo: guardamos la etiqueta.", "exito");
      } else {
        const creada = await crearEtiqueta(datos);
        setEtiquetas((previas) => [...(previas ?? []), creada]);
        avisar("Listo: creamos la etiqueta. Ponela desde el chat con «Etiquetar».", "exito");
      }
      setEdicion(null);
    } catch (err) {
      avisar(mensajeDe(err, "No pudimos guardar la etiqueta. Probá de nuevo."), "error");
    } finally {
      setGuardando(false);
    }
  };

  const borrar = async (id: string) => {
    setGuardando(true);
    try {
      await borrarEtiqueta(id);
      setEtiquetas((previas) => previas?.filter((etiqueta) => etiqueta.id !== id) ?? null);
      setABorrar(null);
      if (edicion?.id === id) setEdicion(null);
      avisar("Borramos la etiqueta. Los chats siguen como estaban.", "exito");
    } catch (err) {
      avisar(mensajeDe(err, "No pudimos borrar la etiqueta. Probá de nuevo."), "error");
    } finally {
      setGuardando(false);
    }
  };

  const llena = (etiquetas?.length ?? 0) >= MAX_ETIQUETAS;

  return (
    <main className="flex w-full max-w-[760px] flex-1 flex-col gap-6 px-4 pt-6 pb-28 md:px-6 md:pt-8 md:pb-16 xl:px-8">
      <div className="flex flex-col gap-1">
        <Link href="/inicio" className="mb-1 text-[13px] font-semibold text-primary hover:underline">
          ← Volver a los chats
        </Link>
        <h1 className="font-display text-[30px] leading-tight font-extrabold text-ink">Etiquetas de chats</h1>
        <p className="text-ink-secondary">
          Armá tus etiquetas para ordenar los chats, como en WhatsApp. Las ponés desde el chat abierto con «Etiquetar» y
          aparecen como filtros abajo del buscador. Sólo las ves vos: el asistente no las lee.
        </p>
      </div>

      {error && !etiquetas && (
        <p role="alert" className="rounded-md bg-danger-subtle px-4 py-3 text-sm text-danger-text">
          No pudimos cargar tus etiquetas. Revisá tu conexión y recargá la página.
        </p>
      )}

      {etiquetas && (
        <section aria-label="Tus etiquetas" className="flex flex-col rounded-lg border border-line bg-card">
          {etiquetas.length === 0 && !edicion && (
            <p className="px-4 py-6 text-center text-sm text-ink-secondary">
              Todavía no tenés etiquetas. Por ejemplo: «Mayorista», «Pidió presupuesto» o «Volver a escribir».
            </p>
          )}
          <ul>
            {etiquetas.map((etiqueta) =>
              edicion?.id === etiqueta.id ? (
                <li key={etiqueta.id} className="border-b border-sunken last:border-b-0">
                  <Editor edicion={edicion} guardando={guardando} onCambio={setEdicion} onGuardar={() => void guardar()} onCancelar={() => setEdicion(null)} />
                </li>
              ) : (
                <li key={etiqueta.id} className="flex items-center gap-3 border-b border-sunken px-4 py-3 last:border-b-0">
                  <PuntoEtiqueta color={etiqueta.color} className="size-3.5" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[15px] font-bold text-ink">{etiqueta.nombre}</span>
                    {etiqueta.descripcion && <span className="text-[13px] text-ink-secondary">{etiqueta.descripcion}</span>}
                    <span className="text-xs text-ink-secondary">
                      {etiqueta.chats === 1 ? "1 chat" : `${etiqueta.chats} chats`}
                    </span>
                  </div>
                  {aBorrar === etiqueta.id ? (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <span className="text-[13px] text-ink-secondary">¿La borramos?</span>
                      <Button size="sm" variant="danger" disabled={guardando} onClick={() => void borrar(etiqueta.id)}>
                        Borrar
                      </Button>
                      <Button size="sm" variant="secondary" disabled={guardando} onClick={() => setABorrar(null)}>
                        Cancelar
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-none gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={`Editar ${etiqueta.nombre}`}
                        disabled={guardando}
                        onClick={() => {
                          setABorrar(null);
                          setEdicion({
                            id: etiqueta.id,
                            datos: { nombre: etiqueta.nombre, descripcion: etiqueta.descripcion, color: etiqueta.color },
                          });
                        }}
                      >
                        Editar
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Borrar ${etiqueta.nombre}`}
                        disabled={guardando}
                        onClick={() => setABorrar(etiqueta.id)}
                      >
                        Borrar
                      </Button>
                    </div>
                  )}
                </li>
              ),
            )}
          </ul>
          {edicion?.id === null && (
            <div className={cn(etiquetas.length > 0 && "border-t border-line")}>
              <Editor edicion={edicion} guardando={guardando} onCambio={setEdicion} onGuardar={() => void guardar()} onCancelar={() => setEdicion(null)} />
            </div>
          )}
        </section>
      )}

      {etiquetas && !edicion && (
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={llena} onClick={nueva}>
            Nueva etiqueta
          </Button>
          {llena && <span className="text-[13px] text-ink-secondary">Podés tener hasta {MAX_ETIQUETAS} etiquetas.</span>}
        </div>
      )}

      <EtiquetasDeTrato esVentas={esVentas} />
    </main>
  );
}

/**
 * Las etiquetas automáticas de Trato: Todos, Vos y Bot van siempre; el resto
 * se prende acá y se guarda al toque.
 */
function EtiquetasDeTrato({ esVentas }: Readonly<{ esVentas: boolean }>) {
  const { avisar } = useAvisos();
  const [activas, setActivas] = useState<EtiquetaTrato[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    obtenerEtiquetasTrato().then(setActivas, () => setError(true));
  }, []);

  const cambiar = async (clave: EtiquetaTrato, prendida: boolean) => {
    if (!activas) return;
    const previas = activas;
    const nuevas = ETIQUETAS_TRATO.filter((c) => (c === clave ? prendida : previas.includes(c)));
    setActivas(nuevas);
    try {
      setActivas(await guardarEtiquetasTrato(nuevas));
    } catch (err) {
      setActivas(previas);
      avisar(mensajeDe(err, "No pudimos guardar el cambio. Probá de nuevo."), "error");
    }
  };

  const opciones = ETIQUETAS_TRATO.filter((clave) => esVentas || !DESCRIPCION_ETIQUETA_TRATO[clave].soloVentas);

  return (
    <section aria-labelledby="etiquetas-de-trato" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="etiquetas-de-trato" className="font-display text-[20px] font-bold text-ink">
          Etiquetas de Trato
        </h2>
        <p className="text-[14px] text-ink-secondary">
          Todos, Vos y Bot van siempre. Prendé las automáticas que también quieras ver en la lista de chats.
        </p>
      </div>
      {error && !activas && (
        <p role="alert" className="rounded-md bg-danger-subtle px-4 py-3 text-sm text-danger-text">
          No pudimos cargar esta configuración. Recargá la página.
        </p>
      )}
      {activas && (
        <div className="flex flex-col gap-2">
          {opciones.map((clave) => (
            <FilaInterruptor
              key={clave}
              titulo={DESCRIPCION_ETIQUETA_TRATO[clave].titulo}
              ayuda={DESCRIPCION_ETIQUETA_TRATO[clave].ayuda}
              checked={activas.includes(clave)}
              onChange={(prendida) => void cambiar(clave, prendida)}
              className="bg-card"
            />
          ))}
        </div>
      )}
    </section>
  );
}

function Editor({
  edicion,
  guardando,
  onCambio,
  onGuardar,
  onCancelar,
}: Readonly<{
  edicion: Edicion;
  guardando: boolean;
  onCambio: (edicion: Edicion) => void;
  onGuardar: () => void;
  onCancelar: () => void;
}>) {
  const titulo = useRef<HTMLInputElement>(null);
  // Al abrir el editor (por un clic en "Nueva etiqueta" o "Editar") se escribe directo en el título.
  useEffect(() => {
    titulo.current?.focus();
  }, []);
  const cambiar = (parcial: Partial<DatosEtiqueta>) => onCambio({ ...edicion, datos: { ...edicion.datos, ...parcial } });
  return (
    <form
      aria-label={edicion.id ? "Editar etiqueta" : "Nueva etiqueta"}
      className="flex flex-col gap-4 bg-page/60 px-4 py-4"
      onSubmit={(e) => {
        e.preventDefault();
        onGuardar();
      }}
    >
      <label>
        <span className={LABEL}>Título</span>
        <input
          ref={titulo}
          required
          maxLength={LARGO_MAX_NOMBRE_ETIQUETA}
          value={edicion.datos.nombre}
          onChange={(e) => cambiar({ nombre: e.target.value })}
          placeholder="Ej.: Mayorista"
          className={INPUT}
        />
      </label>
      <label>
        <span className={LABEL}>Descripción (opcional)</span>
        <textarea
          rows={2}
          maxLength={LARGO_MAX_DESCRIPCION_ETIQUETA}
          value={edicion.datos.descripcion ?? ""}
          onChange={(e) => cambiar({ descripcion: e.target.value })}
          placeholder="Para qué la usás. Ej.: compra por cantidad, pasarle la lista de mayorista."
          className={cn(INPUT, "resize-y")}
        />
      </label>
      <fieldset>
        <legend className={LABEL}>Color</legend>
        <div role="radiogroup" aria-label="Color" className="flex flex-wrap gap-2">
          {COLORES_ETIQUETA.map((color) => {
            const elegido = edicion.datos.color === color;
            return (
              <button
                key={color}
                type="button"
                role="radio"
                aria-checked={elegido}
                aria-label={NOMBRE_COLOR[color]}
                title={NOMBRE_COLOR[color]}
                onClick={() => cambiar({ color })}
                className={cn(
                  "grid size-9 place-items-center rounded-full border-2",
                  elegido ? "border-ink" : "border-transparent hover:border-line-strong",
                )}
              >
                <span aria-hidden className={cn("size-6 rounded-full", FONDO_COLOR[color])} />
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={guardando || !edicion.datos.nombre.trim()}>
          {edicion.id ? "Guardar" : "Crear etiqueta"}
        </Button>
        <Button variant="secondary" disabled={guardando} onClick={onCancelar}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
