"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState, type ChangeEvent } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useAvisos } from "@/components/ui/Avisos";
import { FORMATOS_FOTO } from "@/lib/imagenes";
import {
  borrarEdicion,
  cancelarEnvio,
  contarDestinatarios,
  crearEdicion,
  enviarATodos,
  ESTADOS,
  ErrorDeNovedades,
  guardarEdicion,
  LIMITES,
  mandarPrueba,
  novedadVacia,
  obtenerEdicion,
  subirCaptura,
  vistaPrevia,
  type Contenido,
  type DetalleEdicion,
  type Novedad,
} from "@/lib/novedades";

const CAMPO =
  "w-full rounded-md border border-line bg-card px-3 py-2 text-[14px] text-ink outline-none focus:border-[var(--color-semantic-border-focus)] disabled:bg-sunken disabled:text-ink-secondary";

function Campo({
  etiqueta,
  valor,
  maximo,
  onCambio,
  multilinea = false,
  filas = 3,
  ayuda,
  tipo = "text",
  placeholder,
}: Readonly<{
  etiqueta: string;
  valor: string;
  maximo: number;
  onCambio: (valor: string) => void;
  multilinea?: boolean;
  filas?: number;
  ayuda?: string;
  tipo?: "text" | "url";
  placeholder?: string;
}>) {
  const id = useId();
  const pasado = valor.length > maximo;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-semibold text-ink">
          {etiqueta}
        </label>
        <span className={pasado ? "text-xs font-semibold text-danger-text" : "text-xs text-muted"}>
          {valor.length}/{maximo}
        </span>
      </div>
      {multilinea ? (
        <textarea
          id={id}
          value={valor}
          rows={filas}
          placeholder={placeholder}
          onChange={(e) => onCambio(e.target.value)}
          className={CAMPO}
        />
      ) : (
        <input
          id={id}
          type={tipo}
          value={valor}
          placeholder={placeholder}
          onChange={(e) => onCambio(e.target.value)}
          className={CAMPO}
        />
      )}
      {ayuda ? <p className="text-xs text-muted">{ayuda}</p> : null}
    </div>
  );
}

function EditorNovedad({
  indice,
  total,
  novedad,
  onCambio,
  onMover,
  onQuitar,
}: Readonly<{
  indice: number;
  total: number;
  novedad: Novedad;
  onCambio: (n: Novedad) => void;
  onMover: (delta: -1 | 1) => void;
  onQuitar: () => void;
}>) {
  const { avisar } = useAvisos();
  const [subiendo, setSubiendo] = useState(false);
  const archivoId = useId();

  async function subir(e: ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0];
    e.target.value = "";
    if (!archivo) return;
    setSubiendo(true);
    try {
      const url = await subirCaptura(archivo);
      onCambio({ ...novedad, imagen: { url, alt: novedad.imagen?.alt ?? "" } });
    } catch (error) {
      avisar((error as Error).message, "error");
    } finally {
      setSubiendo(false);
    }
  }

  return (
    <fieldset className="flex flex-col gap-3 rounded-lg border border-line bg-card p-4">
      <legend className="sr-only">Novedad {indice + 1}</legend>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold tracking-[0.04em] text-primary-hover uppercase">Novedad {indice + 1}</span>
        <div className="flex gap-1">
          <Button variant="ghost" size="sm" onClick={() => onMover(-1)} disabled={indice === 0} aria-label={`Subir la novedad ${indice + 1}`}>
            ↑
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onMover(1)}
            disabled={indice === total - 1}
            aria-label={`Bajar la novedad ${indice + 1}`}
          >
            ↓
          </Button>
          <Button variant="ghost" size="sm" onClick={onQuitar} aria-label={`Quitar la novedad ${indice + 1}`}>
            Quitar
          </Button>
        </div>
      </div>
      <Campo etiqueta="Título" valor={novedad.titulo} maximo={LIMITES.novedadTitulo} onCambio={(titulo) => onCambio({ ...novedad, titulo })} />
      <Campo
        etiqueta="Descripción"
        valor={novedad.descripcion}
        maximo={LIMITES.novedadDescripcion}
        multilinea
        filas={4}
        ayuda="Separá los párrafos con una línea en blanco."
        onCambio={(descripcion) => onCambio({ ...novedad, descripcion })}
      />

      <div className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold text-ink">Captura</span>
        {novedad.imagen ? (
          <div className="flex flex-col gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- la sirve la API, no pasa por next/image */}
            <img src={novedad.imagen.url} alt="" className="max-h-40 w-fit rounded-md border border-line" />
            <Campo
              etiqueta="Texto de la captura"
              valor={novedad.imagen.alt}
              maximo={LIMITES.alt}
              ayuda="Lo ven quienes tienen las imágenes bloqueadas."
              onCambio={(alt) => onCambio({ ...novedad, imagen: { url: novedad.imagen?.url ?? "", alt } })}
            />
            <Button variant="ghost" size="sm" onClick={() => onCambio({ ...novedad, imagen: undefined })}>
              Quitar captura
            </Button>
          </div>
        ) : null}
        <label
          htmlFor={archivoId}
          className="w-fit cursor-pointer rounded-md border border-line-strong bg-card px-3 py-1 text-[13px] text-ink shadow-sm hover:bg-sunken"
        >
          {subiendo ? "Subiendo…" : novedad.imagen ? "Cambiar captura" : "Subir captura"}
        </label>
        <input id={archivoId} type="file" accept={FORMATOS_FOTO} className="sr-only" onChange={(e) => void subir(e)} disabled={subiendo} />
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Campo
          etiqueta="Texto del link (opcional)"
          valor={novedad.enlace?.texto ?? ""}
          maximo={LIMITES.enlaceTexto}
          placeholder="Ver tus chats"
          onCambio={(texto) => onCambio({ ...novedad, enlace: { texto, url: novedad.enlace?.url ?? "" } })}
        />
        <Campo
          etiqueta="Link"
          tipo="url"
          valor={novedad.enlace?.url ?? ""}
          maximo={LIMITES.url}
          placeholder="https://tratoagenda.com/chats"
          onCambio={(url) => onCambio({ ...novedad, enlace: { texto: novedad.enlace?.texto ?? "", url } })}
        />
      </div>
    </fieldset>
  );
}

/** Los links vacíos no viajan: así un borrador sin link no falla al guardarse. */
function limpiar(c: Contenido): Contenido {
  const novedades = c.novedades.map((n) => ({
    titulo: n.titulo,
    descripcion: n.descripcion,
    ...(n.imagen?.url ? { imagen: n.imagen } : {}),
    ...(n.enlace && (n.enlace.texto || n.enlace.url) ? { enlace: n.enlace } : {}),
  }));
  return {
    asunto: c.asunto,
    preheader: c.preheader,
    titulo: c.titulo,
    intro: c.intro,
    novedades,
    ...(c.boton && (c.boton.texto || c.boton.url) ? { boton: c.boton } : {}),
  };
}

export function EditorEdicion({ id }: Readonly<{ id: string }>) {
  const router = useRouter();
  const { avisar, confirmar } = useAvisos();
  const [edicion, setEdicion] = useState<DetalleEdicion | null>(null);
  const [contenido, setContenido] = useState<Contenido | null>(null);
  const [sinGuardar, setSinGuardar] = useState(false);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previa, setPrevia] = useState<string>("");
  const [errorPrevia, setErrorPrevia] = useState<string | null>(null);
  const cargar = useCallback(
    () =>
      obtenerEdicion(id)
        .then((detalle) => {
          setEdicion(detalle);
          // Un borrador que se está editando no se pisa con lo guardado.
          setContenido((actual) => (actual && detalle.estado === "borrador" ? actual : detalle.contenido));
        })
        .catch((e: Error) =>
          setError(e instanceof ErrorDeNovedades && e.status === 404 ? "No existe esa edición." : e.message),
        ),
    [id],
  );

  useEffect(() => {
    let vigente = true;
    obtenerEdicion(id)
      .then((detalle) => {
        if (!vigente) return;
        setEdicion(detalle);
        setContenido(detalle.contenido);
      })
      .catch((e: Error) => {
        if (vigente) setError(e instanceof ErrorDeNovedades && e.status === 404 ? "No existe esa edición." : e.message);
      });
    return () => {
      vigente = false;
    };
  }, [id]);

  // Mientras se manda, el progreso se actualiza solo.
  useEffect(() => {
    if (edicion?.estado !== "enviando") return;
    const timer = setInterval(() => void cargar(), 5_000);
    return () => clearInterval(timer);
  }, [edicion?.estado, cargar]);

  // Vista previa en vivo: se pide medio segundo después de dejar de escribir.
  useEffect(() => {
    if (!contenido) return;
    const control = new AbortController();
    const timer = setTimeout(() => {
      vistaPrevia(limpiar(contenido), control.signal)
        .then((v) => {
          setPrevia(v.html);
          setErrorPrevia(null);
        })
        .catch((e: Error) => {
          if (e.name !== "AbortError") setErrorPrevia(e.message);
        });
    }, 500);
    return () => {
      clearTimeout(timer);
      control.abort();
    };
  }, [contenido]);

  const editable = edicion?.estado === "borrador";

  function cambiar(cambio: (c: Contenido) => Contenido) {
    setContenido((c) => (c ? cambio(c) : c));
    setSinGuardar(true);
  }

  function cambiarNovedad(i: number, n: Novedad) {
    cambiar((c) => ({ ...c, novedades: c.novedades.map((v, j) => (j === i ? n : v)) }));
  }

  function moverNovedad(i: number, delta: -1 | 1) {
    cambiar((c) => {
      const lista = [...c.novedades];
      const [movida] = lista.splice(i, 1);
      if (movida) lista.splice(i + delta, 0, movida);
      return { ...c, novedades: lista };
    });
  }

  async function guardar(): Promise<DetalleEdicion | null> {
    const actual = contenido;
    if (!actual) return null;
    try {
      const guardada = await guardarEdicion(id, limpiar(actual));
      setEdicion(guardada);
      setSinGuardar(false);
      return guardada;
    } catch (e) {
      avisar((e as Error).message, "error");
      return null;
    }
  }

  async function accion(nombre: string, hacer: () => Promise<void>) {
    setOcupado(nombre);
    try {
      await hacer();
    } catch (e) {
      avisar((e as Error).message, "error");
    } finally {
      setOcupado(null);
    }
  }

  const listaParaMandar = async (): Promise<boolean> => {
    const guardada = sinGuardar ? await guardar() : edicion;
    if (!guardada) return false;
    if (guardada.faltantes.length > 0) {
      avisar(`Falta completar: ${guardada.faltantes.join(", ")}.`, "error");
      return false;
    }
    return true;
  };

  const prueba = () =>
    accion("prueba", async () => {
      if (!(await listaParaMandar())) return;
      await mandarPrueba(id);
      avisar("Te mandamos la prueba a tu email.", "exito");
    });

  const enviar = () =>
    accion("enviar", async () => {
      if (!(await listaParaMandar())) return;
      const total = await contarDestinatarios();
      const ok = await confirmar({
        titulo: `¿Mandar esta edición a ${total} ${total === 1 ? "persona" : "personas"}?`,
        texto: "Sale de a poco, respetando el límite diario de Gmail. Una vez que empieza, ya no se puede editar.",
        confirmar: "Sí, mandar a todos",
        tono: "cuidado",
      });
      if (!ok) return;
      setEdicion(await enviarATodos(id));
      avisar("Empezó el envío.", "exito");
    });

  const cancelar = () =>
    accion("cancelar", async () => {
      const ok = await confirmar({
        titulo: "¿Cancelar el envío?",
        texto: "Los emails que ya salieron no se pueden recuperar. Los que faltan no se mandan.",
        confirmar: "Sí, cancelar",
        tono: "peligro",
      });
      if (ok) setEdicion(await cancelarEnvio(id));
    });

  const duplicar = () =>
    accion("duplicar", async () => {
      if (!contenido) return;
      const copia = await crearEdicion(limpiar(contenido));
      setContenido(null);
      router.push(`/admin/novedades/${copia.id}`);
    });

  const borrar = () =>
    accion("borrar", async () => {
      const ok = await confirmar({ titulo: "¿Borrar este borrador?", confirmar: "Sí, borrar", tono: "peligro" });
      if (!ok) return;
      await borrarEdicion(id);
      router.push("/admin/novedades");
    });

  if (error) {
    return (
      <div className="flex flex-col gap-2">
        <p role="alert" className="text-sm text-danger-text">
          {error}
        </p>
        <Link href="/admin/novedades" className="text-sm text-link">
          Volver a las ediciones
        </Link>
      </div>
    );
  }

  if (!edicion || !contenido) return <p className="text-sm text-muted">Cargando la edición…</p>;

  const estado = ESTADOS[edicion.estado];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Link href="/admin/novedades" className="text-link">
            ← Ediciones
          </Link>
          <Badge tone={estado.tono}>{estado.texto}</Badge>
          {edicion.estado !== "borrador" ? (
            <span role="status" className="text-ink-secondary">
              {edicion.enviados} de {edicion.total} enviados
              {edicion.fallidos > 0 ? ` · ${edicion.fallidos} con error` : ""}
            </span>
          ) : sinGuardar ? (
            <span className="text-ink-secondary">Cambios sin guardar</span>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {editable ? (
            <>
              <Button variant="ghost" onClick={() => void borrar()} disabled={ocupado !== null}>
                Borrar
              </Button>
              <Button variant="secondary" onClick={() => void accion("guardar", async () => void (await guardar()))} disabled={ocupado !== null}>
                {ocupado === "guardar" ? "Guardando…" : "Guardar borrador"}
              </Button>
              <Button variant="secondary" onClick={() => void prueba()} disabled={ocupado !== null}>
                {ocupado === "prueba" ? "Mandando…" : "Mandarme una prueba"}
              </Button>
              <Button onClick={() => void enviar()} disabled={ocupado !== null}>
                {ocupado === "enviar" ? "Preparando…" : "Enviar a todos"}
              </Button>
            </>
          ) : (
            <>
              {edicion.estado === "enviando" ? (
                <Button variant="danger" onClick={() => void cancelar()} disabled={ocupado !== null}>
                  Cancelar envío
                </Button>
              ) : null}
              <Button variant="secondary" onClick={() => void duplicar()} disabled={ocupado !== null}>
                Duplicar
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <form aria-label="Contenido del email" onSubmit={(e) => e.preventDefault()} className="flex flex-col gap-4">
          <fieldset disabled={!editable} className="flex flex-col gap-4">
            <legend className="sr-only">Contenido del email</legend>
            <section className="flex flex-col gap-3 rounded-lg border border-line bg-card p-4">
              <Campo etiqueta="Asunto" valor={contenido.asunto} maximo={LIMITES.asunto} onCambio={(asunto) => cambiar((c) => ({ ...c, asunto }))} />
              <Campo
                etiqueta="Resumen"
                valor={contenido.preheader}
                maximo={LIMITES.preheader}
                ayuda="Lo muestra la bandeja de entrada al lado del asunto."
                onCambio={(preheader) => cambiar((c) => ({ ...c, preheader }))}
              />
              <Campo etiqueta="Título" valor={contenido.titulo} maximo={LIMITES.titulo} onCambio={(titulo) => cambiar((c) => ({ ...c, titulo }))} />
              <Campo
                etiqueta="Introducción"
                valor={contenido.intro}
                maximo={LIMITES.intro}
                multilinea
                ayuda="Va después del saludo con el nombre. Separá los párrafos con una línea en blanco."
                onCambio={(intro) => cambiar((c) => ({ ...c, intro }))}
              />
            </section>

            {contenido.novedades.map((n, i) => (
              <EditorNovedad
                key={i}
                indice={i}
                total={contenido.novedades.length}
                novedad={n}
                onCambio={(nueva) => cambiarNovedad(i, nueva)}
                onMover={(delta) => moverNovedad(i, delta)}
                onQuitar={() => cambiar((c) => ({ ...c, novedades: c.novedades.filter((_, j) => j !== i) }))}
              />
            ))}
            {contenido.novedades.length < LIMITES.novedades ? (
              <Button variant="secondary" onClick={() => cambiar((c) => ({ ...c, novedades: [...c.novedades, novedadVacia()] }))}>
                Agregar novedad
              </Button>
            ) : null}

            <section className="flex flex-col gap-3 rounded-lg border border-line bg-card p-4">
              <h2 className="text-[13px] font-bold text-ink">Botón final (opcional)</h2>
              <p className="text-xs text-muted">Sin completar, el botón dice «Abrir Trato» y lleva al inicio.</p>
              <div className="grid gap-3 md:grid-cols-2">
                <Campo
                  etiqueta="Texto del botón"
                  valor={contenido.boton?.texto ?? ""}
                  maximo={LIMITES.botonTexto}
                  onCambio={(texto) => cambiar((c) => ({ ...c, boton: { texto, url: c.boton?.url ?? "" } }))}
                />
                <Campo
                  etiqueta="Link del botón"
                  tipo="url"
                  valor={contenido.boton?.url ?? ""}
                  maximo={LIMITES.url}
                  onCambio={(url) => cambiar((c) => ({ ...c, boton: { texto: c.boton?.texto ?? "", url } }))}
                />
              </div>
            </section>
          </fieldset>
        </form>

        <section aria-label="Vista previa" className="flex flex-col gap-2 lg:sticky lg:top-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-[13px] font-bold text-ink">Vista previa</h2>
            <span className="text-xs text-muted">Así lo ve un cliente llamado como vos.</span>
          </div>
          {errorPrevia ? (
            <p role="alert" className="text-sm text-danger-text">
              {errorPrevia}
            </p>
          ) : null}
          <iframe
            title="Vista previa del email"
            srcDoc={previa}
            sandbox=""
            className="h-[70vh] min-h-[480px] w-full rounded-lg border border-line bg-white"
          />
        </section>
      </div>
    </div>
  );
}
