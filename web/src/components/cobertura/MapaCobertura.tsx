"use client";

import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { BarrioMapa, EstadoCobertura, Punto, Zona } from "@/lib/cobertura";
import { anclaDe, barrioEn, caminoDeAnillos, proyeccionDe, type Proyeccion } from "@/lib/zonas-mapa";
import { CORTO } from "./estados";

export type ModoMapa = "barrios" | "zona" | "radio";

/** Cómo se pinta cada estado en el mapa. Además del color, «No llego» va rayado y «Próximamente» punteado. */
const PINTURA: Record<EstadoCobertura, { relleno: string; borde: string; texto: string; guiones?: string }> = {
  atiende: { relleno: "var(--color-primitive-green-600)", borde: "var(--color-primitive-green-800)", texto: "#fff" },
  proximamente: {
    relleno: "var(--color-semantic-warning-subtle)",
    borde: "var(--color-primitive-amber-500)",
    texto: "var(--color-semantic-warning-text)",
    guiones: "5 3",
  },
  no_llega: { relleno: "url(#rayado-no-llega)", borde: "var(--color-primitive-neutral-700)", texto: "var(--color-primitive-neutral-800)" },
};
const ZONA: Record<EstadoCobertura, { relleno: string; opacidad: number }> = {
  atiende: { relleno: "var(--color-primitive-green-500)", opacidad: 0.55 },
  proximamente: { relleno: "var(--color-primitive-amber-500)", opacidad: 0.35 },
  no_llega: { relleno: "url(#rayado-zona)", opacidad: 1 },
};

const ESCALA_MAX = 8;
/** Píxeles que tiene que moverse el dedo para que sea arrastrar y no tocar. */
const UMBRAL_ARRASTRE = 6;
/** A cuántos píxeles del primer punto un toque cierra la zona. */
const RADIO_CIERRE = 14;

type Vista = { escala: number; cx: number; cy: number };

/**
 * El mapa de la Ciudad con la forma real de los barrios. Según el modo, un
 * toque marca el barrio, agrega una esquina a la zona que estás dibujando o
 * pone la base de un radio. Se acerca con los botones y se mueve arrastrando.
 */
export function MapaCobertura({
  barrios,
  estados,
  zonas,
  modo,
  dibujo,
  radio,
  zonaResaltada,
  onTocarBarrio,
  onPunto,
  onCerrarDibujo,
}: Readonly<{
  barrios: readonly BarrioMapa[];
  estados: ReadonlyMap<string, EstadoCobertura>;
  zonas: readonly Zona[];
  modo: ModoMapa;
  dibujo: readonly Punto[];
  radio: { centro: Punto; radioMetros: number } | null;
  zonaResaltada: number | null;
  onTocarBarrio: (id: string, nombre: string) => void;
  onPunto: (p: Punto) => void;
  onCerrarDibujo: () => void;
}>) {
  const proy = useMemo(() => proyeccionDe(barrios), [barrios]);
  const dibujados = useMemo(
    () =>
      barrios.map((b) => ({
        barrio: b,
        camino: caminoDeAnillos(b.anillos, proy),
        ancla: proy.aPlano(anclaDe(b)),
      })),
    [barrios, proy],
  );
  const inicial: Vista = { escala: 1, cx: proy.ancho / 2, cy: proy.alto / 2 };
  const [vista, setVista] = useState<Vista>(inicial);
  const svg = useRef<SVGSVGElement>(null);
  const arrastre = useRef<{ x: number; y: number; cx: number; cy: number; movio: boolean } | null>(null);

  const anchoVisto = proy.ancho / vista.escala;
  const altoVisto = proy.alto / vista.escala;
  const viewBox = [vista.cx - anchoVisto / 2, vista.cy - altoVisto / 2, anchoVisto, altoVisto].map((n) => n.toFixed(2)).join(" ");

  const acotar = (v: Vista): Vista => {
    const escala = Math.min(ESCALA_MAX, Math.max(1, v.escala));
    const medioAncho = proy.ancho / escala / 2;
    const medioAlto = proy.alto / escala / 2;
    return {
      escala,
      cx: Math.min(proy.ancho - medioAncho, Math.max(medioAncho, v.cx)),
      cy: Math.min(proy.alto - medioAlto, Math.max(medioAlto, v.cy)),
    };
  };
  const zoom = (factor: number) => setVista((v) => acotar({ ...v, escala: v.escala * factor }));

  /** Unidades del SVG por píxel de pantalla. */
  const unidadesPorPixel = () => {
    const ancho = svg.current?.getBoundingClientRect().width || proy.ancho;
    return anchoVisto / ancho;
  };

  const aSvg = (e: PointerEvent): [number, number] | null => {
    const el = svg.current;
    const ctm = el?.getScreenCTM();
    if (!el || !ctm) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    return [p.x, p.y];
  };

  const tocar = (e: PointerEvent) => {
    const xy = aSvg(e);
    if (!xy) return;
    const p = proy.aGeo(xy[0], xy[1]);
    if (modo === "barrios") {
      const id = (e.target as Element).closest("[data-barrio]")?.getAttribute("data-barrio");
      const barrio = barrios.find((b) => b.id === id) ?? barrioEn(p, barrios);
      if (barrio) onTocarBarrio(barrio.id, barrio.nombre);
      return;
    }
    if (modo === "zona" && dibujo.length >= 3) {
      const [x0, y0] = proy.aPlano(dibujo[0]);
      if (Math.hypot(xy[0] - x0, xy[1] - y0) / unidadesPorPixel() <= RADIO_CIERRE) {
        onCerrarDibujo();
        return;
      }
    }
    onPunto(p);
  };

  const alApretar = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    arrastre.current = { x: e.clientX, y: e.clientY, cx: vista.cx, cy: vista.cy, movio: false };
  };
  const alMover = (e: PointerEvent<SVGSVGElement>) => {
    const a = arrastre.current;
    if (!a) return;
    const dx = e.clientX - a.x;
    const dy = e.clientY - a.y;
    if (!a.movio) {
      if (Math.hypot(dx, dy) < UMBRAL_ARRASTRE) return;
      a.movio = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const upp = unidadesPorPixel();
    setVista((v) => acotar({ ...v, cx: a.cx - dx * upp, cy: a.cy - dy * upp }));
  };
  const alSoltar = (e: PointerEvent<SVGSVGElement>) => {
    const a = arrastre.current;
    arrastre.current = null;
    if (a && !a.movio) tocar(e);
  };

  const teclaBarrio = (e: KeyboardEvent, b: BarrioMapa) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    onTocarBarrio(b.id, b.nombre);
  };

  const tamanoTexto = 12 / Math.sqrt(vista.escala);
  const tamanoPunto = 6 / vista.escala;
  const cursor = modo === "barrios" ? "cursor-pointer" : "cursor-crosshair";

  return (
    <div className="relative overflow-hidden rounded-md border border-line bg-[#eef3f6]">
      <svg
        ref={svg}
        viewBox={viewBox}
        role="group"
        aria-label="Mapa de los barrios de la Ciudad de Buenos Aires"
        className={`block h-auto w-full select-none ${cursor} ${vista.escala > 1 ? "touch-none" : "touch-pan-y"}`}
        style={{ aspectRatio: `${proy.ancho} / ${proy.alto}` }}
        onPointerDown={alApretar}
        onPointerMove={alMover}
        onPointerUp={alSoltar}
        onPointerCancel={() => (arrastre.current = null)}
      >
        <defs>
          <pattern id="rayado-no-llega" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform={`rotate(45) scale(${1 / vista.escala})`}>
            <rect width="7" height="7" fill="var(--color-semantic-surface-sunken)" />
            <line x1="0" y1="0" x2="0" y2="7" stroke="var(--color-primitive-neutral-400)" strokeWidth="2" />
          </pattern>
          <pattern id="rayado-zona" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform={`rotate(-45) scale(${1 / vista.escala})`}>
            <rect width="6" height="6" fill="rgba(44,44,42,0.18)" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="var(--color-primitive-neutral-800)" strokeWidth="2" />
          </pattern>
        </defs>

        {dibujados.map(({ barrio, camino }) => {
          const estado = estados.get(barrio.id);
          const pintura = estado ? PINTURA[estado] : null;
          const interactivo = modo === "barrios";
          return (
            <path
              key={barrio.id}
              data-barrio={barrio.id}
              d={camino}
              fillRule="evenodd"
              fill={pintura?.relleno ?? "var(--color-semantic-surface-card)"}
              stroke={pintura?.borde ?? "var(--color-semantic-border-strong)"}
              strokeWidth={1.2}
              strokeDasharray={pintura?.guiones}
              vectorEffect="non-scaling-stroke"
              {...(interactivo
                ? {
                    role: "button",
                    tabIndex: 0,
                    "aria-label": `${barrio.nombre}: ${estado ? CORTO[estado] : "sin marcar"}`,
                    onKeyDown: (e: KeyboardEvent) => teclaBarrio(e, barrio),
                  }
                : { "aria-hidden": true })}
              className={
                interactivo
                  ? "outline-none hover:opacity-85 focus-visible:[stroke-width:3.5] focus-visible:[stroke:var(--color-semantic-border-focus)]"
                  : undefined
              }
            />
          );
        })}

        {zonas.map((z, i) => (
          <FiguraZona key={i} zona={z} proy={proy} resaltada={zonaResaltada === i} />
        ))}

        <g aria-hidden pointerEvents="none">
          {dibujados.map(({ barrio, ancla }) => {
            const estado = estados.get(barrio.id);
            return (
              <text
                key={barrio.id}
                x={ancla[0]}
                y={ancla[1]}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={tamanoTexto}
                fontWeight={600}
                fill={estado ? PINTURA[estado].texto : "var(--color-semantic-text-secondary)"}
                stroke={estado === "atiende" ? "rgba(18,110,56,0.55)" : "rgba(255,255,255,0.85)"}
                strokeWidth={tamanoTexto / 4}
                paintOrder="stroke"
                className="font-sans"
              >
                {barrio.nombre}
              </text>
            );
          })}
        </g>

        {dibujo.length > 0 && (
          <g pointerEvents="none">
            <polyline
              points={dibujo.map((p) => proy.aPlano(p).join(",")).join(" ")}
              fill={dibujo.length >= 3 ? "rgba(216,90,48,0.18)" : "none"}
              stroke="var(--color-semantic-primary-default)"
              strokeWidth={2.5}
              strokeDasharray="6 4"
              vectorEffect="non-scaling-stroke"
            />
            {dibujo.map((p, i) => {
              const [x, y] = proy.aPlano(p);
              return (
                <circle
                  key={i}
                  cx={x}
                  cy={y}
                  r={i === 0 && dibujo.length >= 3 ? tamanoPunto * 1.7 : tamanoPunto}
                  fill={i === 0 ? "var(--color-semantic-primary-default)" : "#fff"}
                  stroke="var(--color-semantic-primary-default)"
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
          </g>
        )}

        {radio && (
          <g pointerEvents="none">
            <circle
              cx={proy.aPlano(radio.centro)[0]}
              cy={proy.aPlano(radio.centro)[1]}
              r={radio.radioMetros / proy.metrosPorUnidad}
              fill="rgba(216,90,48,0.14)"
              stroke="var(--color-semantic-primary-default)"
              strokeWidth={2.5}
              strokeDasharray="7 5"
              vectorEffect="non-scaling-stroke"
            />
            <circle
              cx={proy.aPlano(radio.centro)[0]}
              cy={proy.aPlano(radio.centro)[1]}
              r={tamanoPunto * 1.4}
              fill="var(--color-semantic-primary-default)"
              stroke="#fff"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
          </g>
        )}
      </svg>

      <div className="absolute top-2 right-2 flex flex-col overflow-hidden rounded-sm border border-line bg-card shadow-md">
        <BotonMapa etiqueta="Acercar" onClick={() => zoom(1.6)} disabled={vista.escala >= ESCALA_MAX}>
          <path d="M12 5v14M5 12h14" />
        </BotonMapa>
        <BotonMapa etiqueta="Alejar" onClick={() => zoom(1 / 1.6)} disabled={vista.escala <= 1}>
          <path d="M5 12h14" />
        </BotonMapa>
        <BotonMapa etiqueta="Ver toda la Ciudad" onClick={() => setVista(inicial)} disabled={vista.escala === 1}>
          <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
        </BotonMapa>
      </div>
    </div>
  );
}

function BotonMapa({
  etiqueta,
  onClick,
  disabled,
  children,
}: Readonly<{ etiqueta: string; onClick: () => void; disabled: boolean; children: ReactNode }>) {
  return (
    <button
      type="button"
      aria-label={etiqueta}
      title={etiqueta}
      onClick={onClick}
      disabled={disabled}
      className="grid size-10 cursor-pointer place-items-center border-b border-line text-ink last:border-b-0 hover:bg-sunken disabled:cursor-default disabled:text-muted disabled:hover:bg-card"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {children}
      </svg>
    </button>
  );
}

function FiguraZona({ zona, proy, resaltada }: Readonly<{ zona: Zona; proy: Proyeccion; resaltada: boolean }>) {
  const pintura = ZONA[zona.estado];
  const borde = PINTURA[zona.estado].borde;
  const comun = {
    fill: pintura.relleno,
    fillOpacity: pintura.opacidad,
    stroke: resaltada ? "var(--color-semantic-border-focus)" : borde,
    strokeWidth: resaltada ? 3.5 : 2,
    strokeDasharray: zona.estado === "proximamente" ? "6 4" : undefined,
    vectorEffect: "non-scaling-stroke" as const,
    pointerEvents: "none" as const,
    "aria-hidden": true,
  };
  if (zona.forma.tipo === "radio") {
    const [x, y] = proy.aPlano(zona.forma.centro);
    return (
      <g>
        <circle cx={x} cy={y} r={zona.forma.radioMetros / proy.metrosPorUnidad} {...comun} />
        <circle cx={x} cy={y} r={4} fill={borde} stroke="#fff" strokeWidth={1.5} vectorEffect="non-scaling-stroke" pointerEvents="none" aria-hidden />
      </g>
    );
  }
  return <polygon points={zona.forma.puntos.map((p) => proy.aPlano(p).join(",")).join(" ")} {...comun} />;
}
