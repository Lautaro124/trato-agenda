"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { AppHeader } from "@/components/AppHeader";
import { EditorGrafico } from "@/components/rendimiento/panel/EditorGrafico";
import { Tarjeta, type ContextoPanel } from "@/components/rendimiento/panel/Tarjeta";
import { ErrorDeCarga } from "@/components/rendimiento/ErrorDeCarga";
import { ResumenRetencion } from "@/components/rendimiento/ResumenRetencion";
import { Button } from "@/components/ui/Button";
import { chip } from "@/components/ui/chip";
import { tiene, usaRendimiento } from "@/lib/asistentes";
import { cn } from "@/lib/cn";
import { soloLectura } from "@/lib/equipo";
import {
  esDeSoporte,
  guardarPanel,
  MAX_NOMBRE_VISTA,
  MAX_TARJETAS,
  MAX_VISTAS,
  nuevoId,
  obtenerPanel,
  panelDeFabrica,
  tarjetasIniciales,
  tieneVistaDeSoporte,
  vistaDeSoporte,
  type Alcance,
  type CompararPanel,
  type Panel,
  type Tarjeta as TipoTarjeta,
  type Vista,
} from "@/lib/panel-rendimiento";
import { diaLegible, ERROR_DE_CARGA, horaLegible, ZONAS, type FiltroZona, type Performance } from "@/lib/performance";
import { ErrorDeApi, MONEDAS, type Moneda } from "@/lib/productos";
import { vendeServicios } from "@/lib/rubro";
import { useRequireSession, type Usuario } from "@/lib/session";
import { useTutorial } from "@/lib/tutorial";
import { reintentarPerformance, usePerformance } from "@/lib/usePerformance";
import { claveDia, rangoDePeriodo, type Periodo } from "@/lib/ventas";

const PERIODOS: Array<{ valor: Periodo; etiqueta: string }> = [
  { valor: "hoy", etiqueta: "En vivo · hoy" },
  { valor: "7", etiqueta: "7 días" },
  { valor: "30", etiqueta: "30 días" },
  { valor: "mes", etiqueta: "Este mes" },
  { valor: "personalizado", etiqueta: "Elegir fechas" },
];

const COMPARAR: Array<{ valor: CompararPanel; etiqueta: string }> = [
  { valor: "nada", etiqueta: "Sin comparar" },
  { valor: "anterior", etiqueta: "Período anterior" },
  { valor: "anio", etiqueta: "Año pasado" },
];

const FECHA =
  "rounded-md border border-line bg-card px-2.5 py-1.5 text-[13.5px] text-ink outline-none focus:border-[var(--color-semantic-border-focus)]";
const SEGMENTO = "cursor-pointer rounded-sm px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap";

function Cargando() {
  return (
    <main className="grid min-h-dvh place-items-center bg-page p-6">
      <p className="text-sm text-muted">Cargando el rendimiento…</p>
    </main>
  );
}

export default function RendimientoPage() {
  const { user, status } = useRequireSession();
  const router = useRouter();
  const tieneRendimiento = usaRendimiento(user);

  // Es de los productos y de los tickets: una cuenta de agenda sola vuelve a su pantalla.
  useEffect(() => {
    if (status === "authenticated" && user && !tieneRendimiento) router.replace("/inicio");
  }, [status, user, tieneRendimiento, router]);

  if (status !== "authenticated" || !user || !tieneRendimiento) return <Cargando />;

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader active="rendimiento" user={user} />
      <Rendimiento user={user} />
    </div>
  );
}

/** Lo que dice si el período tiene datos a medias o ninguno: el registro arranca con el primer chat. */
function AvisoDeDatos({ performance }: Readonly<{ performance: Performance }>) {
  if (performance.datos === "completos") return null;
  const desde = performance.registroDesde ? diaLegible(performance.registroDesde) : null;
  const texto =
    performance.datos === "sin_datos"
      ? desde
        ? `Este período es anterior al ${desde}, cuando empezamos a medir: no hay datos.`
        : "Todavía no hay datos: empezamos a medir con el próximo chat de un cliente."
      : `Empezamos a medir el ${desde}: lo de antes de ese día no está contado.`;
  return <p className="rounded-md border border-line bg-sunken px-3 py-2 text-[13.5px] text-ink-secondary">{texto}</p>;
}

/** Mueve un elemento de una lista a otra posición. */
function mover<T>(lista: T[], desde: number, hasta: number): T[] {
  const copia = [...lista];
  const [elemento] = copia.splice(desde, 1);
  copia.splice(hasta, 0, elemento);
  return copia;
}

function Rendimiento({ user }: Readonly<{ user: Usuario }>) {
  useTutorial("rendimiento");
  const puedeEditar = !soloLectura(user, "rendimiento");
  const vende = tiene(user, "ventas");
  const soporte = tiene(user, "soporte");
  const alcance: Alcance = { vende, soporte };
  const [hoy] = useState(() => claveDia(new Date()));
  const [periodo, setPeriodo] = useState<Periodo>("30");
  const [fechas, setFechas] = useState({ desde: "", hasta: "" });
  const [comparar, setComparar] = useState<CompararPanel>("anterior");
  const [moneda, setMoneda] = useState<Moneda>("ARS");
  // Una zona acota todo lo demás (conversión, etapas y productos): así se cruza producto con zona.
  const [zona, setZona] = useState<FiltroZona | "">("");

  const [panel, setPanel] = useState<Panel | null>(null);
  const [avisoPanel, setAvisoPanel] = useState<string | null>(null);
  // En modo edición se trabaja sobre una copia de la vista: se guarda o se descarta entera.
  const [borrador, setBorrador] = useState<Vista | null>(null);
  const [editor, setEditor] = useState<{ inicial: TipoTarjeta | null } | null>(null);
  const [confirmarBorrado, setConfirmarBorrado] = useState(false);
  const arrastrada = useRef<string | null>(null);
  const focoPrevio = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let cancelado = false;
    obtenerPanel()
      .then((guardado) => !cancelado && setPanel(guardado ?? panelDeFabrica({ vende, soporte })))
      .catch(() => {
        if (cancelado) return;
        setPanel(panelDeFabrica({ vende, soporte }));
        setAvisoPanel("No pudimos cargar tu panel guardado: te mostramos el de fábrica.");
      });
    return () => {
      cancelado = true;
    };
  }, [vende, soporte]);

  const rango = periodo === "personalizado" ? fechas : rangoDePeriodo(periodo);
  let problemaDeRango: string | null = null;
  if (!rango.desde || !rango.hasta) problemaDeRango = "Elegí las dos fechas.";
  else if (rango.desde > rango.hasta) problemaDeRango = "La fecha de inicio es posterior a la de fin.";
  const contexto: ContextoPanel = { rango, comparar, zona, moneda };
  // La respuesta del período del panel: avisa la cobertura y la hora de la última actualización.
  const general = usePerformance(problemaDeRango ? null : { ...rango, moneda, zona });
  const enVivo = !problemaDeRango && rango.hasta >= hoy;

  const vista = panel ? (panel.vistas.find((v) => v.id === panel.activa) ?? panel.vistas[0]) : null;
  const tarjetas = borrador?.tarjetas ?? vista?.tarjetas ?? [];

  const persistir = (nuevo: Panel) => {
    setPanel(nuevo);
    if (!puedeEditar) return;
    setAvisoPanel(null);
    guardarPanel(nuevo).catch((err: unknown) =>
      setAvisoPanel(err instanceof ErrorDeApi ? err.message : "No pudimos guardar tu panel. Probá de nuevo."),
    );
  };

  const reemplazarVista = (nueva: Vista): Panel | null =>
    panel ? { ...panel, vistas: panel.vistas.map((v) => (v.id === nueva.id ? nueva : v)) } : null;

  const empezarEdicion = () => {
    if (!vista) return;
    setBorrador({ ...vista, tarjetas: [...vista.tarjetas] });
    setConfirmarBorrado(false);
  };

  const guardarEdicion = () => {
    if (!borrador) return;
    const nombre = borrador.nombre.trim() || "Mi panel";
    const nuevo = reemplazarVista({ ...borrador, nombre });
    if (nuevo) persistir(nuevo);
    setBorrador(null);
  };

  const nuevaVista = () => {
    if (!panel || panel.vistas.length >= MAX_VISTAS) return;
    const nueva: Vista = { id: nuevoId("v"), nombre: `Vista ${panel.vistas.length + 1}`, tarjetas: tarjetasIniciales(alcance) };
    persistir({ activa: nueva.id, vistas: [...panel.vistas, nueva] });
    setBorrador({ ...nueva });
  };

  const sumarSoporte = () => {
    if (!panel) return;
    // Con otro id: la cuenta pudo haber vaciado la vista de Soporte de fábrica.
    const nueva: Vista = { ...vistaDeSoporte(vende), id: nuevoId("v") };
    persistir({ activa: nueva.id, vistas: [...panel.vistas, nueva] });
  };

  const borrarVista = () => {
    if (!panel || !vista || panel.vistas.length <= 1) return;
    const vistas = panel.vistas.filter((v) => v.id !== vista.id);
    persistir({ activa: vistas[0].id, vistas });
    setBorrador(null);
    setConfirmarBorrado(false);
  };

  const abrirEditor = (inicial: TipoTarjeta | null) => {
    focoPrevio.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setEditor({ inicial });
  };
  const cerrarEditor = () => {
    setEditor(null);
    requestAnimationFrame(() => focoPrevio.current?.isConnected && focoPrevio.current.focus());
  };

  const guardarTarjeta = (t: TipoTarjeta) => {
    if (!vista) return;
    const base = borrador ?? vista;
    const existe = base.tarjetas.some((x) => x.id === t.id);
    const actualizada = { ...base, tarjetas: existe ? base.tarjetas.map((x) => (x.id === t.id ? t : x)) : [...base.tarjetas, t] };
    if (borrador) {
      setBorrador(actualizada);
    } else {
      // Fuera del modo edición, agregar o cambiar un gráfico se guarda enseguida.
      const nuevo = reemplazarVista(actualizada);
      if (nuevo) persistir(nuevo);
    }
    cerrarEditor();
  };

  const edicionDe = (t: TipoTarjeta, i: number) => {
    if (!borrador) return null;
    return {
      primera: i === 0,
      ultima: i === borrador.tarjetas.length - 1,
      onMover: (paso: -1 | 1) => setBorrador({ ...borrador, tarjetas: mover(borrador.tarjetas, i, i + paso) }),
      onEditar: () => abrirEditor(t),
      onQuitar: () => setBorrador({ ...borrador, tarjetas: borrador.tarjetas.filter((x) => x.id !== t.id) }),
      onArrastrar: (e: DragEvent<HTMLElement>) => {
        arrastrada.current = t.id;
        e.dataTransfer.effectAllowed = "move";
      },
      onSoltar: (e: DragEvent<HTMLElement>) => {
        e.preventDefault();
        const desde = borrador.tarjetas.findIndex((x) => x.id === arrastrada.current);
        arrastrada.current = null;
        if (desde >= 0 && desde !== i) setBorrador({ ...borrador, tarjetas: mover(borrador.tarjetas, desde, i) });
      },
    };
  };

  const elegirPeriodo = (valor: Periodo) => {
    // Al pasar a "Elegir fechas" se arranca del rango que se estaba viendo.
    if (valor === "personalizado" && periodo !== "personalizado" && !fechas.desde) setFechas(rangoDePeriodo(periodo));
    setPeriodo(valor);
  };

  const lleno = tarjetas.length >= MAX_TARJETAS;

  return (
    <main className="flex-1 bg-page px-4 pt-6 pb-10 md:px-6">
      <div className="mx-auto flex max-w-[1240px] flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <h1 className="font-display text-[27px] leading-[1.15] font-bold tracking-[-0.025em] text-ink">Rendimiento</h1>
            <p className="text-sm leading-[1.6] text-ink-secondary">Armá tu panel: elegí qué datos ver, con qué gráfico y contra qué período.</p>
            {enVivo && general.recibida && (
              <p className="flex items-center gap-2 text-[13px] text-ink-secondary">
                <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-success motion-reduce:animate-none" />
                En vivo · actualizado {horaLegible(general.recibida)}
              </p>
            )}
          </div>
          <div data-tutorial="editar-panel" className="flex flex-wrap items-center gap-2">
            {panel && !borrador && (
              <label className="flex items-center gap-2 text-[13px] text-ink-secondary">
                Vista{" "}
                <select
                  value={vista?.id}
                  onChange={(e) => persistir({ ...panel, activa: e.target.value })}
                  className="rounded-md border border-line-strong bg-card px-3 py-2 text-[14px] font-semibold text-ink"
                >
                  {panel.vistas.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.nombre}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {puedeEditar && panel && !borrador && (
              <>
                {panel.vistas.length < MAX_VISTAS && (
                  <Button variant="ghost" size="sm" onClick={nuevaVista}>
                    Nueva vista
                  </Button>
                )}
                <Button variant="secondary" onClick={empezarEdicion}>
                  Editar panel
                </Button>
                <Button onClick={() => abrirEditor(null)} disabled={lleno}>
                  Agregar gráfico
                </Button>
              </>
            )}
            {borrador && (
              <>
                <Button variant="secondary" onClick={() => setBorrador(null)}>
                  Cancelar
                </Button>
                <Button onClick={() => abrirEditor(null)} variant="secondary" disabled={lleno}>
                  Agregar gráfico
                </Button>
                <Button onClick={guardarEdicion}>
                  Guardar diseño
                </Button>
              </>
            )}
          </div>
        </div>

        {avisoPanel && <p className="rounded-md border border-line bg-warning-subtle px-3 py-2 text-[13.5px] text-warning-text">{avisoPanel}</p>}

        {soporte && puedeEditar && panel && !borrador && panel.vistas.length < MAX_VISTAS && !tieneVistaDeSoporte(panel) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-card px-4 py-3 text-[14px] text-ink">
            <p>Ya podés ver tus tickets: qué problemas se repiten, con qué productos y cuánto tardás en resolverlos.</p>
            <Button variant="secondary" size="sm" onClick={sumarSoporte}>
              Sumar vista de Soporte
            </Button>
          </div>
        )}

        {borrador && (
          <div className="flex flex-col gap-3 rounded-md bg-[var(--color-semantic-info-subtle)] px-4 py-3 text-[14px] text-[var(--color-semantic-info-text)]">
            <p>
              Arrastrá las tarjetas o usá las flechas para ordenarlas, y tocá <strong>Cambiar</strong> para elegir otro dato, gráfico o tamaño.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 font-semibold">
                Nombre de la vista{" "}
                <input
                  value={borrador.nombre}
                  maxLength={MAX_NOMBRE_VISTA}
                  onChange={(e) => setBorrador({ ...borrador, nombre: e.target.value })}
                  className="rounded-md border border-line-strong bg-card px-2.5 py-1.5 text-[13.5px] font-normal text-ink"
                />
              </label>
              {panel && panel.vistas.length > 1 &&
                (confirmarBorrado ? (
                  <span className="flex items-center gap-2">
                    <span>¿Borrar esta vista? No se puede deshacer.</span>
                    <Button size="sm" variant="danger" onClick={borrarVista}>
                      Sí, borrar
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setConfirmarBorrado(false)}>
                      No
                    </Button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmarBorrado(true)}
                    className="cursor-pointer rounded-md px-3 py-1.5 text-[13px] font-semibold text-danger-text hover:bg-danger-subtle"
                  >
                    Borrar vista
                  </button>
                ))}
            </div>
          </div>
        )}

        <div
          data-tutorial="filtros-rendimiento"
          className="flex flex-col gap-3 rounded-lg border border-line bg-card p-3 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between"
        >
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Período" className="flex flex-wrap gap-1.5">
              {PERIODOS.map(({ valor, etiqueta }) => (
                <button key={valor} type="button" aria-pressed={periodo === valor} onClick={() => elegirPeriodo(valor)} className={cn(chip(periodo === valor), "flex items-center gap-1.5")}>
                  {valor === "hoy" && <span aria-hidden="true" className="size-[7px] rounded-full bg-success" />}
                  {etiqueta}
                </button>
              ))}
            </div>
            {periodo === "personalizado" && (
              <div className="flex items-center gap-1.5 text-[13px] text-ink-secondary">
                <input
                  type="date"
                  aria-label="Desde"
                  value={fechas.desde}
                  max={fechas.hasta || hoy}
                  onChange={(e) => setFechas((actual) => ({ ...actual, desde: e.target.value }))}
                  className={FECHA}
                />
                <span aria-hidden="true">a</span>
                <input
                  type="date"
                  aria-label="Hasta"
                  value={fechas.hasta}
                  min={fechas.desde || undefined}
                  max={hoy}
                  onChange={(e) => setFechas((actual) => ({ ...actual, hasta: e.target.value }))}
                  className={FECHA}
                />
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div role="radiogroup" aria-label="Comparar con" className="flex w-fit flex-wrap gap-0.5 rounded-md bg-sunken p-[3px]">
              {COMPARAR.map(({ valor, etiqueta }) => (
                <label key={valor} className={cn(SEGMENTO, comparar === valor ? "bg-card text-ink shadow-sm" : "text-ink-secondary")}>
                  <input type="radio" name="comparar-rendimiento" value={valor} checked={comparar === valor} onChange={() => setComparar(valor)} className="sr-only" />
                  {etiqueta}
                </label>
              ))}
            </div>
            {/* La zona y la moneda son de los chats de ventas. */}
            {vende && (
              <>
                <select
                  value={zona}
                  onChange={(e) => setZona(e.target.value as FiltroZona | "")}
                  aria-label="Zona"
                  className="rounded-md border border-line bg-card px-3 py-2 text-[13.5px] text-ink"
                >
                  <option value="">Todas las zonas</option>
                  {(Object.keys(ZONAS) as Array<keyof typeof ZONAS>).map((clave) => (
                    <option key={clave} value={clave}>
                      {ZONAS[clave]}
                    </option>
                  ))}
                  <option value="sin_zona">Sin zona</option>
                </select>
                <div role="radiogroup" aria-label="Moneda de los pedidos" className="flex w-fit gap-1 rounded-md border border-line bg-sunken p-1">
                  {MONEDAS.map((opcion) => (
                    <label key={opcion} className={cn(SEGMENTO, moneda === opcion ? "bg-card text-ink shadow-sm" : "text-ink-secondary")}>
                      <input type="radio" name="moneda-rendimiento" value={opcion} checked={moneda === opcion} onChange={() => setMoneda(opcion)} className="sr-only" />
                      {opcion === "USD" ? "En dólares" : "En pesos"}
                    </label>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        {problemaDeRango && <p className="text-sm text-ink-secondary">{problemaDeRango}</p>}
        {!problemaDeRango && general.error && (
          <ErrorDeCarga detalle={general.error === ERROR_DE_CARGA ? undefined : general.error} onReintentar={reintentarPerformance} />
        )}
        {!problemaDeRango && !general.error && !panel && <p className="py-10 text-center text-sm text-muted">Cargando tu panel…</p>}
        {!problemaDeRango && !general.error && panel && (
          <>
            {/* Con tickets a la vista confunde: habla sólo de los chats, y cada tarjeta avisa lo suyo. */}
            {general.datos && !tarjetas.some((t) => esDeSoporte(t.dato)) && <AvisoDeDatos performance={general.datos} />}
            {zona && (
              <p className="rounded-md border border-line bg-sunken px-3 py-2 text-[13.5px] text-ink">
                Estás viendo sólo los chats de <strong>{zona === "sin_zona" ? "zona desconocida" : ZONAS[zona]}</strong>.{" "}
                <button type="button" onClick={() => setZona("")} className="cursor-pointer font-semibold text-primary underline-offset-2 hover:underline">
                  Ver todas las zonas
                </button>
              </p>
            )}
            <div className="grid grid-flow-row-dense grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[repeat(6,minmax(0,1fr))] xl:grid-cols-[repeat(12,minmax(0,1fr))]">
              {tarjetas.map((t, i) => (
                <Tarjeta key={t.id} tarjeta={t} contexto={contexto} edicion={edicionDe(t, i)} />
              ))}
              {tarjetas.length === 0 && (
                <p className="col-span-full rounded-lg border border-dashed border-line-strong bg-card px-4 py-10 text-center text-sm text-ink-secondary">
                  Esta vista no tiene gráficos.{puedeEditar && " Tocá «Agregar gráfico» para sumar el primero."}
                </p>
              )}
              {borrador && !lleno && (
                <button
                  type="button"
                  onClick={() => abrirEditor(null)}
                  className="col-span-1 flex min-h-52 cursor-pointer flex-col items-center justify-center gap-2.5 rounded-lg border-2 border-dashed border-line-strong bg-card text-[15px] font-bold text-ink-secondary hover:bg-sunken md:col-span-3 xl:col-span-4"
                >
                  <span aria-hidden="true" className="grid size-11 place-items-center rounded-full bg-primary-subtle text-primary">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                  </span>{" "}
                  Agregar gráfico{" "}
                  <span className="text-[13px] font-medium">Envíos, etapas, productos, zonas…</span>
                </button>
              )}
            </div>
          </>
        )}
        {/* Las suscripciones son de las cuentas de servicios: ahí se ve cómo les fue a las rebajas para retener. */}
        {vende && vendeServicios(user) && <ResumenRetencion />}
      </div>
      {editor && <EditorGrafico inicial={editor.inicial} alcance={alcance} contexto={contexto} onGuardar={guardarTarjeta} onCerrar={cerrarEditor} />}
    </main>
  );
}
