"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import {
  LARGO_MAX_NOMBRE_ZONA,
  MAX_VERTICES,
  MAX_ZONAS,
  RADIO_MAX_METROS,
  buscarDirecciones,
  type BarrioMapa,
  type DireccionEncontrada,
  type EstadoCobertura,
  type Punto,
  type Zona,
} from "@/lib/cobertura";
import { ErrorDeApi } from "@/lib/productos";
import { barrioEn, descripcionDeForma, textoDistancia } from "@/lib/zonas-mapa";
import { ESTADOS, IconoEstado, TONO } from "./estados";
import { MapaCobertura, type ModoMapa } from "./MapaCobertura";

const KMS = [1, 2, 3, 5] as const;
const TITULO: Record<EstadoCobertura, string> = Object.fromEntries(ESTADOS.map((e) => [e.valor, e.titulo])) as Record<EstadoCobertura, string>;

type BorradorRadio = { centro: Punto; radioMetros: number; base: string | null };

const MODOS: ReadonlyArray<{ valor: ModoMapa; titulo: string }> = [
  { valor: "barrios", titulo: "Barrios enteros" },
  { valor: "zona", titulo: "Dibujar una zona" },
  { valor: "radio", titulo: "Radio desde un punto" },
];

const campo =
  "min-h-11 min-w-0 flex-1 rounded-sm border border-line-strong bg-card px-3 text-[15px] text-ink outline-none focus:border-[var(--color-semantic-border-focus)]";

/**
 * El mapa con sus tres formas de marcar: barrios enteros, una zona dibujada
 * esquina por esquina o un radio desde tu base. Las zonas y los radios ganan
 * sobre el barrio donde están; el asistente pide la dirección cuando hace falta.
 */
export function EditorMapa({
  barrios,
  estados,
  zonas,
  pincel,
  onTocarBarrio,
  onZonas,
}: Readonly<{
  barrios: readonly BarrioMapa[];
  estados: ReadonlyMap<string, EstadoCobertura>;
  zonas: readonly Zona[];
  pincel: EstadoCobertura;
  onTocarBarrio: (id: string, nombre: string) => void;
  onZonas: (zonas: Zona[]) => void;
}>) {
  const [modo, setModo] = useState<ModoMapa>("barrios");
  const [dibujo, setDibujo] = useState<Punto[]>([]);
  const [radio, setRadio] = useState<BorradorRadio | null>(null);
  const [texto, setTexto] = useState("");
  const [buscando, setBuscando] = useState(false);
  const [problema, setProblema] = useState<string | null>(null);
  const [opciones, setOpciones] = useState<DireccionEncontrada[]>([]);
  const [resaltada, setResaltada] = useState<number | null>(null);
  const lleno = zonas.length >= MAX_ZONAS;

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
    if (modo === "barrios") return;
    const alApretar = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setDibujo([]);
      setRadio(null);
      setModo("barrios");
    };
    window.addEventListener("keydown", alApretar);
    return () => window.removeEventListener("keydown", alApretar);
  }, [modo]);

  const agregarPunto = (p: Punto) => {
    setProblema(null);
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
    onZonas([...zonas, { nombre: `Zona ${zonas.filter((z) => z.forma.tipo === "poligono").length + 1}`, estado: pincel, forma: { tipo: "poligono", puntos: dibujo }, base: null }]);
    limpiar();
    setModo("barrios");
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
    setModo("barrios");
  };

  const usarDireccion = (d: DireccionEncontrada, escrita: string) => {
    setOpciones([]);
    setTexto("");
    if (!barrioEn(d.punto, barrios)) {
      setProblema("Esa dirección queda fuera de la Ciudad. Probá con otra.");
      return;
    }
    if (modo === "zona") agregarPunto(d.punto);
    else setRadio((r) => ({ centro: d.punto, radioMetros: r?.radioMetros ?? 3000, base: escrita }));
  };

  const buscar = (e: FormEvent) => {
    e.preventDefault();
    const q = texto.trim();
    if (q.length < 3) {
      setProblema("Escribí la calle y la altura, o una esquina («Santa Fe y Scalabrini Ortiz»).");
      return;
    }
    setBuscando(true);
    setProblema(null);
    buscarDirecciones(q)
      .then((encontradas) => {
        if (encontradas.length === 0) setProblema("No encontramos esa dirección en la Ciudad. Revisá la calle y la altura.");
        else if (encontradas.length === 1) usarDireccion(encontradas[0], q);
        else setOpciones(encontradas);
      })
      .catch((err) => setProblema(err instanceof ErrorDeApi ? err.message : "No pudimos buscar la dirección."))
      .finally(() => setBuscando(false));
  };

  const lugarDeBase = radio ? (radio.base ?? (barrioEn(radio.centro, barrios)?.nombre ? `un punto de ${barrioEn(radio.centro, barrios)!.nombre}` : "el punto que tocaste")) : "";
  const kmActual = radio ? radio.radioMetros / 1000 : 3;
  const cambiarKm = (km: number) => setRadio((r) => (r ? { ...r, radioMetros: Math.round(km * 1000) } : r));

  const buscador = (etiqueta: string, ejemplo: string, boton: string) => (
    <form onSubmit={buscar} className="flex flex-wrap items-center gap-2">
      <label htmlFor="direccion-mapa" className="sr-only">
        {etiqueta}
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

  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Cómo marcar" className="inline-flex flex-wrap gap-1 self-start rounded-md border border-line bg-sunken p-1">
        {MODOS.map((m) => (
          <button
            key={m.valor}
            type="button"
            aria-pressed={modo === m.valor}
            disabled={m.valor !== "barrios" && lleno}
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

      <div aria-live="polite" className="flex flex-col gap-2.5">
        {modo === "barrios" && (
          <p className="text-[13px] text-ink-secondary">
            Tocá un barrio para marcarlo con lo que elegiste arriba; tocalo de nuevo para desmarcarlo. Si necesitás una parte de un barrio,
            dibujá una zona o poné un radio.
            {lleno && ` Llegaste al tope de ${MAX_ZONAS} zonas y radios.`}
          </p>
        )}

        {modo === "zona" && (
          <div className="flex flex-col gap-2.5 rounded-md border border-[var(--color-semantic-primary-default)] bg-primary-subtle p-3.5">
            <p className="text-[14px] leading-snug text-ink">
              Tocá el mapa en cada esquina de la zona; acercalo con <strong>+</strong> para ser más preciso. Para cerrarla tocá el primer punto o{" "}
              «Cerrar zona». Se marca como <strong>«{TITULO[pincel]}»</strong>.
            </p>
            {buscador("Agregar una esquina por dirección", "O escribí una esquina: Santa Fe y Scalabrini Ortiz", "Agregar esquina")}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold text-ink-secondary">
                {dibujo.length === 1 ? "1 punto" : `${dibujo.length} puntos`}
              </span>
              <span className="flex-1" />
              <Button variant="ghost" size="sm" onClick={() => setDibujo((d) => d.slice(0, -1))} disabled={dibujo.length === 0}>
                Deshacer
              </Button>
              <Button variant="ghost" size="sm" onClick={() => cambiarModo("barrios")}>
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
              <strong>Paso 1 de 2.</strong> Tocá el mapa donde está tu base, o escribila:
            </p>
            {buscador("Dirección de tu base", "Ej.: Av. Cabildo 2000", "Ubicar")}
            <div className="flex justify-end">
              <Button variant="ghost" size="sm" onClick={() => cambiarModo("barrios")}>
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
              <Button variant="ghost" size="sm" onClick={() => cambiarModo("barrios")}>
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

      <MapaCobertura
        barrios={barrios}
        estados={estados}
        zonas={zonas}
        modo={modo}
        dibujo={dibujo}
        radio={radio}
        zonaResaltada={resaltada}
        onTocarBarrio={onTocarBarrio}
        onPunto={agregarPunto}
        onCerrarDibujo={cerrarZona}
      />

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
                  <span className="px-1 text-[12.5px] text-ink-secondary">{descripcionDeForma(z.forma, z.base, barrios)}</span>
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
            Una zona o un radio gana sobre el barrio donde está. Si un barrio tiene una zona con otra respuesta, el asistente le pide al cliente la
            calle y la altura.
          </p>
        </section>
      )}
    </div>
  );
}
