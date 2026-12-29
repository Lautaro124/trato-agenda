/**
 * Reglas del panel de rendimiento a medida: qué tarjetas puede tener una
 * vista (un dato, un gráfico, un período y una comparación) y la validación
 * de lo que manda el navegador antes de guardarlo. Sólo es configuración: no
 * guarda ningún dato de los clientes.
 *
 * Copia a mano en web/src/lib/panel-rendimiento.ts: si cambian los datos,
 * los gráficos o los límites, cambiar los dos.
 */

/** Cómo es cada dato: define qué gráficos tienen sentido. */
export const FORMAS = ['serie', 'categorias', 'embudo', 'calor', 'tabla'] as const;
export type Forma = (typeof FORMAS)[number];

/** Los datos que se pueden poner en una tarjeta, con su forma. */
export const DATOS_PANEL = {
  chats: 'serie',
  conPedido: 'serie',
  pedidos: 'serie',
  pagados: 'serie',
  conPago: 'serie',
  cobrado: 'serie',
  chatAPedido: 'serie',
  pedidoAPago: 'serie',
  chatAPago: 'serie',
  embudo: 'embudo',
  estados: 'categorias',
  derivados: 'categorias',
  productosCobrado: 'categorias',
  productosVistos: 'categorias',
  productosTabla: 'tabla',
  zonasChats: 'categorias',
  zonasPago: 'categorias',
  temas: 'categorias',
  sinResolver: 'categorias',
  horas: 'calor',
  envio: 'embudo',
  tickets: 'serie',
  ticketsSinResolver: 'serie',
  ticketsResueltos: 'serie',
  tiempoResolucion: 'serie',
  ticketsPorTipo: 'tabla',
  ticketsPorProducto: 'tabla',
  preguntasSoporte: 'tabla',
} as const satisfies Record<string, Forma>;
export type DatoPanel = keyof typeof DATOS_PANEL;

export const GRAFICOS = ['numero', 'lineas', 'area', 'columnas', 'barras', 'dona', 'embudo', 'tabla', 'calor'] as const;
export type Grafico = (typeof GRAFICOS)[number];

/** Los gráficos que admite cada forma de dato. */
export const GRAFICOS_POR_FORMA: Record<Forma, readonly Grafico[]> = {
  serie: ['numero', 'lineas', 'area', 'columnas'],
  categorias: ['barras', 'columnas', 'dona', 'tabla'],
  embudo: ['embudo', 'barras', 'columnas', 'tabla'],
  calor: ['calor', 'columnas'],
  tabla: ['tabla', 'barras'],
};

/** "panel": usa el del panel. "vivo": hoy, refrescándose. */
export const PERIODOS_TARJETA = ['panel', 'vivo', '7', '30', 'mes'] as const;
/** "panel": la del panel; "anterior": el período anterior del mismo largo; "anio": las mismas fechas del año pasado. */
export const COMPARACIONES = ['panel', 'nada', 'anterior', 'anio', 'fechas'] as const;
export const TAMANOS = ['chico', 'mediano', 'ancho'] as const;

export const MAX_VISTAS = 10;
export const MAX_TARJETAS = 24;
export const MAX_NOMBRE_VISTA = 40;
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

export type TarjetaPanel = {
  id: string;
  dato: DatoPanel;
  grafico: Grafico;
  periodo: (typeof PERIODOS_TARJETA)[number];
  comparar: (typeof COMPARACIONES)[number];
  /** Sólo con `comparar: 'fechas'`. */
  fechas?: { desde: string; hasta: string };
  tamano: (typeof TAMANOS)[number];
};

export type VistaPanel = { id: string; nombre: string; tarjetas: TarjetaPanel[] };
export type PanelRendimiento = { activa: string; vistas: VistaPanel[] };

export class PanelInvalidoError extends Error {}

function objeto(valor: unknown, que: string): Record<string, unknown> {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) throw new PanelInvalidoError(`${que} no es válido.`);
  return valor as Record<string, unknown>;
}

function deLista<T extends string>(lista: readonly T[], valor: unknown, que: string): T {
  if (typeof valor !== 'string' || !(lista as readonly string[]).includes(valor)) throw new PanelInvalidoError(`${que} no es válido.`);
  return valor as T;
}

function id(valor: unknown, que: string): string {
  if (typeof valor !== 'string' || !ID.test(valor)) throw new PanelInvalidoError(`${que} no es válido.`);
  return valor;
}

function esDato(valor: unknown): valor is DatoPanel {
  return typeof valor === 'string' && Object.hasOwn(DATOS_PANEL, valor);
}

function tarjeta(valor: unknown): TarjetaPanel {
  const crudo = objeto(valor, 'Una tarjeta');
  if (!esDato(crudo.dato)) throw new PanelInvalidoError('El dato de una tarjeta no es válido.');
  const dato = crudo.dato;
  const grafico = deLista(GRAFICOS, crudo.grafico, 'El gráfico de una tarjeta');
  if (!GRAFICOS_POR_FORMA[DATOS_PANEL[dato]].includes(grafico)) {
    throw new PanelInvalidoError('Ese gráfico no sirve para ese dato.');
  }
  const comparar = deLista(COMPARACIONES, crudo.comparar, 'La comparación de una tarjeta');
  const limpia: TarjetaPanel = {
    id: id(crudo.id, 'Una tarjeta'),
    dato,
    grafico,
    periodo: deLista(PERIODOS_TARJETA, crudo.periodo, 'El período de una tarjeta'),
    comparar,
    tamano: deLista(TAMANOS, crudo.tamano, 'El tamaño de una tarjeta'),
  };
  if (comparar === 'fechas') {
    const fechas = objeto(crudo.fechas, 'Las fechas a comparar');
    const { desde, hasta } = fechas;
    if (typeof desde !== 'string' || typeof hasta !== 'string' || !DIA.test(desde) || !DIA.test(hasta) || desde > hasta) {
      throw new PanelInvalidoError('Las fechas a comparar no son válidas.');
    }
    limpia.fechas = { desde, hasta };
  }
  return limpia;
}

function vista(valor: unknown): VistaPanel {
  const crudo = objeto(valor, 'Una vista');
  const nombre = typeof crudo.nombre === 'string' ? crudo.nombre.trim() : '';
  if (!nombre || nombre.length > MAX_NOMBRE_VISTA) {
    throw new PanelInvalidoError(`El nombre de la vista tiene que tener entre 1 y ${MAX_NOMBRE_VISTA} caracteres.`);
  }
  if (!Array.isArray(crudo.tarjetas)) throw new PanelInvalidoError('Las tarjetas de una vista no son válidas.');
  if (crudo.tarjetas.length > MAX_TARJETAS) throw new PanelInvalidoError(`Una vista puede tener hasta ${MAX_TARJETAS} gráficos.`);
  const tarjetas = crudo.tarjetas.map(tarjeta);
  if (new Set(tarjetas.map((t) => t.id)).size !== tarjetas.length) throw new PanelInvalidoError('Hay tarjetas repetidas.');
  return { id: id(crudo.id, 'Una vista'), nombre, tarjetas };
}

/** Lo que se guarda, validado de punta a punta: lo que no cumple se rechaza entero. */
export function validarPanel(vistasCrudas: unknown, activaCruda: unknown): PanelRendimiento {
  if (!Array.isArray(vistasCrudas) || vistasCrudas.length === 0) throw new PanelInvalidoError('Tiene que haber al menos una vista.');
  if (vistasCrudas.length > MAX_VISTAS) throw new PanelInvalidoError(`Podés tener hasta ${MAX_VISTAS} vistas.`);
  const vistas = vistasCrudas.map(vista);
  if (new Set(vistas.map((v) => v.id)).size !== vistas.length) throw new PanelInvalidoError('Hay vistas repetidas.');
  const activa = id(activaCruda, 'La vista elegida');
  if (!vistas.some((v) => v.id === activa)) throw new PanelInvalidoError('La vista elegida no existe.');
  return { activa, vistas };
}

/**
 * Lo guardado, leído de la base: si algo dejó de ser válido (un dato que se
 * quitó), se descarta todo y la pantalla vuelve al panel de fábrica.
 */
export function leerPanelGuardado(guardado: unknown): PanelRendimiento | null {
  try {
    const crudo = objeto(guardado, 'El panel');
    return validarPanel(crudo.vistas, crudo.activa);
  } catch {
    return null;
  }
}
