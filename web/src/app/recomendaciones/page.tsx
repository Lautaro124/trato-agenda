"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import type { ProductoElegible } from "@/components/preguntas/EditorPregunta";
import { SEGMENTO } from "@/components/preguntas/segmento";
import { EditorRecomendacion } from "@/components/recomendaciones/EditorRecomendacion";
import { ProbadorRecomendaciones } from "@/components/recomendaciones/ProbadorRecomendaciones";
import { SugerenciasAprendidas } from "@/components/recomendaciones/SugerenciasAprendidas";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { PaginadoLista, usePaginado } from "@/components/ui/PaginadoLista";
import { useAvisos } from "@/components/ui/Avisos";
import { tiene } from "@/lib/asistentes";
import { cn } from "@/lib/cn";
import { useMediaQuery } from "@/lib/pantalla";
import { obtenerPreguntas, type PreguntaPedido } from "@/lib/preguntas";
import { ErrorDeApi, listarProductos } from "@/lib/productos";
import {
  ETIQUETA_ACCION,
  LARGOS,
  MAX_RECOMENDACIONES,
  conPropiedades,
  guardarRecomendaciones,
  APRENDIZAJE_VACIO,
  obtenerAprendizaje,
  obtenerRecomendaciones,
  problemaDe,
  recomendacionNueva,
  type Aprendizaje,
  type ConfiguracionRecomendaciones,
  type Recomendacion,
} from "@/lib/recomendaciones";
import { useRequireSession } from "@/lib/session";

function Cargando() {
  return (
    <main className="grid min-h-dvh place-items-center bg-page p-6">
      <p className="text-sm text-muted">Cargando las recomendaciones…</p>
    </main>
  );
}

export default function RecomendacionesPage() {
  const { user, status } = useRequireSession();
  const router = useRouter();
  const esVentas = tiene(user, "ventas");

  // Una cuenta de agenda no tiene catálogo.
  useEffect(() => {
    if (status === "authenticated" && user && !esVentas) router.replace("/inicio");
  }, [status, user, esVentas, router]);

  if (status !== "authenticated" || !user || !esVentas) return <Cargando />;

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader active="recomendaciones" user={user} />
      <Recomendaciones />
    </div>
  );
}

/** Todo el catálogo activo, para vincular productos. */
async function todosLosProductos(): Promise<ProductoElegible[]> {
  const productos: ProductoElegible[] = [];
  for (let pagina = 1; pagina <= 50; pagina++) {
    const listado = await listarProductos({ pagina, tipo: "unico" });
    productos.push(...listado.productos.map((producto) => ({ id: producto.id, nombre: producto.nombre })));
    if (pagina * listado.porPagina >= listado.total || listado.productos.length === 0) break;
  }
  return productos;
}

/** Las filas de propiedades vacías no se guardan. */
function sinFilasVacias(configuracion: ConfiguracionRecomendaciones): ConfiguracionRecomendaciones {
  return {
    ...configuracion,
    propiedades: configuracion.propiedades
      .map((entrada) => ({ ...entrada, propiedades: entrada.propiedades.filter((p) => p.nombre.trim() || p.valor.trim()) }))
      .filter((entrada) => entrada.propiedades.length > 0),
  };
}

function cuandoDe(regla: Recomendacion, preguntas: PreguntaPedido[]): { etiqueta: string; detalle: string } {
  if (regla.disparador.tipo === "consulta") {
    return { etiqueta: "Consulta", detalle: regla.disparador.necesidad.trim() || "Sin describir" };
  }
  if (regla.disparador.tipo === "pregunta") {
    const { preguntaId, necesidad } = regla.disparador;
    const pregunta = preguntas.find((p) => p.id === preguntaId);
    if (!pregunta) return { etiqueta: "En una pregunta", detalle: "La pregunta ya no existe" };
    return { etiqueta: "En una pregunta", detalle: `«${pregunta.texto}» · ${necesidad.trim() || "Sin describir"}` };
  }
  const { preguntaId, opciones } = regla.disparador;
  const pregunta = preguntas.find((p) => p.id === preguntaId);
  if (!pregunta) return { etiqueta: "Paso del pedido", detalle: "La pregunta ya no existe" };
  const respuestas = pregunta.opciones.filter((o) => opciones.includes(o.id)).map((o) => o.texto);
  return { etiqueta: "Paso del pedido", detalle: `«${pregunta.texto}»${respuestas.length > 0 ? ` → ${respuestas.join(", ")}` : ""}` };
}

const SIN_COINCIDENCIA = [
  ["catalogo", "Responde con el catálogo, como siempre"],
  ["derivar", "Si no puede responder, te pasa la conversación"],
] as const;

function Recomendaciones() {
  const { avisar, confirmar } = useAvisos();
  const [configuracion, setConfiguracion] = useState<ConfiguracionRecomendaciones | null>(null);
  const [guardada, setGuardada] = useState("");
  const [preguntas, setPreguntas] = useState<PreguntaPedido[]>([]);
  const [productos, setProductos] = useState<ProductoElegible[]>([]);
  const [elegida, setElegida] = useState<string | null>(null);
  // En el celular se ve la lista o el editor de a uno.
  const [editandoEnCelular, setEditandoEnCelular] = useState(false);
  const guardarArriba = useMediaQuery("(min-width: 768px)");
  const [guardando, setGuardando] = useState(false);
  const paginado = usePaginado(configuracion?.recomendaciones.length ?? 0);
  const [error, setError] = useState<string | null>(null);
  const [aprendizaje, setAprendizaje] = useState<Aprendizaje>(APRENDIZAJE_VACIO);
  const [pestana, setPestana] = useState<"reglas" | "sugeridas">("reglas");

  useEffect(() => {
    let vigente = true;
    // Lo aprendido es un extra: si falla, la pantalla sigue andando sin las sugerencias.
    obtenerAprendizaje()
      .then((datos) => vigente && setAprendizaje(datos))
      .catch(() => undefined);
    Promise.all([obtenerRecomendaciones(), obtenerPreguntas(), todosLosProductos()])
      .then(([config, lista, catalogo]) => {
        if (!vigente) return;
        setConfiguracion(config);
        setGuardada(JSON.stringify(config));
        setPreguntas(lista);
        setProductos(catalogo);
        setElegida(config.recomendaciones[0]?.id ?? null);
      })
      .catch(() => vigente && setError("No pudimos cargar las recomendaciones. Probá de nuevo en un rato."));
    return () => {
      vigente = false;
    };
  }, []);

  const hayCambios = configuracion !== null && JSON.stringify(configuracion) !== guardada;

  // Avisa antes de cerrar la pestaña con cambios sin guardar.
  useEffect(() => {
    if (!hayCambios) return;
    const avisarAlSalir = (evento: BeforeUnloadEvent) => evento.preventDefault();
    window.addEventListener("beforeunload", avisarAlSalir);
    return () => window.removeEventListener("beforeunload", avisarAlSalir);
  }, [hayCambios]);

  const porId = useMemo(() => new Map(productos.map((producto) => [producto.id, producto])), [productos]);

  if (error) {
    return (
      <main className="w-full flex-1 px-4 py-8 md:px-6 xl:px-8">
        <p role="alert" className="rounded-md bg-danger-subtle px-4 py-3 text-danger-text">
          {error}
        </p>
      </main>
    );
  }
  if (configuracion === null) return <Cargando />;

  const reglas = configuracion.recomendaciones;
  const indice = reglas.findIndex((regla) => regla.id === elegida);
  const actual = indice >= 0 ? reglas[indice] : null;
  const cambiarReglas = (nuevas: Recomendacion[]) => setConfiguracion({ ...configuracion, recomendaciones: nuevas });

  const agregar = () => {
    if (reglas.length >= MAX_RECOMENDACIONES) {
      avisar(`Podés tener hasta ${MAX_RECOMENDACIONES} recomendaciones.`, "error");
      return;
    }
    const nueva = recomendacionNueva();
    cambiarReglas([...reglas, nueva]);
    setElegida(nueva.id);
    paginado.mostrar(reglas.length);
    setEditandoEnCelular(true);
  };

  const mover = (desde: number, delta: -1 | 1) => {
    const hasta = desde + delta;
    if (hasta < 0 || hasta >= reglas.length) return;
    const copia = [...reglas];
    [copia[desde], copia[hasta]] = [copia[hasta], copia[desde]];
    cambiarReglas(copia);
    paginado.mostrar(hasta);
  };

  const eliminar = async (regla: Recomendacion) => {
    const ok = await confirmar({
      titulo: "¿Eliminar la recomendación?",
      texto: "Se borra al guardar los cambios, en todos los productos donde se usa. Las propiedades cargadas se conservan.",
      confirmar: "Sí, eliminar",
      tono: "peligro",
    });
    if (!ok) return;
    const restantes = reglas.filter((otra) => otra.id !== regla.id);
    cambiarReglas(restantes);
    setElegida(restantes[Math.max(0, indice - 1)]?.id ?? null);
    paginado.mostrar(indice - 1);
    setEditandoEnCelular(false);
  };

  const guardar = async () => {
    const limpia = sinFilasVacias(configuracion);
    const problema = problemaDe(limpia, preguntas);
    if (problema) {
      avisar(problema, "error");
      return;
    }
    setGuardando(true);
    try {
      const guardadaAhora = await guardarRecomendaciones(limpia);
      setConfiguracion(guardadaAhora);
      setGuardada(JSON.stringify(guardadaAhora));
      avisar("Recomendaciones guardadas. Las activas ya las usa el asistente.", "exito");
    } catch (err) {
      avisar(err instanceof ErrorDeApi ? err.message : "No pudimos guardar las recomendaciones. Probá de nuevo.", "error");
    } finally {
      setGuardando(false);
    }
  };

  const crearDesde = (necesidad: string) => {
    if (reglas.length >= MAX_RECOMENDACIONES) {
      avisar(`Podés tener hasta ${MAX_RECOMENDACIONES} recomendaciones.`, "error");
      return;
    }
    const nueva = recomendacionNueva();
    nueva.disparador = { tipo: "consulta", necesidad: necesidad.slice(0, LARGOS.necesidad), ejemplos: [] };
    cambiarReglas([...reglas, nueva]);
    setElegida(nueva.id);
    paginado.mostrar(reglas.length);
    setPestana("reglas");
    setEditandoEnCelular(true);
  };

  const aprendidas = new Map(aprendizaje.aprendidas.map((aprendida) => [aprendida.reglaId, aprendida]));
  const sugerencias = (
    <SugerenciasAprendidas
      aprendizaje={aprendizaje}
      hayCambios={hayCambios}
      alCrear={crearDesde}
      alAceptar={(sugerenciaId, guardadaAhora, reglaId) => {
        setConfiguracion(guardadaAhora);
        setGuardada(JSON.stringify(guardadaAhora));
        setElegida(reglaId);
        paginado.mostrar(guardadaAhora.recomendaciones.findIndex((regla) => regla.id === reglaId));
        setPestana("reglas");
        setAprendizaje((actual) => {
          const sugerida = actual.sugeridas.find((s) => s.id === sugerenciaId);
          return {
            ...actual,
            sugeridas: actual.sugeridas.filter((s) => s.id !== sugerenciaId),
            aprendidas: [
              ...actual.aprendidas,
              { reglaId, estado: "aprendiendo", por: "dueno", chats: sugerida?.chats ?? 0, compras: sugerida?.compras ?? 0 },
            ],
          };
        });
      }}
      alCambiar={(nuevo) => {
        setAprendizaje(nuevo);
        // Si el autopiloto activó alguna, la lista de reglas cambió en el servidor.
        // Sólo se llega acá sin cambios sin guardar (el autopiloto no se prende con cambios pendientes).
        if (nuevo.aprendidas.length !== aprendizaje.aprendidas.length) {
          void obtenerRecomendaciones().then((config) => {
            setConfiguracion(config);
            setGuardada(JSON.stringify(config));
          });
        }
      }}
      alDescartar={(sugerenciaId) =>
        setAprendizaje((actual) => ({ ...actual, sugeridas: actual.sugeridas.filter((s) => s.id !== sugerenciaId) }))
      }
    />
  );

  const nuevasSugeridas = aprendizaje.sugeridas.length;
  const pestanas = [
    { id: "reglas", etiqueta: "Tus recomendaciones", corta: "Tuyas", contador: String(reglas.length), destacado: false },
    {
      id: "sugeridas",
      etiqueta: "Sugeridas por Trato",
      corta: "Sugeridas",
      contador: nuevasSugeridas > 0 ? `${nuevasSugeridas} ${nuevasSugeridas === 1 ? "nueva" : "nuevas"}` : null,
      destacado: nuevasSugeridas > 0,
    },
  ] as const;

  const estadoGuardado = (
    <span
      aria-live="polite"
      className={cn(
        "inline-flex items-center gap-1.5 text-[13.5px]",
        hayCambios ? "font-semibold text-warning-text" : "text-ink-secondary",
      )}
    >
      {hayCambios && <span aria-hidden="true" className="size-2 rounded-full bg-warning" />}
      {hayCambios ? "Cambios sin guardar" : "Todo guardado"}
    </span>
  );

  return (
    <main className="@container flex w-full flex-1 flex-col gap-5 px-4 pt-6 pb-28 md:px-6 md:pt-8 md:pb-16 xl:px-8">
      <div className={cn("flex flex-wrap items-end justify-between gap-4", editandoEnCelular && "max-md:hidden")}>
        <div className="flex max-w-[640px] flex-[1_1_360px] flex-col gap-1.5">
          <h1 className="font-display text-[30px] leading-tight font-extrabold text-ink">Recomendaciones</h1>
          <p className="text-[15px] leading-[1.5] text-ink-secondary">
            Enseñale al asistente qué ofrecer cuando un cliente cuenta lo que necesita. Se arman en tres pasos y las probás
            antes de activarlas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 max-md:w-full">
          {reglas.length > 0 && guardarArriba && estadoGuardado}
          <Button
            type="button"
            variant={reglas.length > 0 ? "secondary" : "primary"}
            onClick={agregar}
            className="max-md:w-full"
            icon={
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
            }
          >
            Nueva recomendación
          </Button>
          {guardarArriba && (reglas.length > 0 || hayCambios) && (
            <Button type="button" onClick={() => void guardar()} disabled={!hayCambios || guardando}>
              {guardando ? "Guardando…" : "Guardar cambios"}
            </Button>
          )}
        </div>
      </div>

      <div role="tablist" aria-label="Vistas de recomendaciones" className={cn("flex gap-1 border-b border-line", editandoEnCelular && "max-md:hidden")}>
        {pestanas.map((p) => {
          const elegidaPestana = pestana === p.id;
          return (
            <button
              key={p.id}
              id={`pestana-${p.id}`}
              type="button"
              role="tab"
              aria-selected={elegidaPestana}
              aria-controls={`panel-${p.id}`}
              onClick={() => setPestana(p.id)}
              className={cn(
                "-mb-px flex min-h-11 items-center gap-2 border-b-2 px-3.5 text-[15px] max-md:flex-1 max-md:justify-center max-md:px-2 max-md:text-[14px]",
                elegidaPestana ? "border-primary font-bold text-ink" : "border-transparent font-semibold text-ink-secondary hover:text-ink",
              )}
            >
              <span className="md:hidden">{p.corta}</span>
              <span className="max-md:hidden">{p.etiqueta}</span>
              {p.contador && (
                <span
                  className={cn(
                    "rounded-full px-2 py-px text-[12.5px] font-bold",
                    p.destacado ? "bg-primary text-primary-on" : "bg-sunken text-ink-secondary",
                  )}
                >
                  {p.contador}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {pestana === "sugeridas" ? (
        <div id="panel-sugeridas" role="tabpanel" aria-labelledby="pestana-sugeridas">
          {sugerencias}
        </div>
      ) : (
        <div id="panel-reglas" role="tabpanel" aria-labelledby="pestana-reglas" className="flex flex-col gap-5">
          {reglas.length === 0 ? (
            <section className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-line-strong bg-card p-6">
              <h2 className="font-display text-[17px] font-bold text-ink">Todavía no hay recomendaciones</h2>
              <p className="max-w-[560px] text-[14px] text-ink-secondary">
                Por ejemplo: cuando alguien dice «me cuesta despegar los soportes», recomendar tu filamento soluble y explicar
                por qué; o, en tus sillones, sugerir la tela antimanchas a quien tiene mascotas.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" onClick={agregar}>
                  Crear la primera
                </Button>
                {nuevasSugeridas > 0 && (
                  <Button type="button" variant="ghost" onClick={() => setPestana("sugeridas")}>
                    Ver las {nuevasSugeridas} sugeridas por Trato
                  </Button>
                )}
              </div>
            </section>
          ) : (
            <div className="grid items-start gap-5 @3xl:grid-cols-[minmax(240px,300px)_minmax(0,1fr)] @5xl:grid-cols-[250px_minmax(0,1fr)_280px] @6xl:grid-cols-[300px_minmax(0,1fr)_320px]">
              <div className={cn("flex min-w-0 flex-col gap-3 @3xl:sticky @3xl:top-4 @3xl:row-span-3 @5xl:row-span-1", editandoEnCelular && "max-md:hidden")}>
                <section aria-labelledby="orden" className="flex flex-col gap-2">
                  <div className="flex flex-col gap-0.5">
                    <h2 id="orden" className="font-display text-[15px] font-bold text-ink">
                      Por prioridad
                    </h2>
                    <p className="text-[13px] text-ink-secondary">Si coinciden varias, gana la de más arriba.</p>
                  </div>
                  <ol className="flex flex-col gap-2">
                    {reglas.slice(paginado.desde, paginado.hasta).map((regla, enPagina) => {
                      const posicion = paginado.desde + enPagina;
                      const seleccionada = regla.id === elegida;
                      const cuando = cuandoDe(regla, preguntas);
                      const aprendida = aprendidas.get(regla.id);
                      const origen =
                        aprendida?.por === "autopiloto"
                          ? "Activada por el autopiloto"
                          : aprendida?.estado === "aprendiendo"
                            ? "Suma ejemplos de tus chats"
                            : aprendida?.estado === "editada"
                              ? "Sugerida por Trato"
                              : null;
                      return (
                        <li
                          key={regla.id}
                          className={cn(
                            "flex items-stretch rounded-md border-2",
                            seleccionada ? "border-primary bg-primary-subtle" : "border-transparent bg-card shadow-sm",
                          )}
                        >
                          <button
                            type="button"
                            aria-pressed={seleccionada}
                            onClick={() => {
                              setElegida(regla.id);
                              setEditandoEnCelular(true);
                            }}
                            className="flex min-w-0 flex-1 flex-col gap-1 py-3 pr-2 pl-3.5 text-left"
                          >
                            <span className="flex items-start justify-between gap-2">
                              <span className="line-clamp-2 text-[15px] font-bold break-words text-ink">
                                <span className="text-ink-secondary">{posicion + 1}.</span>{" "}
                                {regla.nombre.trim() || "Recomendación sin nombre"}
                              </span>
                              <Badge tone={regla.activa ? "success" : "neutral"}>{regla.activa ? "Activa" : "Pausada"}</Badge>
                            </span>
                            <span title={cuando.detalle} className="line-clamp-1 text-[13px] leading-[1.45] text-ink-secondary">
                              {cuando.detalle} → {ETIQUETA_ACCION[regla.accion.tipo]}
                            </span>
                            {origen && (
                              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--color-semantic-info-text)]">
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                                  <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" />
                                </svg>
                                {origen}
                              </span>
                            )}
                          </button>
                          <span className="flex flex-col justify-center">
                            <button
                              type="button"
                              aria-label={`Subir la recomendación ${posicion + 1}`}
                              disabled={posicion === 0}
                              onClick={() => mover(posicion, -1)}
                              className="grid h-9 w-11 place-items-center rounded-sm text-ink-secondary hover:bg-sunken disabled:opacity-25"
                            >
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="m18 15-6-6-6 6" />
                              </svg>
                            </button>
                            <button
                              type="button"
                              aria-label={`Bajar la recomendación ${posicion + 1}`}
                              disabled={posicion === reglas.length - 1}
                              onClick={() => mover(posicion, 1)}
                              className="grid h-9 w-11 place-items-center rounded-sm text-ink-secondary hover:bg-sunken disabled:opacity-25"
                            >
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="m6 9 6 6 6-6" />
                              </svg>
                            </button>
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                  <PaginadoLista paginado={paginado} elegido={indice} etiqueta="Páginas de recomendaciones" />
                </section>

                {porId.size === 0 && (
                  <p className="text-[13.5px] text-ink-secondary">Todavía no tenés productos en el catálogo para vincular.</p>
                )}
              </div>

              {actual && (
                <div className={cn("flex min-w-0 flex-col gap-3 @3xl:col-start-2 @3xl:row-start-2 @5xl:row-start-1", !editandoEnCelular && "max-md:hidden")}>
                  <button
                    type="button"
                    onClick={() => setEditandoEnCelular(false)}
                    className="inline-flex min-h-11 items-center gap-1 self-start text-[14px] font-bold text-link md:hidden"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m15 18-6-6 6-6" />
                    </svg>
                    Recomendaciones ({reglas.length})
                  </button>
                  <EditorRecomendacion
                    key={actual.id}
                    regla={actual}
                    configuracion={configuracion}
                    preguntas={preguntas}
                    productos={productos}
                    onCambio={(cambiada) => cambiarReglas(reglas.map((otra) => (otra.id === cambiada.id ? cambiada : otra)))}
                    onPropiedades={(elemento, propiedades) => setConfiguracion(conPropiedades(configuracion, elemento, propiedades))}
                    onEliminar={() => void eliminar(actual)}
                  />
                </div>
              )}

              {/* Con lugar, una tercera columna; si no, «Si ninguna aplica» va arriba del editor y el probador abajo. */}
              <div className="contents @5xl:sticky @5xl:top-4 @5xl:col-start-3 @5xl:row-start-1 @5xl:flex @5xl:min-w-0 @5xl:flex-col @5xl:gap-4">
                <fieldset
                  className={cn(
                    "m-0 flex min-w-0 flex-col gap-3 rounded-lg border border-line bg-card p-4 @3xl:col-start-2 @3xl:row-start-1",
                    editandoEnCelular && "max-md:hidden",
                  )}
                >
                  <legend className="float-left w-full font-display text-[15px] font-bold text-ink">
                    Si ninguna aplica
                    <span className="block font-body text-[13px] font-normal text-ink-secondary">Vale para todas las recomendaciones.</span>
                  </legend>
                  <div className="grid gap-2 @3xl:grid-cols-2 @5xl:grid-cols-1">
                    {SIN_COINCIDENCIA.map(([valor, texto]) => (
                      <label key={valor} className={cn(SEGMENTO, "py-2")}>
                        <input
                          type="radio"
                          name="sin-coincidencia"
                          className="sr-only"
                          checked={configuracion.sinCoincidencia === valor}
                          onChange={() => setConfiguracion({ ...configuracion, sinCoincidencia: valor })}
                        />
                        {texto}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className={cn("min-w-0 @3xl:col-start-2 @3xl:row-start-3", !editandoEnCelular && "max-md:hidden")}>
                  <ProbadorRecomendaciones hayCambios={hayCambios} />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {(hayCambios || reglas.length > 0) && !guardarArriba && (
        <div className="sticky bottom-4 z-10 flex items-center justify-between gap-3 rounded-lg border border-line bg-card py-2.5 pr-2.5 pl-4 shadow-lg">
          {estadoGuardado}
          <Button type="button" onClick={() => void guardar()} disabled={!hayCambios || guardando}>
            {guardando ? "Guardando…" : "Guardar"}
          </Button>
        </div>
      )}
    </main>
  );
}
