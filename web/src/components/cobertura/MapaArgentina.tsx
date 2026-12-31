"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type {
  FilterSpecification,
  GeoJSONSource,
  LayerSpecification,
  Map as MapaGL,
  MapMouseEvent,
  StyleSpecification,
} from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import type { Punto, Zona } from "@/lib/cobertura";
import { URL_MAPA_CALLES, type Caja, type EstadoMapa, type LocalidadMapa, type ProvinciaMapa } from "@/lib/mapa-argentina";
import { LIMITES_ARGENTINA, circuloDe } from "@/lib/zonas-mapa";

export type ModoMapa = "lugares" | "zona" | "radio";

/** Un área que se marca entera: un partido o, en la Ciudad, un barrio. */
export type AreaMapa = { id: string; nombre: string; geometry: { type: "MultiPolygon"; coordinates: Punto[][][] } };

type Props = Readonly<{
  provincias: readonly ProvinciaMapa[];
  provinciaId: string | null;
  areas: readonly AreaMapa[];
  localidades: readonly LocalidadMapa[];
  estadoProvincia: ReadonlyMap<string, EstadoMapa>;
  estadoArea: ReadonlyMap<string, EstadoMapa>;
  estadoLocalidad: ReadonlyMap<string, EstadoMapa>;
  zonas: readonly Zona[];
  modo: ModoMapa;
  dibujo: readonly Punto[];
  radio: { centro: Punto; radioMetros: number } | null;
  zonaResaltada: number | null;
  /** Un lugar para mostrar de cerca (un partido que abriste en la lista). */
  enfoque: Caja | null;
  onElegirProvincia: (id: string) => void;
  onTocarArea: (id: string) => void;
  onTocarLocalidad: (id: string) => void;
  onPunto: (p: Punto) => void;
  onCerrarDibujo: () => void;
}>;

const ARGENTINA: Caja = [LIMITES_ARGENTINA.oeste, LIMITES_ARGENTINA.sur, LIMITES_ARGENTINA.este, LIMITES_ARGENTINA.norte];
const FUENTE_TEXTO = ["Noto Sans Regular"];
/** Píxeles alrededor del primer punto en los que tocar cierra la zona. */
const RADIO_CIERRE = 14;

const VACIA = { type: "FeatureCollection" as const, features: [] };

let protocoloListo = false;

/** Los colores salen de los tokens de globals.css: MapLibre necesita el valor, no la variable. */
function colores() {
  const css = getComputedStyle(document.documentElement);
  const token = (nombre: string, respaldo: string) => css.getPropertyValue(nombre).trim() || respaldo;
  return {
    atiende: token("--color-primitive-green-600", "#178a46"),
    parcial: token("--color-primitive-green-300", "#4fc582"),
    proximamente: token("--color-primitive-amber-500", "#e39a1f"),
    noLlega: token("--color-primitive-neutral-500", "#837c70"),
    borde: token("--color-primitive-neutral-600", "#625c52"),
    suave: token("--color-primitive-neutral-300", "#cfc6b7"),
    fondo: token("--color-primitive-neutral-100", "#f3ede4"),
    tinta: token("--color-primitive-neutral-800", "#2c2c2a"),
    marca: token("--color-semantic-primary-default", "#d85a30"),
  };
}

type Colores = ReturnType<typeof colores>;

/** El color de cada estado, leído del feature-state que pone el componente. */
function colorPorEstado(c: Colores, sinMarcar: string) {
  return [
    "match",
    ["coalesce", ["feature-state", "estado"], ""],
    "atiende",
    c.atiende,
    "proximamente",
    c.proximamente,
    "no_llega",
    c.noLlega,
    "parcial",
    c.parcial,
    sinMarcar,
  ] as unknown as string;
}

function opacidadPorEstado(marcado: number, sinMarcar: number) {
  return ["case", ["!=", ["coalesce", ["feature-state", "estado"], ""], ""], marcado, sinMarcar] as unknown as number;
}

async function estiloBase(c: Colores): Promise<StyleSpecification> {
  const base = `${window.location.origin}/mapa`;
  const estilo: StyleSpecification = {
    version: 8,
    glyphs: `${base}/fonts/{fontstack}/{range}.pbf`,
    sources: {},
    layers: [{ id: "fondo", type: "background", paint: { "background-color": c.fondo } }],
  };
  if (!URL_MAPA_CALLES) return estilo;
  const { layers, namedFlavor } = await import("@protomaps/basemaps");
  return {
    ...estilo,
    sprite: `${base}/sprites/light`,
    sources: {
      calles: {
        type: "vector",
        url: `pmtiles://${new URL(URL_MAPA_CALLES, window.location.href).href}`,
        attribution: '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>',
      },
    },
    layers: layers("calles", namedFlavor("light"), { lang: "es" }) as LayerSpecification[],
  };
}

function coleccion(features: Array<{ id: string; geometry: GeoJSON.Geometry; properties: Record<string, string> }>): GeoJSON.FeatureCollection {
  return { type: "FeatureCollection", features: features.map((f) => ({ type: "Feature", ...f })) };
}

/** Dónde va el nombre de la provincia: el centro de su parte más grande (las islas no llevan nombre). */
function anclaDe(p: ProvinciaMapa): [number, number] {
  let mejor: [number, number] = [(p.caja[0] + p.caja[2]) / 2, (p.caja[1] + p.caja[3]) / 2];
  let mayor = -1;
  for (const anillos of p.geometry.coordinates) {
    const contorno = anillos[0] ?? [];
    const lons = contorno.map((q) => q[0]);
    const lats = contorno.map((q) => q[1]);
    const area = (Math.max(...lons) - Math.min(...lons)) * (Math.max(...lats) - Math.min(...lats));
    if (area > mayor) {
      mayor = area;
      mejor = [(Math.max(...lons) + Math.min(...lons)) / 2, (Math.max(...lats) + Math.min(...lats)) / 2];
    }
  }
  return mejor;
}

function poligonoDeZona(z: Pick<Zona, "forma">): Punto[] {
  return z.forma.tipo === "radio" ? circuloDe(z.forma.centro, z.forma.radioMetros) : [...z.forma.puntos, z.forma.puntos[0]];
}

/**
 * El mapa de cobertura: el país con sus provincias y, en la elegida, los
 * partidos (o los barrios de la Ciudad) y las localidades para tocar. Con
 * NEXT_PUBLIC_MAPA_PMTILES_URL se ven las calles de fondo (Protomaps, de
 * OpenStreetMap). Todo lo que se marca acá también se puede marcar con la
 * lista de al lado: el mapa no es la única forma.
 */
export function MapaArgentina(props: Props) {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapa = useRef<MapaGL | null>(null);
  const ultimas = useRef(props);
  const [listo, setListo] = useState(false);
  const [falla, setFalla] = useState(false);
  const [encima, setEncima] = useState<string | null>(null);

  useEffect(() => {
    ultimas.current = props;
  });

  // Crea el mapa una sola vez: MapLibre toca window y WebGL, así que se carga en el navegador.
  useEffect(() => {
    let cancelado = false;
    let creado: MapaGL | null = null;
    (async () => {
      const [maplibre, { Protocol }] = await Promise.all([import("maplibre-gl"), import("pmtiles")]);
      if (cancelado || !contenedor.current) return;
      maplibre.setWorkerUrl(`/mapa/maplibre-gl-worker-${maplibre.getVersion()}.mjs`);
      if (!protocoloListo) {
        maplibre.addProtocol("pmtiles", new Protocol().tile);
        protocoloListo = true;
      }
      const c = colores();
      const estilo = await estiloBase(c);
      if (cancelado || !contenedor.current) return;
      try {
        creado = new maplibre.Map({
          container: contenedor.current,
          style: estilo,
          bounds: ARGENTINA as unknown as [number, number, number, number],
          fitBoundsOptions: { padding: 16 },
          maxBounds: [
            [ARGENTINA[0] - 12, ARGENTINA[1] - 6],
            [ARGENTINA[2] + 12, ARGENTINA[3] + 6],
          ],
          dragRotate: false,
          pitchWithRotate: false,
          cooperativeGestures: true,
          attributionControl: { compact: true, customAttribution: "Límites: IGN · Localidades: Georef" },
          locale: {
            "NavigationControl.ZoomIn": "Acercar",
            "NavigationControl.ZoomOut": "Alejar",
            "AttributionControl.ToggleAttribution": "Ver fuentes del mapa",
            "CooperativeGesturesHandler.WindowsHelpText": "Usá Ctrl + la rueda del mouse para acercar el mapa",
            "CooperativeGesturesHandler.MacHelpText": "Usá ⌘ + la rueda del mouse para acercar el mapa",
            "CooperativeGesturesHandler.MobileHelpText": "Usá dos dedos para mover el mapa",
          },
        });
      } catch {
        setFalla(true);
        return;
      }
      const m = creado;
      mapa.current = m;
      m.touchZoomRotate.disableRotation();
      m.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
      // Una letra o una tesela que falta no rompe el mapa: no se llena la consola.
      m.on("error", () => {});
      m.on("load", () => {
        const antesDeTextos = m.getStyle().layers.find((l) => l.type === "symbol")?.id;
        // Fuera de lo que cubre el mapa con calles no hay tierra dibujada: el fondo es el color de la página, no gris.
        if (m.getLayer("background")) m.setPaintProperty("background", "background-color", c.fondo);
        m.addSource("provincias-etiquetas", { type: "geojson", data: VACIA });
        const agregar = (capa: LayerSpecification, arriba = false) => m.addLayer(capa, arriba ? undefined : antesDeTextos);
        for (const id of ["provincias", "areas", "localidades"]) m.addSource(id, { type: "geojson", data: VACIA, promoteId: "id" });
        m.addSource("zonas", { type: "geojson", data: VACIA });
        m.addSource("borrador", { type: "geojson", data: VACIA });

        agregar({
          id: "provincias-relleno",
          type: "fill",
          source: "provincias",
          paint: {
            "fill-color": colorPorEstado(c, c.suave),
            "fill-opacity": [
              "case",
              ["boolean", ["feature-state", "elegida"], false],
              0,
              ["!=", ["coalesce", ["feature-state", "estado"], ""], ""],
              0.4,
              ["boolean", ["feature-state", "encima"], false],
              0.35,
              0.18,
            ] as unknown as number,
          },
        });
        agregar({
          id: "provincias-borde",
          type: "line",
          source: "provincias",
          paint: {
            "line-color": c.borde,
            "line-width": ["case", ["boolean", ["feature-state", "elegida"], false], 2.5, 1] as unknown as number,
          },
        });
        agregar({
          id: "areas-relleno",
          type: "fill",
          source: "areas",
          paint: {
            "fill-color": colorPorEstado(c, c.suave),
            // De cerca se aclara: las calles tienen que leerse por debajo.
            "fill-opacity": ["interpolate", ["linear"], ["zoom"], 11, opacidadPorEstado(0.42, 0.06), 14, opacidadPorEstado(0.2, 0.02)] as unknown as number,
          },
        });
        agregar({
          id: "areas-borde",
          type: "line",
          source: "areas",
          paint: {
            "line-color": c.borde,
            "line-width": ["case", ["boolean", ["feature-state", "encima"], false], 2.5, 0.8] as unknown as number,
          },
        });
        agregar({
          id: "zonas-relleno",
          type: "fill",
          source: "zonas",
          paint: {
            "fill-color": ["match", ["get", "estado"], "atiende", c.atiende, "proximamente", c.proximamente, c.noLlega] as unknown as string,
            "fill-opacity": ["case", ["get", "resaltada"], 0.55, 0.35] as unknown as number,
          },
        });
        agregar({
          id: "zonas-borde",
          type: "line",
          source: "zonas",
          paint: {
            "line-color": ["match", ["get", "estado"], "atiende", c.atiende, "proximamente", c.proximamente, c.noLlega] as unknown as string,
            "line-width": ["case", ["get", "resaltada"], 3.5, 2] as unknown as number,
          },
        });
        agregar({
          id: "borrador-relleno",
          type: "fill",
          source: "borrador",
          filter: ["==", ["geometry-type"], "Polygon"] as FilterSpecification,
          paint: { "fill-color": c.marca, "fill-opacity": 0.15 },
        });
        agregar({
          id: "borrador-linea",
          type: "line",
          source: "borrador",
          filter: ["!=", ["geometry-type"], "Point"] as FilterSpecification,
          paint: { "line-color": c.marca, "line-width": 2.5, "line-dasharray": [2, 1.5] },
        });
        agregar(
          {
            id: "localidades-punto",
            type: "circle",
            source: "localidades",
            minzoom: 6.5,
            paint: {
              "circle-radius": ["interpolate", ["linear"], ["zoom"], 6.5, 2.5, 10, 5, 14, 7] as unknown as number,
              "circle-color": colorPorEstado(c, "#ffffff"),
              "circle-stroke-color": c.borde,
              "circle-stroke-width": ["case", ["boolean", ["feature-state", "encima"], false], 2.5, 1] as unknown as number,
            },
          },
          true,
        );
        agregar(
          {
            id: "borrador-vertices",
            type: "circle",
            source: "borrador",
            filter: ["==", ["geometry-type"], "Point"] as FilterSpecification,
            paint: {
              "circle-radius": ["case", ["get", "primero"], 7, 5] as unknown as number,
              "circle-color": "#ffffff",
              "circle-stroke-color": c.marca,
              "circle-stroke-width": 2.5,
            },
          },
          true,
        );
        const texto = {
          "text-font": FUENTE_TEXTO,
          "text-field": ["get", "nombre"] as unknown as string,
          "text-size": 11.5,
          "text-max-width": 8,
        };
        const halo = { "text-color": c.tinta, "text-halo-color": "rgba(255,255,255,0.9)", "text-halo-width": 1.4 };
        agregar(
          {
            id: "provincias-nombre",
            type: "symbol",
            source: "provincias-etiquetas",
            maxzoom: 6,
            layout: { ...texto, "text-size": 12 },
            paint: halo,
          },
          true,
        );
        agregar({ id: "areas-nombre", type: "symbol", source: "areas", minzoom: 7.5, layout: texto, paint: halo }, true);
        agregar(
          {
            id: "localidades-nombre",
            type: "symbol",
            source: "localidades",
            minzoom: 9.5,
            layout: { ...texto, "text-size": 11, "text-offset": [0, 1.1], "text-anchor": "top", "text-optional": true },
            paint: halo,
          },
          true,
        );
        setListo(true);
      });

      let marcado: { fuente: string; id: string } | null = null;
      const tocadas = (e: MapMouseEvent) => {
        const { x, y } = e.point;
        const localidad = m.queryRenderedFeatures(
          [
            [x - 6, y - 6],
            [x + 6, y + 6],
          ],
          { layers: ["localidades-punto"] },
        )[0];
        if (localidad) return { fuente: "localidades", id: String(localidad.properties.id), nombre: String(localidad.properties.nombre) };
        const area = m.queryRenderedFeatures(e.point, { layers: ["areas-relleno"] })[0];
        if (area) return { fuente: "areas", id: String(area.properties.id), nombre: String(area.properties.nombre) };
        const provincia = m.queryRenderedFeatures(e.point, { layers: ["provincias-relleno"] })[0];
        if (provincia) return { fuente: "provincias", id: String(provincia.properties.id), nombre: String(provincia.properties.nombre) };
        return null;
      };
      m.on("mousemove", (e) => {
        if (!m.getLayer("provincias-relleno")) return;
        const p = ultimas.current;
        const t = p.modo === "lugares" ? tocadas(e) : null;
        if (marcado && (marcado.fuente !== t?.fuente || marcado.id !== t?.id)) {
          m.setFeatureState({ source: marcado.fuente, id: marcado.id }, { encima: false });
          marcado = null;
        }
        if (t && !marcado) {
          m.setFeatureState({ source: t.fuente, id: t.id }, { encima: true });
          marcado = t;
        }
        m.getCanvas().style.cursor = p.modo !== "lugares" ? "crosshair" : t ? "pointer" : "";
        setEncima(t?.nombre ?? null);
      });
      m.on("mouseout", () => setEncima(null));
      m.on("click", (e) => {
        const p = ultimas.current;
        if (p.modo !== "lugares") {
          if (p.modo === "zona" && p.dibujo.length >= 3) {
            const primero = m.project(p.dibujo[0] as [number, number]);
            if (Math.hypot(primero.x - e.point.x, primero.y - e.point.y) <= RADIO_CIERRE) {
              p.onCerrarDibujo();
              return;
            }
          }
          p.onPunto([Math.round(e.lngLat.lng * 1e6) / 1e6, Math.round(e.lngLat.lat * 1e6) / 1e6]);
          return;
        }
        const t = tocadas(e);
        if (!t) return;
        if (t.fuente === "localidades") p.onTocarLocalidad(t.id);
        else if (t.fuente === "areas") p.onTocarArea(t.id);
        else if (t.id !== p.provinciaId) p.onElegirProvincia(t.id);
      });
    })().catch(() => {
      if (!cancelado) setFalla(true);
    });
    return () => {
      cancelado = true;
      creado?.remove();
      mapa.current = null;
      setListo(false);
    };
  }, []);

  const { provincias, provinciaId, areas, localidades, estadoProvincia, estadoArea, estadoLocalidad, zonas, dibujo, radio, zonaResaltada } = props;

  useEffect(() => {
    const m = mapa.current;
    if (!listo || !m) return;
    (m.getSource("provincias") as GeoJSONSource).setData(
      coleccion(provincias.map((p) => ({ id: p.id, geometry: p.geometry as unknown as GeoJSON.Geometry, properties: { id: p.id, nombre: p.nombre } }))),
    );
    (m.getSource("provincias-etiquetas") as GeoJSONSource).setData(
      coleccion(
        provincias
          // La Ciudad es chiquita al lado de Buenos Aires: su nombre tapa el de la provincia.
          .filter((p) => p.id !== "02")
          .map((p) => ({ id: p.id, geometry: { type: "Point", coordinates: anclaDe(p) }, properties: { id: p.id, nombre: p.nombre } })),
      ),
    );
  }, [listo, provincias]);

  useEffect(() => {
    const m = mapa.current;
    if (!listo || !m) return;
    for (const p of provincias) {
      m.setFeatureState({ source: "provincias", id: p.id }, { estado: estadoProvincia.get(p.id) ?? "", elegida: p.id === provinciaId });
    }
  }, [listo, provincias, estadoProvincia, provinciaId]);

  useEffect(() => {
    const m = mapa.current;
    if (!listo || !m) return;
    (m.getSource("areas") as GeoJSONSource).setData(
      coleccion(areas.map((a) => ({ id: a.id, geometry: a.geometry as unknown as GeoJSON.Geometry, properties: { id: a.id, nombre: a.nombre } }))),
    );
    (m.getSource("localidades") as GeoJSONSource).setData(
      coleccion(
        localidades.map((l) => ({ id: l.id, geometry: { type: "Point", coordinates: [...l.punto] }, properties: { id: l.id, nombre: l.nombre } })),
      ),
    );
  }, [listo, areas, localidades]);

  useEffect(() => {
    const m = mapa.current;
    if (!listo || !m) return;
    for (const a of areas) m.setFeatureState({ source: "areas", id: a.id }, { estado: estadoArea.get(a.id) ?? "" });
    for (const l of localidades) m.setFeatureState({ source: "localidades", id: l.id }, { estado: estadoLocalidad.get(l.id) ?? "" });
  }, [listo, areas, localidades, estadoArea, estadoLocalidad]);

  useEffect(() => {
    const m = mapa.current;
    if (!listo || !m) return;
    (m.getSource("zonas") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: zonas.map((z, i) => ({
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [poligonoDeZona(z) as [number, number][]] },
        properties: { estado: z.estado, resaltada: i === zonaResaltada },
      })),
    });
  }, [listo, zonas, zonaResaltada]);

  useEffect(() => {
    const m = mapa.current;
    if (!listo || !m) return;
    const features: GeoJSON.Feature[] = [];
    if (radio) {
      features.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [circuloDe(radio.centro, radio.radioMetros) as [number, number][]] }, properties: {} });
      features.push({ type: "Feature", geometry: { type: "Point", coordinates: [...radio.centro] }, properties: { primero: true } });
    } else if (dibujo.length > 0) {
      const anillo = dibujo.map((p) => [...p]);
      features.push(
        dibujo.length >= 3
          ? { type: "Feature", geometry: { type: "Polygon", coordinates: [[...anillo, anillo[0]]] }, properties: {} }
          : { type: "Feature", geometry: { type: "LineString", coordinates: anillo }, properties: {} },
      );
      dibujo.forEach((p, i) => features.push({ type: "Feature", geometry: { type: "Point", coordinates: [...p] }, properties: { primero: i === 0 } }));
    }
    (m.getSource("borrador") as GeoJSONSource).setData({ type: "FeatureCollection", features });
  }, [listo, dibujo, radio]);

  // Al elegir una provincia el mapa va hasta ella; sin provincia, todo el país.
  useEffect(() => {
    const m = mapa.current;
    if (!listo || !m) return;
    const caja = provincias.find((p) => p.id === provinciaId)?.caja ?? ARGENTINA;
    m.fitBounds(caja as unknown as [number, number, number, number], { padding: 24, duration: 700 });
  }, [listo, provincias, provinciaId]);

  const enfoque = props.enfoque;
  useEffect(() => {
    const m = mapa.current;
    if (!listo || !m || !enfoque) return;
    m.fitBounds(enfoque as unknown as [number, number, number, number], { padding: 40, duration: 600, maxZoom: 14 });
  }, [listo, enfoque]);

  // El radio cambia de tamaño: que entre entero en el mapa.
  const radioMetros = radio?.radioMetros;
  const centroRadio = radio?.centro;
  useEffect(() => {
    const m = mapa.current;
    if (!listo || !m || !centroRadio || !radioMetros) return;
    const borde = circuloDe(centroRadio, radioMetros, 16);
    const lons = borde.map((p) => p[0]);
    const lats = borde.map((p) => p[1]);
    m.fitBounds(
      [
        [Math.min(...lons), Math.min(...lats)],
        [Math.max(...lons), Math.max(...lats)],
      ],
      { padding: 40, duration: 400, maxZoom: 15 },
    );
  }, [listo, centroRadio, radioMetros]);

  if (falla) {
    return (
      <p role="status" className="grid min-h-40 place-items-center rounded-md bg-sunken px-4 text-center text-[14px] text-ink-secondary">
        Tu navegador no puede mostrar el mapa. Podés marcar igual con la lista de lugares.
      </p>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-md border border-line">
      <div ref={contenedor} role="region" aria-label="Mapa de cobertura" className="h-[540px] w-full bg-sunken max-md:h-[420px]" />
      {!listo && <p className="absolute inset-0 grid place-items-center text-[14px] text-ink-secondary">Cargando el mapa…</p>}
      {encima && (
        <p aria-hidden className="pointer-events-none absolute top-2 left-2 rounded-sm bg-card/95 px-2.5 py-1 text-[13px] font-semibold text-ink shadow-sm">
          {encima}
        </p>
      )}
    </div>
  );
}
