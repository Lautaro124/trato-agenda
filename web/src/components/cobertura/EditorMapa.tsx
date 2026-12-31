"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import {
  CABA,
  LARGO_MAX_NOMBRE_ZONA,
  MAX_VERTICES,
  MAX_ZONAS,
  RADIO_MAX_METROS,
  buscarDirecciones,
  claveDeLugar,
  type BarrioMapa,
  type DireccionEncontrada,
  type EstadoCobertura,
  type Lugar,
  type Punto,
  type Zona,
} from "@/lib/cobertura";
import {
  URL_MAPA_CALLES,
  cajaDe,
  cargarDetalle,
  estadoDeLocalidad,
  juntar,
  marcasDe,
  provinciaEn,
  type Caja,
  type DetalleProvincia,
  type EstadoMapa,
  type ProvinciaMapa,
} from "@/lib/mapa-argentina";
import { ErrorDeApi } from "@/lib/productos";
import { barrioEn, centroDe, dentroDeArgentina, descripcionDeForma, textoDistancia } from "@/lib/zonas-mapa";
import { DetalleLugares, type GrupoLugares } from "./DetalleLugares";
import { ESTADOS, IconoEstado, TONO } from "./estados";
import { MapaArgentina, type AreaMapa, type ModoMapa } from "./MapaArgentina";

const KMS = [1, 3, 5, 10, 25] as const;
const TITULO: Record<EstadoCobertura, string> = Object.fromEntries(ESTADOS.map((e) => [e.valor, e.titulo])) as Record<EstadoCobertura, string>;

type BorradorRadio = { centro: Punto; radioMetros: number; base: string | null };

/** Lo último que se marcó, para el ejemplo de «Así responde tu asistente». */
export type Prueba = { nombre: string; claves: string[] };

const campo =
  "min-h-11 min-w-0 flex-1 rounded-sm border border-line-strong bg-card px-3 text-[15px] text-ink outline-none focus:border-[var(--color-semantic-border-focus)]";

/**
 * El mapa con sus formas de marcar: lugares enteros de la provincia elegida
 * (partidos, localidades o barrios de la Ciudad), una zona dibujada esquina
 * por esquina o un radio desde tu base. Las zonas y los radios ganan sobre el
 * lugar donde están; el asistente pide la dirección cuando hace falta.
 */
export function EditorMapa({
  provincias,
  barrios,
  provinciaId,
  lugares,
  zonas,
  pincel,
  onProvincia,
  onLugares,
  onZonas,
  onPrueba,
}: Readonly<{
  provincias: readonly ProvinciaMapa[];
  barrios: readonly BarrioMapa[];
  provinciaId: string | null;
  lugares: readonly Lugar[];
  zonas: readonly Zona[];
  pincel: EstadoCobertura;
  onProvincia: (id: string | null) => void;
  onLugares: (lugares: Lugar[]) => void;
  onZonas: (zonas: Zona[]) => void;
  onPrueba: (prueba: Prueba) => void;
}>) {
  const [modo, setModo] = useState<ModoMapa>("lugares");
  const [dibujo, setDibujo] = useState<Punto[]>([]);
  const [radio, setRadio] = useState<BorradorRadio | null>(null);
  const [texto, setTexto] = useState("");
  const [buscando, setBuscando] = useState(false);
  const [problema, setProblema] = useState<string | null>(null);
  const [opciones, setOpciones] = useState<DireccionEncontrada[]>([]);
  const [resaltada, setResaltada] = useState<number | null>(null);
  const [detalle, setDetalle] = useState<{ id: string; datos: DetalleProvincia } | null>(null);
  const [errorDetalle, setErrorDetalle] = useState<string | null>(null);
  const [enfoque, setEnfoque] = useState<Caja | null>(null);
  const lleno = zonas.length >= MAX_ZONAS;
  const ciudad = provinciaId === CABA;
  const provincia = provincias.find((p) => p.id === provinciaId) ?? null;

  useEffect(() => {
    if (!provinciaId || provinciaId === CABA) return;
    let vigente = true;
    cargarDetalle(provinciaId)
      .then((datos) => {
        if (!vigente) return;
        setDetalle({ id: provinciaId, datos });
        setErrorDetalle(null);
      })
      .catch(() => vigente && setErrorDetalle(provinciaId));
    return () => {
      vigente = false;
    };
  }, [provinciaId]);

  const marcas = useMemo(() => marcasDe(lugares), [lugares]);
  const datos = detalle && detalle.id === provinciaId ? detalle.datos : null;

  // Lo que se ve y se marca de la provincia: barrios en la Ciudad, partidos y localidades en el resto.
  const { areas, localidades, grupos, nombres } = useMemo(() => {
    const nombres = new Map<string, string>();
    if (ciudad) {
      const ordenados = [...barrios].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
      for (const b of ordenados) nombres.set(b.id, b.nombre);
      return {
        areas: ordenados.map((b): AreaMapa => ({ id: b.id, nombre: b.nombre, geometry: { type: "MultiPolygon", coordinates: [b.anillos] } })),
        localidades: [],
        grupos: ordenados.map((b): GrupoLugares => ({ id: b.id, nombre: b.nombre, localidades: [] })),
        nombres,
      };
    }
    if (!datos) return { areas: [], localidades: [], grupos: [], nombres };
    const porPartido = new Map<string, Array<{ id: string; nombre: string }>>();
    for (const l of datos.localidades) {
      nombres.set(l.id, l.nombre);
      porPartido.set(l.partidoId, [...(porPartido.get(l.partidoId) ?? []), { id: l.id, nombre: l.nombre }]);
    }
    return {
      areas: datos.partidos,
      localidades: datos.localidades,
      grupos: datos.partidos.map((p): GrupoLugares => ({ id: p.id, nombre: p.nombre, localidades: porPartido.get(p.id) ?? [] })),
      nombres,
    };
  }, [ciudad, barrios, datos]);

  const estados = useMemo(() => {
    const localidad = new Map<string, EstadoMapa>();
    const grupo = new Map<string, EstadoMapa>();
    if (!provinciaId) return { localidad, grupo };
    for (const id of nombres.keys()) {
      const e = estadoDeLocalidad(marcas, provinciaId, id);
      if (e) localidad.set(id, e);
    }
    for (const g of grupos) {
      const ids = ciudad ? [g.id] : g.localidades.map((l) => l.id);
      const e = ids.length > 0 ? juntar(ids.map((id) => (localidad.get(id) as EstadoCobertura | undefined) ?? null)) : (marcas.provincia.get(provinciaId) ?? null);
      if (e) grupo.set(g.id, e);
    }
    return { localidad, grupo };
  }, [marcas, provinciaId, nombres, grupos, ciudad]);

  const estadoProvincias = useMemo(() => {
    // Entera si sólo está marcada la provincia; «parcial» si tiene lugares marcados adentro.
    const m = new Map<string, EstadoMapa>(marcas.provincia);
    for (const l of lugares) if (l.nivel !== "provincia") m.set(l.provinciaId, "parcial");
    return m;
  }, [lugares, marcas]);

  const cantidadPorProvincia = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of lugares) m.set(l.provinciaId, (m.get(l.provinciaId) ?? 0) + 1);
    return m;
  }, [lugares]);

  const etiqueta = (nombre: string) => `${nombre} (${provincia?.nombre ?? ""})`;

  /** Pone los lugares con el estado elegido o, si ya estaban todos así, los desmarca. */
  const alternar = (nuevos: Array<Pick<Lugar, "nivel" | "localidadId"> & { nombre: string }>, nombrePrueba: string) => {
    if (!provinciaId || nuevos.length === 0) return;
    const claves = nuevos.map((n) => claveDeLugar({ ...n, provinciaId, cp: null }));
    const actuales = new Map(lugares.map((l) => [claveDeLugar(l), l]));
    const todosIguales = claves.every((c) => actuales.get(c)?.estado === pincel);
    const resto = lugares.filter((l) => !claves.includes(claveDeLugar(l)));
    onLugares(
      todosIguales
        ? resto
        : [
            ...resto,
            ...nuevos.map((n) => ({
              nivel: n.nivel,
              provinciaId,
              localidadId: n.localidadId,
              cp: null,
              estado: pincel,
              etiqueta: n.nivel === "provincia" ? (provincia?.nombre ?? "") : etiqueta(n.nombre),
            })),
          ],
    );
    onPrueba({ nombre: nombrePrueba, claves });
  };

  const tocarLocalidad = (id: string) => {
    const nombre = nombres.get(id);
    if (nombre) alternar([{ nivel: "localidad", localidadId: id, nombre }], nombre);
  };
  const tocarGrupo = (id: string) => {
    if (ciudad) return tocarLocalidad(id);
    const g = grupos.find((x) => x.id === id);
    if (g) alternar(g.localidades.map((l) => ({ nivel: "localidad" as const, localidadId: l.id, nombre: l.nombre })), g.nombre);
  };
  const tocarProvincia = () => {
    if (provincia) alternar([{ nivel: "provincia", localidadId: null, nombre: provincia.nombre }], provincia.nombre);
  };

  const limpiar = () => {
    setDibujo([]);
    setRadio(null);
    setTexto("");
    setProblema(null);
    setOpciones([]);
  };
  const cambiarModo = (m: ModoMapa) => {
    limpiar();
    setModo(m);
  };

  // Escape cancela lo que estás dibujando.
  useEffect(() => {
    if (modo === "lugares") return;
    const alApretar = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setDibujo([]);
      setRadio(null);
      setModo("lugares");
    };
    window.addEventListener("keydown", alApretar);
    return () => window.removeEventListener("keydown", alApretar);
  }, [modo]);

  const agregarPunto = (p: Punto) => {
    setProblema(null);
    if (!dentroDeArgentina(p)) {
      setProblema("Ese punto queda fuera de Argentina.");
      return;
    }
    if (modo === "zona") {
      if (dibujo.length >= MAX_VERTICES) {
        setProblema(`Una zona puede tener hasta ${MAX_VERTICES} puntos.`);
        return;
      }
      setDibujo((d) => [...d, p]);
    } else if (modo === "radio") {
      // Tocar de nuevo mueve la base: el radio todavía no está fijo.
      setRadio((r) => ({ centro: p, radioMetros: r?.radioMetros ?? 3000, base: null }));
      setOpciones([]);
    }
  };

  const cerrarZona = () => {
    if (dibujo.length < 3) return;
    onZonas([
      ...zonas,
      { nombre: `Zona ${zonas.filter((z) => z.forma.tipo === "poligono").length + 1}`, estado: pincel, forma: { tipo: "poligono", puntos: dibujo }, base: null },
    ]);
    limpiar();
    setModo("lugares");
  };

  const fijarRadio = () => {
    if (!radio) return;
    onZonas([
      ...zonas,
      {
        nombre: `Radio de ${textoDistancia(radio.radioMetros)}`,
        estado: pincel,
        forma: { tipo: "radio", centro: radio.centro, radioMetros: radio.radioMetros },
        base: radio.base,
      },
    ]);
    limpiar();
    setModo("lugares");
  };

  const usarDireccion = (d: DireccionEncontrada, escrita: string) => {
    setOpciones([]);
    setTexto("");
    if (!dentroDeArgentina(d.punto)) {
      setProblema("Esa dirección queda fuera de Argentina. Probá con otra.");
      return;
    }
    if (modo === "zona") agregarPunto(d.punto);
    else setRadio((r) => ({ centro: d.punto, radioMetros: r?.radioMetros ?? 3000, base: escrita }));
  };

  const dondeBuscar = ciudad ? "la Ciudad" : (provincia?.nombre ?? "el país");
  const buscar = (e: FormEvent) => {
    e.preventDefault();
    const q = texto.trim();
    if (q.length < 3) {
      setProblema("Escribí la calle y la altura, o una esquina («Santa Fe y Scalabrini Ortiz»).");
      return;
    }
    setBuscando(true);
    setProblema(null);
    buscarDirecciones(q, provinciaId)
      .then((encontradas) => {
        if (encontradas.length === 0) setProblema(`No encontramos esa dirección en ${dondeBuscar}. Revisá la calle y la altura.`);
        else if (encontradas.length === 1) usarDireccion(encontradas[0], q);
        else setOpciones(encontradas);
      })
      .catch((err) => setProblema(err instanceof ErrorDeApi ? err.message : "No pudimos buscar la dirección."))
      .finally(() => setBuscando(false));
  };

  const lugarDe = (p: Punto): string | null => {
    const barrio = barrioEn(p, barrios);
    if (barrio) return barrio.nombre;
    return provinciaEn(p, provincias)?.nombre ?? null;
  };
  const lugarDeBase = radio ? (radio.base ?? (lugarDe(radio.centro) ? `un punto de ${lugarDe(radio.centro)}` : "el punto que tocaste")) : "";
  const kmActual = radio ? radio.radioMetros / 1000 : 3;
  const cambiarKm = (km: number) => setRadio((r) => (r ? { ...r, radioMetros: Math.round(km * 1000) } : r));

  const buscador = (etiquetaCampo: string, ejemplo: string, boton: string) => (
    <form onSubmit={buscar} className="flex flex-wrap items-center gap-2">
      <label htmlFor="direccion-mapa" className="sr-only">
        {etiquetaCampo}
      </label>
      <input
        id="direccion-mapa"
        type="text"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        maxLength={120}
        placeholder={ejemplo}
        autoComplete="off"
        className={campo}
      />
      <Button type="submit" variant="secondary" size="sm" disabled={buscando}>
        {buscando ? "Buscando…" : boton}
      </Button>
    </form>
  );

  const modos: ReadonlyArray<{ valor: ModoMapa; titulo: string }> = [
    { valor: "lugares", titulo: ciudad ? "Barrios enteros" : "Partidos y localidades" },
    { valor: "zona", titulo: "Dibujar una zona" },
    { valor: "radio", titulo: "Radio desde un punto" },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-[240px] flex-1 flex-col gap-1">
          <span className="text-[13px] font-semibold text-ink-secondary">Provincia</span>
          <select
            value={provinciaId ?? ""}
            onChange={(e) => {
              cambiarModo("lugares");
              onProvincia(e.target.value || null);
            }}
            className="min-h-11 cursor-pointer rounded-sm border border-line-strong bg-card px-3 text-[15px] text-ink"
          >
            <option value="">Todo el país: elegí una provincia</option>
            {provincias.map((p) => {
              const n = cantidadPorProvincia.get(p.id) ?? 0;
              return (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                  {n > 0 ? ` · ${n === 1 ? "1 marcado" : `${n} marcados`}` : ""}
                </option>
              );
            })}
          </select>
        </label>
        <div role="group" aria-label="Cómo marcar" className="inline-flex flex-wrap gap-1 rounded-md border border-line bg-sunken p-1">
          {modos.map((m) => (
            <button
              key={m.valor}
              type="button"
              aria-pressed={modo === m.valor}
              disabled={m.valor !== "lugares" && lleno}
              onClick={() => cambiarModo(m.valor)}
              className={cn(
                "min-h-10 cursor-pointer rounded-sm px-3 text-[14px] font-semibold disabled:cursor-not-allowed disabled:opacity-50",
                modo === m.valor ? "bg-card text-ink shadow-sm" : "text-ink-secondary hover:text-ink",
              )}
            >
              {m.titulo}
            </button>
          ))}
        </div>
      </div>

      <div aria-live="polite" className="flex flex-col gap-2.5">
        {modo === "lugares" && (
          <p className="text-[13px] text-ink-secondary">
            {provincia
              ? `Tocá ${ciudad ? "un barrio" : "un partido o una localidad"} en el mapa o en la lista para marcarlo con lo que elegiste arriba; tocalo de nuevo para desmarcarlo. Si necesitás una parte, dibujá una zona o poné un radio.`
              : "Tocá una provincia en el mapa o elegila en la lista para ver sus partidos y localidades."}
            {lleno && ` Llegaste al tope de ${MAX_ZONAS} zonas y radios.`}
          </p>
        )}

        {modo === "zona" && (
          <div className="flex flex-col gap-2.5 rounded-md border border-[var(--color-semantic-primary-default)] bg-primary-subtle p-3.5">
            <p className="text-[14px] leading-snug text-ink">
              Tocá el mapa en cada esquina de la zona; acercalo con <strong>+</strong> para ver las calles. Para cerrarla tocá el primer punto o «Cerrar
              zona». Se marca como <strong>«{TITULO[pincel]}»</strong>.
            </p>
            {buscador("Agregar una esquina por dirección", `O escribí una esquina de ${dondeBuscar}`, "Agregar esquina")}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold text-ink-secondary">{dibujo.length === 1 ? "1 punto" : `${dibujo.length} puntos`}</span>
              <span className="flex-1" />
              <Button variant="ghost" size="sm" onClick={() => setDibujo((d) => d.slice(0, -1))} disabled={dibujo.length === 0}>
                Deshacer
              </Button>
              <Button variant="ghost" size="sm" onClick={() => cambiarModo("lugares")}>
                Cancelar
              </Button>
              <Button size="sm" onClick={cerrarZona} disabled={dibujo.length < 3}>
                Cerrar zona
              </Button>
            </div>
          </div>
        )}

        {modo === "radio" && !radio && (
          <div className="flex flex-col gap-2.5 rounded-md border border-[var(--color-semantic-primary-default)] bg-primary-subtle p-3.5">
            <p className="text-[14px] leading-snug text-ink">
              <strong>Paso 1 de 2.</strong> Tocá el mapa donde está tu base, o escribila{provincia ? ` (la buscamos en ${dondeBuscar})` : ""}:
            </p>
            {buscador("Dirección de tu base", ciudad || !provincia ? "Ej.: Av. Cabildo 2000" : "Ej.: San Martín 1200, Rosario", "Ubicar")}
            <div className="flex justify-end">
              <Button variant="ghost" size="sm" onClick={() => cambiarModo("lugares")}>
                Cancelar
              </Button>
            </div>
          </div>
        )}

        {modo === "radio" && radio && (
          <div className="flex flex-col gap-3 rounded-md border border-[var(--color-semantic-primary-default)] bg-primary-subtle p-3.5">
            <p className="text-[14px] leading-snug text-ink">
              <strong>Paso 2 de 2.</strong> Base en {lugarDeBase}. ¿Hasta dónde llegás? Se marca como <strong>«{TITULO[pincel]}»</strong>.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {KMS.map((km) => (
                <button
                  key={km}
                  type="button"
                  aria-pressed={kmActual === km}
                  onClick={() => cambiarKm(km)}
                  className={cn(
                    "min-h-10 min-w-14 cursor-pointer rounded-full border px-3 text-[14px] font-semibold",
                    kmActual === km ? "border-ink-secondary bg-card text-ink shadow-sm" : "border-line bg-card/60 text-ink-secondary hover:bg-card",
                  )}
                >
                  {km} km
                </button>
              ))}
              <label className="flex min-w-[200px] flex-1 items-center gap-2 text-[13px] font-semibold text-ink-secondary">
                <span className="sr-only">Distancia</span>
                <input
                  type="range"
                  min={0.5}
                  max={RADIO_MAX_METROS / 1000}
                  step={0.5}
                  value={kmActual}
                  onChange={(e) => cambiarKm(Number(e.target.value))}
                  aria-valuetext={textoDistancia(radio.radioMetros)}
                  className="flex-1 accent-[var(--color-semantic-primary-default)]"
                />
                <span className="w-14 text-right text-ink">{textoDistancia(radio.radioMetros)}</span>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="flex-1 text-[12.5px] text-ink-secondary">¿No es ahí? Tocá otro punto del mapa para mover la base.</p>
              <Button variant="ghost" size="sm" onClick={() => cambiarModo("lugares")}>
                Cancelar
              </Button>
              <Button size="sm" onClick={fijarRadio}>
                Listo, dejarlo fijo
              </Button>
            </div>
          </div>
        )}

        {opciones.length > 0 && (
          <div className="flex flex-col gap-1.5 rounded-md border border-line bg-card p-3">
            <p className="text-[13px] font-semibold text-ink-secondary">Encontramos más de una. ¿Cuál es?</p>
            {opciones.map((o, i) => (
              <button
                key={i}
                type="button"
                onClick={() => usarDireccion(o, o.nomenclatura)}
                className="min-h-10 cursor-pointer rounded-sm px-2 text-left text-[14px] text-ink hover:bg-sunken"
              >
                {o.nomenclatura}
              </button>
            ))}
          </div>
        )}
        {problema && (
          <p role="alert" className="text-[13px] font-semibold text-danger-text">
            {problema}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <MapaArgentina
          provincias={provincias}
          provinciaId={provinciaId}
          areas={areas}
          localidades={localidades}
          estadoProvincia={estadoProvincias}
          estadoArea={estados.grupo}
          estadoLocalidad={estados.localidad}
          zonas={zonas}
          modo={modo}
          dibujo={dibujo}
          radio={radio}
          zonaResaltada={resaltada}
          enfoque={enfoque}
          onElegirProvincia={(id) => onProvincia(id)}
          onTocarArea={tocarGrupo}
          onTocarLocalidad={tocarLocalidad}
          onPunto={agregarPunto}
          onCerrarDibujo={cerrarZona}
        />
        <section aria-label={provincia ? `Lugares de ${provincia.nombre}` : "Provincias"} className="flex min-w-0 flex-col gap-3">
          {!provincia && (
            <ul aria-label="Provincias" className="flex max-h-[540px] flex-col gap-1 overflow-y-auto pr-1">
              {provincias.map((p) => {
                const n = cantidadPorProvincia.get(p.id) ?? 0;
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => onProvincia(p.id)}
                      className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-line bg-card px-3 text-left text-[14px] font-semibold text-ink hover:bg-sunken"
                    >
                      <span>{p.nombre}</span>
                      {n > 0 && <span className="text-[12.5px] font-normal text-ink-secondary">{n === 1 ? "1 marcado" : `${n} marcados`}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {provincia && !ciudad && !datos && (
            <p role={errorDetalle === provinciaId ? "alert" : undefined} className="rounded-md bg-sunken px-3 py-4 text-[14px] text-ink-secondary">
              {errorDetalle === provinciaId ? "No pudimos cargar los partidos. Elegí la provincia de nuevo." : `Cargando los partidos de ${provincia.nombre}…`}
            </p>
          )}
          {provincia && (ciudad || datos) && (
            <DetalleLugares
              provincia={provincia}
              sonBarrios={ciudad}
              grupos={grupos}
              estadoProvincia={marcas.provincia.get(provincia.id) ?? null}
              estadoGrupo={estados.grupo}
              estadoLocalidad={estados.localidad}
              pincel={pincel}
              onTocarProvincia={tocarProvincia}
              onTocarGrupo={tocarGrupo}
              onTocarLocalidad={tocarLocalidad}
              onAbrir={(id) => {
                const area = areas.find((a) => a.id === id);
                if (area) setEnfoque(cajaDe(area.geometry));
              }}
            />
          )}
          {provincia && (
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" size="sm" onClick={() => onProvincia(null)}>
                Ver todo el país
              </Button>
              {(cantidadPorProvincia.get(provincia.id) ?? 0) > 0 && (
                <Button variant="ghost" size="sm" onClick={() => onLugares(lugares.filter((l) => l.provinciaId !== provincia.id))}>
                  Desmarcar todo en {ciudad ? "la Ciudad" : provincia.nombre}
                </Button>
              )}
            </div>
          )}
        </section>
      </div>
      <p className="text-[12px] text-ink-secondary">
        Límites: Instituto Geográfico Nacional y Buenos Aires Data.{URL_MAPA_CALLES ? " Calles: © OpenStreetMap." : ""} Con Ctrl + la rueda del mouse
        acercás el mapa.
      </p>

      {zonas.length > 0 && (
        <section aria-labelledby="t-zonas" className="flex flex-col gap-2">
          <h3 id="t-zonas" className="text-[14px] font-bold text-ink-secondary">
            Tus zonas y radios
          </h3>
          <ul className="flex flex-col gap-2">
            {zonas.map((z, i) => (
              <li
                key={i}
                onMouseEnter={() => setResaltada(i)}
                onMouseLeave={() => setResaltada(null)}
                onFocus={() => setResaltada(i)}
                onBlur={() => setResaltada(null)}
                className="flex flex-wrap items-center gap-2.5 rounded-md border border-line bg-card px-3 py-2"
              >
                <span aria-hidden className={cn("grid size-7 flex-none place-items-center rounded-full border", TONO[z.estado], "no-underline")}>
                  <IconoEstado estado={z.estado} />
                </span>
                <div className="flex min-w-[180px] flex-1 flex-col">
                  <input
                    type="text"
                    aria-label={`Nombre de ${z.nombre}`}
                    value={z.nombre}
                    maxLength={LARGO_MAX_NOMBRE_ZONA}
                    onChange={(e) => onZonas(zonas.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)))}
                    className="min-h-8 rounded-sm border border-transparent bg-transparent px-1 text-[14px] font-bold text-ink outline-none hover:border-line focus:border-[var(--color-semantic-border-focus)]"
                  />
                  <span className="px-1 text-[12.5px] text-ink-secondary">{descripcionDeForma(z.forma, z.base, lugarDe(centroDe(z.forma)))}</span>
                </div>
                <select
                  aria-label={`Estado de ${z.nombre}`}
                  value={z.estado}
                  onChange={(e) => onZonas(zonas.map((x, j) => (j === i ? { ...x, estado: e.target.value as EstadoCobertura } : x)))}
                  className="min-h-9 cursor-pointer rounded-sm border border-line bg-card px-2 text-[13.5px] text-ink"
                >
                  {ESTADOS.map((e) => (
                    <option key={e.valor} value={e.valor}>
                      {e.titulo}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label={`Quitar ${z.nombre}`}
                  onClick={() => onZonas(zonas.filter((_, j) => j !== i))}
                  className="grid size-9 cursor-pointer place-items-center rounded-full text-ink-secondary hover:bg-sunken hover:text-ink"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden>
                    <path d="M18 6 6 18" />
                    <path d="m6 6 12 12" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
          <p className="text-[12.5px] text-ink-secondary">
            Una zona o un radio gana sobre el lugar donde está. Si un barrio o un partido tiene una zona con otra respuesta, el asistente le pide al
            cliente la calle y la altura.
          </p>
        </section>
      )}
    </div>
  );
}
