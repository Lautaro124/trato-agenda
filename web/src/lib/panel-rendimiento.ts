/**
 * El panel de rendimiento a medida: cada tarjeta es un dato, un gráfico, un
 * período y una comparación. Acá están el catálogo de datos, el panel de
 * fábrica, los rangos de cada tarjeta y cómo se saca cada dato de la
 * respuesta de `GET /performance`.
 *
 * El catálogo y los límites son una copia a mano de
 * api/src/performance/panel.rules.ts: si cambian, cambiar los dos.
 */
import { apiFetch } from "@/lib/api";
import {
  ETAPAS,
  ETIQUETA_ETAPA,
  type ConteosConversion,
  type DiaPerformance,
  type HoraPerformance,
  type Performance,
  type ProductoPerformance,
} from "@/lib/performance";
import { ErrorDeApi } from "@/lib/productos";
import { claveDia, rangoDePeriodo, sumarDias } from "@/lib/ventas";

// --- Catálogo ------------------------------------------------------------------

export type Forma = "serie" | "categorias" | "embudo" | "calor" | "tabla";
export type Formato = "numero" | "monto" | "tasa";

export const GRAFICOS = ["numero", "lineas", "area", "columnas", "barras", "dona", "embudo", "tabla", "calor"] as const;
export type Grafico = (typeof GRAFICOS)[number];

export const NOMBRE_GRAFICO: Record<Grafico, string> = {
  numero: "Número",
  lineas: "Líneas",
  area: "Área",
  columnas: "Columnas",
  barras: "Barras",
  dona: "Dona",
  embudo: "Embudo",
  tabla: "Tabla",
  calor: "Mapa de calor",
};

export const GRAFICOS_POR_FORMA: Record<Forma, readonly Grafico[]> = {
  serie: ["numero", "lineas", "area", "columnas"],
  categorias: ["barras", "columnas", "dona", "tabla"],
  embudo: ["embudo", "barras", "columnas", "tabla"],
  calor: ["calor", "columnas"],
  tabla: ["tabla", "barras"],
};

type DefinicionDato = {
  forma: Forma;
  nombre: string;
  grupo: string;
  /** Qué cuenta, en una línea, debajo del título de la tarjeta. */
  descripcion: string;
  formato: Formato;
  sugerido: Grafico;
};

export const DATOS = {
  chats: { forma: "serie", grupo: "Conversión", nombre: "Chats nuevos", descripcion: "Clientes que escribieron por primera vez", formato: "numero", sugerido: "lineas" },
  conPedido: { forma: "serie", grupo: "Conversión", nombre: "Chats con pedido", descripcion: "Chats nuevos que hicieron un pedido", formato: "numero", sugerido: "columnas" },
  pedidos: { forma: "serie", grupo: "Conversión", nombre: "Pedidos", descripcion: "Pedidos de los chats nuevos", formato: "numero", sugerido: "columnas" },
  pagados: { forma: "serie", grupo: "Conversión", nombre: "Pedidos pagados", descripcion: "Pedidos de los chats nuevos que se pagaron", formato: "numero", sugerido: "columnas" },
  conPago: { forma: "serie", grupo: "Conversión", nombre: "Chats que pagaron", descripcion: "Chats nuevos que terminaron en un pago", formato: "numero", sugerido: "numero" },
  cobrado: { forma: "serie", grupo: "Conversión", nombre: "Cobrado", descripcion: "Lo cobrado de los pedidos pagados", formato: "monto", sugerido: "columnas" },
  chatAPedido: { forma: "serie", grupo: "Conversión", nombre: "Chat a pedido", descripcion: "De cada 100 chats nuevos, cuántos pidieron", formato: "tasa", sugerido: "numero" },
  pedidoAPago: { forma: "serie", grupo: "Conversión", nombre: "Pedido a pago", descripcion: "De cada 100 pedidos, cuántos se pagaron", formato: "tasa", sugerido: "numero" },
  chatAPago: { forma: "serie", grupo: "Conversión", nombre: "Chat a pago", descripcion: "De cada 100 chats nuevos, cuántos pagaron", formato: "tasa", sugerido: "numero" },
  embudo: { forma: "embudo", grupo: "Etapas del chat", nombre: "Embudo por etapa", descripcion: "Hasta qué etapa llegó cada chat nuevo", formato: "numero", sugerido: "embudo" },
  estados: { forma: "categorias", grupo: "Etapas del chat", nombre: "Dónde se quedan", descripcion: "Chats estancados o abandonados, por etapa", formato: "numero", sugerido: "barras" },
  derivados: { forma: "categorias", grupo: "Etapas del chat", nombre: "Derivados a vos", descripcion: "Chats que pasaron a una persona, por etapa", formato: "numero", sugerido: "barras" },
  productosCobrado: { forma: "categorias", grupo: "Productos", nombre: "Cobrado por producto", descripcion: "Los productos que más cobraste", formato: "monto", sugerido: "barras" },
  productosVistos: { forma: "categorias", grupo: "Productos", nombre: "Productos más vistos", descripcion: "Chats que vieron cada producto", formato: "numero", sugerido: "barras" },
  productosTabla: { forma: "tabla", grupo: "Productos", nombre: "Productos", descripcion: "Vieron, pidieron, pagaron y cobrado", formato: "numero", sugerido: "tabla" },
  zonasChats: { forma: "categorias", grupo: "Zonas", nombre: "Chats por zona", descripcion: "De dónde escriben los chats nuevos", formato: "numero", sugerido: "barras" },
  zonasPago: { forma: "categorias", grupo: "Zonas", nombre: "Pagos por zona", descripcion: "Chats nuevos que pagaron, por zona", formato: "numero", sugerido: "barras" },
  temas: { forma: "categorias", grupo: "Preguntas", nombre: "Qué preguntan", descripcion: "Preguntas de los clientes por tema", formato: "numero", sugerido: "dona" },
  sinResolver: { forma: "categorias", grupo: "Preguntas", nombre: "Preguntas sin resolver", descripcion: "Las que el asistente no pudo responder, por tema", formato: "numero", sugerido: "barras" },
  horas: { forma: "calor", grupo: "Preguntas", nombre: "Cuándo escriben", descripcion: "Chats nuevos por día de la semana y hora", formato: "numero", sugerido: "calor" },
  envio: { forma: "embudo", grupo: "Envíos", nombre: "Envíos cotizados", descripcion: "Chats a los que se les cotizó el envío", formato: "numero", sugerido: "embudo" },
} as const satisfies Record<string, DefinicionDato>;

export type DatoId = keyof typeof DATOS;
export const IDS_DATOS = Object.keys(DATOS) as DatoId[];
export const GRUPOS_DATOS = [...new Set(IDS_DATOS.map((id) => DATOS[id].grupo))];

export function graficosDe(dato: DatoId): readonly Grafico[] {
  return GRAFICOS_POR_FORMA[DATOS[dato].forma];
}

// --- Tarjetas y vistas -----------------------------------------------------------

export const PERIODOS_TARJETA = ["panel", "vivo", "7", "30", "mes"] as const;
export type PeriodoTarjeta = (typeof PERIODOS_TARJETA)[number];
export const NOMBRE_PERIODO: Record<PeriodoTarjeta, string> = {
  panel: "Como el panel",
  vivo: "En vivo · hoy",
  "7": "7 días",
  "30": "30 días",
  mes: "Este mes",
};

export const COMPARACIONES = ["panel", "nada", "anterior", "anio", "fechas"] as const;
export type Comparar = (typeof COMPARACIONES)[number];
/** La comparación del panel: la de cada tarjeta puede seguirla o no. */
export type CompararPanel = "nada" | "anterior" | "anio";

export const TAMANOS = ["chico", "mediano", "ancho"] as const;
export type Tamano = (typeof TAMANOS)[number];
export const NOMBRE_TAMANO: Record<Tamano, string> = { chico: "Chico", mediano: "Mediano", ancho: "Ancho" };

export type Tarjeta = {
  id: string;
  dato: DatoId;
  grafico: Grafico;
  periodo: PeriodoTarjeta;
  comparar: Comparar;
  fechas?: { desde: string; hasta: string };
  tamano: Tamano;
};

export type Vista = { id: string; nombre: string; tarjetas: Tarjeta[] };
export type Panel = { activa: string; vistas: Vista[] };

export const MAX_VISTAS = 10;
export const MAX_TARJETAS = 24;
export const MAX_NOMBRE_VISTA = 40;

export function nuevoId(prefijo: string): string {
  return `${prefijo}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function tarjeta(id: string, dato: DatoId, grafico: Grafico, tamano: Tamano): Tarjeta {
  return { id, dato, grafico, tamano, periodo: "panel", comparar: "panel" };
}

/** Lo que muestra la pantalla hasta que la cuenta arma la suya. */
export function tarjetasDeFabrica(): Tarjeta[] {
  return [
    tarjeta("f-chats", "chats", "numero", "chico"),
    tarjeta("f-pedidos", "pedidos", "numero", "chico"),
    tarjeta("f-cobrado", "cobrado", "numero", "chico"),
    tarjeta("f-chat-pago", "chatAPago", "numero", "chico"),
    tarjeta("f-chats-dia", "chats", "lineas", "ancho"),
    tarjeta("f-embudo", "embudo", "embudo", "mediano"),
    tarjeta("f-cobrado-dia", "cobrado", "columnas", "mediano"),
    tarjeta("f-temas", "temas", "dona", "mediano"),
    tarjeta("f-zonas", "zonasChats", "barras", "mediano"),
    tarjeta("f-productos", "productosTabla", "tabla", "ancho"),
    tarjeta("f-estados", "estados", "barras", "mediano"),
    tarjeta("f-envio", "envio", "embudo", "mediano"),
    tarjeta("f-horas", "horas", "calor", "ancho"),
  ];
}

export function panelDeFabrica(): Panel {
  return { activa: "mi-panel", vistas: [{ id: "mi-panel", nombre: "Mi panel", tarjetas: tarjetasDeFabrica() }] };
}

/** Lo que devuelve la API: el panel guardado o null (todavía usa el de fábrica). */
export async function obtenerPanel(): Promise<Panel | null> {
  const res = await apiFetch("/performance/panel");
  if (!res.ok) throw new ErrorDeApi("No pudimos cargar tu panel.");
  const { panel } = (await res.json()) as { panel: Panel | null };
  return panel;
}

export async function guardarPanel(panel: Panel): Promise<Panel> {
  const res = await apiFetch("/performance/panel", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(panel),
  });
  if (!res.ok) {
    const cuerpo = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
    const mensaje = Array.isArray(cuerpo?.message) ? cuerpo.message[0] : cuerpo?.message;
    throw new ErrorDeApi(res.status < 500 && mensaje ? mensaje : "No pudimos guardar tu panel.");
  }
  return ((await res.json()) as { panel: Panel }).panel;
}

// --- Rangos -------------------------------------------------------------------------

export type RangoDias = { desde: string; hasta: string };

/** Cuántos días tiene un rango, inclusive. */
export function largoDe(rango: RangoDias): number {
  const ms = new Date(`${rango.hasta}T12:00:00-03:00`).getTime() - new Date(`${rango.desde}T12:00:00-03:00`).getTime();
  return Math.round(ms / 86_400_000) + 1;
}

/** Las mismas fechas un año antes (el 29/2 pasa al 28/2). */
export function unAnioAntes(dia: string): string {
  const [anio, mes, d] = dia.split("-").map(Number);
  const ultimoDelMes = new Date(Date.UTC(anio - 1, mes, 0)).getUTCDate();
  return `${anio - 1}-${String(mes).padStart(2, "0")}-${String(Math.min(d, ultimoDelMes)).padStart(2, "0")}`;
}

/** La hora del negocio (0 a 23) de un instante. */
export function horaDelNegocio(ahora: Date = new Date()): number {
  return Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", hourCycle: "h23" }).format(ahora),
  );
}

export type Resuelto = {
  rango: RangoDias;
  vivo: boolean;
  /** null: sin comparar. */
  comparacion: RangoDias | null;
  /** Cómo se dice la comparación ("el período anterior", "ayer a esta hora"). */
  comparacionTexto: string | null;
  /** En vivo, se compara hasta la misma hora: las horas que siguen no cuentan. */
  hastaHora: number | null;
};

/** El período y la comparación que usa una tarjeta, según los del panel. */
export function resolverTarjeta(
  t: Pick<Tarjeta, "periodo" | "comparar" | "fechas">,
  panel: { rango: RangoDias; comparar: CompararPanel },
  ahora: Date = new Date(),
): Resuelto {
  const hoy = claveDia(ahora);
  const vivo = t.periodo === "vivo";
  let rango: RangoDias;
  if (t.periodo === "panel") rango = panel.rango;
  else if (t.periodo === "vivo") rango = { desde: hoy, hasta: hoy };
  else rango = rangoDePeriodo(t.periodo, ahora);
  const unDia = rango.desde === rango.hasta;
  const comparar = t.comparar === "panel" ? panel.comparar : t.comparar;
  // Un día que es hoy se compara hasta la hora de ahora, sea "en vivo" o el período "Hoy" del panel.
  const hastaHora = unDia && rango.hasta === hoy && comparar !== "nada" ? horaDelNegocio(ahora) : null;
  let comparacion: RangoDias | null = null;
  let comparacionTexto: string | null = null;
  if (comparar === "anterior") {
    const largo = largoDe(rango);
    comparacion = { desde: sumarDias(rango.desde, -largo), hasta: sumarDias(rango.desde, -1) };
    comparacionTexto = "el período anterior";
    if (unDia) comparacionTexto = hastaHora === null ? "el día anterior" : "ayer a esta hora";
  } else if (comparar === "anio") {
    if (unDia) {
      const dia = sumarDias(rango.desde, -7);
      comparacion = { desde: dia, hasta: dia };
      comparacionTexto = hastaHora !== null ? "el mismo día de la semana pasada a esta hora" : "el mismo día de la semana pasada";
    } else {
      comparacion = { desde: unAnioAntes(rango.desde), hasta: unAnioAntes(rango.hasta) };
      comparacionTexto = "el mismo período del año pasado";
    }
  } else if (comparar === "fechas" && t.fechas) {
    comparacion = t.fechas;
    comparacionTexto = "las fechas elegidas";
  }
  return { rango, vivo, comparacion, comparacionTexto, hastaHora };
}

// --- Los valores de cada dato ---------------------------------------------------------

export type Punto = { etiqueta: string; valor: number | null };
export type Item = { clave: string; nombre: string; valor: number };

export type Valores =
  | { forma: "serie"; formato: Formato; total: number | null; puntos: Punto[] }
  | { forma: "categorias" | "embudo"; formato: Formato; items: Item[] }
  | { forma: "calor"; formato: Formato; tabla: number[][]; porHora: number[] }
  | { forma: "tabla"; formato: Formato; productos: ProductoPerformance[] };

const SIN: ConteosConversion = { chats: 0, conPedido: 0, pedidos: 0, pagados: 0, conPago: 0, cobradoCentavos: 0 };

function sumar(filas: ConteosConversion[]): ConteosConversion {
  const total = { ...SIN };
  for (const fila of filas) for (const clave of Object.keys(SIN) as Array<keyof ConteosConversion>) total[clave] += fila[clave];
  return total;
}

function tasa(numerador: number, base: number): number | null {
  return base > 0 ? numerador / base : null;
}

/** El valor de un dato de serie para unos conteos: cantidad, monto o tasa (null sin base). */
function deConteos(dato: DatoId, c: ConteosConversion): number | null {
  switch (dato) {
    case "chats":
      return c.chats;
    case "conPedido":
      return c.conPedido;
    case "pedidos":
      return c.pedidos;
    case "pagados":
      return c.pagados;
    case "conPago":
      return c.conPago;
    case "cobrado":
      return c.cobradoCentavos;
    case "chatAPedido":
      return tasa(c.conPedido, c.chats);
    case "pedidoAPago":
      return tasa(c.pagados, c.pedidos);
    case "chatAPago":
      return tasa(c.conPago, c.chats);
    default:
      return null;
  }
}

/**
 * Un rango de un día se muestra hora por hora, acumulado (cómo va el día);
 * uno más largo, día por día. `hastaHora` corta las horas que todavía no
 * pasaron (o, en la comparación, las que están después de la hora de hoy).
 */
function serie(dato: DatoId, p: Performance, hastaHora: number | null): { total: number | null; puntos: Punto[] } {
  if (p.rango.primerDia === p.rango.ultimoDia) {
    const horas: HoraPerformance[] = hastaHora === null ? p.porHora : p.porHora.slice(0, hastaHora + 1);
    const puntos = horas.map((_, i) => ({ etiqueta: `${horas[i].hora} h`, valor: deConteos(dato, sumar(horas.slice(0, i + 1))) }));
    return { total: deConteos(dato, sumar(horas)), puntos };
  }
  const dias: DiaPerformance[] = p.porDia;
  return {
    total: deConteos(dato, sumar(dias)),
    puntos: dias.map((d) => ({ etiqueta: `${Number(d.dia.slice(8, 10))}/${Number(d.dia.slice(5, 7))}`, valor: deConteos(dato, d) })),
  };
}

const MAX_ITEMS = 8;

function ordenados(items: Item[]): Item[] {
  return items.filter((i) => i.valor > 0).sort((a, b) => b.valor - a.valor || a.nombre.localeCompare(b.nombre)).slice(0, MAX_ITEMS);
}

/** Saca un dato de una respuesta de `GET /performance`. */
export function valoresDe(dato: DatoId, p: Performance, hastaHora: number | null = null): Valores {
  const { forma, formato } = DATOS[dato];
  switch (dato) {
    case "embudo": {
      // Las etapas se acumulan: llegar a una cuenta también para las anteriores.
      const items = ETAPAS.map((etapa, i) => ({
        clave: etapa,
        nombre: ETIQUETA_ETAPA[etapa],
        valor: p.etapas.slice(i).reduce((suma, e) => suma + e.total, 0),
      }));
      return { forma: "embudo", formato, items };
    }
    case "envio": {
      const e = p.envio;
      const items = e
        ? [
            { clave: "consultaron", nombre: "Consultaron el envío", valor: e.consultaron },
            { clave: "conPedido", nombre: "Hicieron el pedido", valor: e.conPedido },
            { clave: "conPago", nombre: "Pagaron", valor: e.conPago },
          ]
        : [];
      return { forma: "embudo", formato, items };
    }
    case "estados":
      return {
        forma: "categorias",
        formato,
        items: ordenados(p.etapas.map((e) => ({ clave: e.etapa, nombre: ETIQUETA_ETAPA[e.etapa], valor: e.estancados + e.abandonados }))),
      };
    case "derivados":
      return {
        forma: "categorias",
        formato,
        items: ordenados(p.etapas.map((e) => ({ clave: e.etapa, nombre: ETIQUETA_ETAPA[e.etapa], valor: e.derivados }))),
      };
    case "productosCobrado":
      return {
        forma: "categorias",
        formato,
        items: ordenados(p.productos.map((x) => ({ clave: x.productoId, nombre: x.nombre, valor: x.cobradoCentavos }))),
      };
    case "productosVistos":
      return {
        forma: "categorias",
        formato,
        items: ordenados(p.productos.map((x) => ({ clave: x.productoId, nombre: x.nombre, valor: x.vieron }))),
      };
    case "productosTabla":
      return {
        forma: "tabla",
        formato,
        productos: [...p.productos].sort((a, b) => b.cobradoCentavos - a.cobradoCentavos || b.vieron - a.vieron).slice(0, 10),
      };
    case "zonasChats":
      return { forma: "categorias", formato, items: ordenados(p.zonas.map((z) => ({ clave: z.zona, nombre: z.nombre, valor: z.chats }))) };
    case "zonasPago":
      return { forma: "categorias", formato, items: ordenados(p.zonas.map((z) => ({ clave: z.zona, nombre: z.nombre, valor: z.conPago }))) };
    case "temas":
      return {
        forma: "categorias",
        formato,
        items: ordenados(p.preguntas.porTema.map((t) => ({ clave: t.tema, nombre: t.nombre, valor: t.total }))),
      };
    case "sinResolver":
      return {
        forma: "categorias",
        formato,
        items: ordenados(p.preguntas.porTema.map((t) => ({ clave: t.tema, nombre: t.nombre, valor: t.sinResolver }))),
      };
    case "horas":
      return { forma: "calor", formato, tabla: p.porDiaYHora, porHora: p.porHora.map((h) => h.chats) };
    default:
      return { forma: forma as "serie", formato, ...serie(dato, p, hastaHora) };
  }
}

// --- Formatos -------------------------------------------------------------------------

const NUMERO = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
const COMPACTO = new Intl.NumberFormat("es-AR", { notation: "compact", maximumFractionDigits: 1 });
const PORCENTAJE = new Intl.NumberFormat("es-AR", { style: "percent", maximumFractionDigits: 0 });

/** Cómo se lee un valor: "1.284", "$ 1.284.500", "19 %" o "Sin datos". */
export function formatear(valor: number | null, formato: Formato, moneda: string, compacto = false): string {
  if (valor === null) return "Sin datos";
  if (formato === "tasa") return PORCENTAJE.format(valor);
  if (formato === "monto") {
    const signo = moneda === "USD" ? "US$" : "$";
    return `${signo} ${(compacto ? COMPACTO : NUMERO).format(valor / 100)}`;
  }
  return (compacto ? COMPACTO : NUMERO).format(valor);
}

export type Cambio = { tono: "sube" | "baja" | "igual" | "nuevo"; texto: string; descripcion: string };

/**
 * Cómo cambió un valor contra la comparación: en puntos para las tasas, en
 * porcentaje para lo demás. null si alguno no tiene datos (no se inventa).
 */
export function cambioEntre(actual: number | null, antes: number | null, formato: Formato, contra: string): Cambio | null {
  if (actual === null || antes === null) return null;
  if (formato === "tasa") {
    const puntos = Math.round((actual - antes) * 100);
    if (puntos === 0) return { tono: "igual", texto: "igual", descripcion: `igual que ${contra}` };
    const n = Math.abs(puntos);
    return {
      tono: puntos > 0 ? "sube" : "baja",
      texto: `${puntos > 0 ? "▲" : "▼"} ${n} pts`,
      descripcion: `${n} ${n === 1 ? "punto" : "puntos"} ${puntos > 0 ? "más" : "menos"} que ${contra}`,
    };
  }
  if (actual === antes) return { tono: "igual", texto: "igual", descripcion: `igual que ${contra}` };
  if (antes === 0) return { tono: "nuevo", texto: "Nuevo · antes 0", descripcion: `en ${contra} fue 0` };
  const cambio = Math.round(((actual - antes) / antes) * 100);
  if (cambio === 0) return { tono: "igual", texto: "≈ igual", descripcion: `casi igual que ${contra}` };
  return {
    tono: cambio > 0 ? "sube" : "baja",
    texto: `${cambio > 0 ? "▲" : "▼"} ${Math.abs(cambio)} %`,
    descripcion: `${Math.abs(cambio)} % ${cambio > 0 ? "más" : "menos"} que ${contra}`,
  };
}
