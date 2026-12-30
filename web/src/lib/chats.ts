import { apiFetch } from "./api";
import type { EtiquetaChat, EtiquetaTrato } from "./etiquetas";
import { achicarParaSubir, FORMATOS_FOTO, type ImagenEnviada } from "./imagenes";
import { ErrorDeApi } from "./productos";
import { ETIQUETA_ESTADO, type EstadoVenta } from "./ventas";

/** Tope de un mensaje desde el panel. Copia de LARGO_MAX_MENSAJE_PANEL en api/src/chats/chats.types.ts. */
export const LARGO_MAX_MENSAJE = 1000;
/** Foto adjunta en un chat: lo que acepta la API ya achicada (LIMITES_FOTO_CHAT en api/src/chats/adjuntos.rules.ts). */
export const MAX_BYTES_FOTO_CHAT = 5 * 1024 * 1024;
/** Documento adjunto en un chat. Copia de MAX_BYTES_DOCUMENTO en api/src/chats/adjuntos.rules.ts. */
export const MAX_BYTES_DOCUMENTO = 10 * 1024 * 1024;
/** Documentos que la API reconoce y WhatsApp acepta (adjuntos.rules.ts). */
export const EXTENSIONES_DOCUMENTO = ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt"] as const;
/** Tope de la nota al devolver el chat. Copia de LARGO_MAX_NOTA en api/src/comercio/ventas.rules.ts. */
export const LARGO_MAX_NOTA = 500;

/** "asistente": contesta el bot. "humana": contestás vos. */
export type AtencionChat = "asistente" | "humana";

export type MensajeChat = {
  id: string;
  /** "dueno" es lo que escribiste vos, desde el panel o desde tu teléfono. */
  de: "cliente" | "asistente" | "dueno";
  texto: string;
  /** Sólo del asistente: las fotos que le llegaron al cliente antes de este texto. */
  imagenes?: ImagenEnviada[];
  /** Lo que adjuntaste desde el panel. El archivo no se guarda: queda sólo el tipo y el nombre. */
  adjunto?: AdjuntoEnviado;
  createdAt: string;
};

export type AdjuntoEnviado = { tipo: "imagen" | "documento"; nombre: string };

/** Lo que está por salir con el próximo mensaje: ya validado y, si es foto, achicado. */
export type AdjuntoBorrador = { tipo: "imagen" | "documento"; archivo: Blob; nombre: string };

export type ChatResumen = {
  id: string;
  nombre: string | null;
  telefono: string | null;
  atencion: AtencionChat;
  ultimo: Omit<MensajeChat, "id"> | null;
  teEspera: boolean;
  turno: { inicio: string } | null;
  pedido: { estado: string } | null;
  /** Sólo en cuentas de ventas: la etapa más avanzada y si está activo, estancado o abandonado. */
  venta: { etapa: EtapaVenta; estado: EstadoChat; derivado: boolean } | null;
  /** Sólo en cuentas de ventas: lo que marcó el dueño o salió del último pedido. */
  trato: EstadoTrato | null;
  /** Sólo en ventas: qué tan cerca está de comprar, estimado por el asistente. */
  temperatura: Temperatura | null;
  /** Sólo en ventas: el producto que más le interesa o, si no hay, el tema. */
  tema: { tipo: "producto" | "tema"; texto: string } | null;
  /** Por qué necesita al dueño ahora; null si el bot se encarga. */
  accion: AccionChat | null;
  /** Ids de las etiquetas manuales que le pusiste. */
  etiquetas: string[];
  /** Sólo en ventas: el mensaje para retomar que espera su hora, si hay uno. */
  seguimiento: { programadoPara: string } | null;
  /** Para qué vino: un cliente para ganar, uno para cuidar o un problema de soporte. */
  motivo: MotivoChat;
};

/** Copia de MotivoChat en api/src/chats/motivo.rules.ts. */
export type MotivoChat = "nuevo" | "retener" | "soporte";

/**
 * Cómo se ve cada motivo: la palabra en color en la fila y el punto con ícono
 * sobre la foto. `filtro` es el texto del chip de la lista.
 */
export const MOTIVOS: Record<MotivoChat, { label: string; filtro: string; descripcion: string; texto: string; fondo: string }> = {
  nuevo: {
    label: "Nuevo",
    filtro: "Nuevos",
    descripcion: "Un cliente para ganar: todavía no te compró.",
    texto: "text-success-text",
    fondo: "bg-success-text",
  },
  retener: {
    label: "Retener",
    filtro: "Retener",
    descripcion: "Un cliente para cuidar: ya te compró o contrató antes.",
    texto: "text-warning-text",
    fondo: "bg-warning-text",
  },
  soporte: {
    label: "Soporte",
    filtro: "Soporte",
    descripcion: "Un problema para resolver: lo atiende tu asistente de soporte.",
    texto: "text-[var(--color-semantic-info-text)]",
    fondo: "bg-[var(--color-semantic-info-text)]",
  },
};

/**
 * Nuevo y Retener (un cliente para ganar o para cuidar) son de las cuentas de
 * servicios; en las de productos no se muestran. Soporte se ve en todas.
 */
export function motivoVisible(motivo: MotivoChat, servicios: boolean): MotivoChat | null {
  return servicios || motivo === "soporte" ? motivo : null;
}

/** Copia de Temperatura y AccionChat en api/src/chats/analisis.rules.ts. */
export type Temperatura = "caliente" | "tibio" | "frio";
export type AccionChat = "te_espera" | "para_cerrar";

export const TEMPERATURAS: Record<Temperatura, { label: string; tono: Tono }> = {
  caliente: { label: "Caliente", tono: "primary" },
  tibio: { label: "Tibio", tono: "warning" },
  frio: { label: "Frío", tono: "info" },
};

export const ACCIONES: Record<AccionChat, { label: string; tono: Tono }> = {
  te_espera: { label: "Te espera", tono: "danger" },
  para_cerrar: { label: "Lista para cerrar", tono: "primary" },
};

/** La inteligencia comercial del chat: estimaciones del asistente, validadas en la API. */
export type AnalisisVenta = {
  probabilidad: number;
  temperatura: Temperatura;
  sentimiento: "positivo" | "neutro" | "negativo";
  tendencia: "mejora" | "estable" | "empeora";
  aFavor: string[];
  enContra: string[];
  presupuesto: string | null;
  tema: string;
  proximoPaso: string | null;
  mensajeSugerido: string | null;
  actualizadoAt: string;
};

/** Copia de ETAPAS en api/src/performance/etapas.rules.ts. */
export type EtapaVenta = "consulta" | "vio_productos" | "eligiendo" | "lista" | "pedido" | "pagado";
export type EstadoChat = "activo" | "estancado" | "abandonado" | "cerrado";
/** Copia de ESTADOS_TRATO en api/src/chats/trato.rules.ts. */
export type EstadoTrato = "hecho" | "pagado" | "cancelado";

export type IndicadoresChats = {
  dias: number;
  nuevos: number;
  intervenciones: number;
  convertidos: number;
  conversionA: "venta" | "turno";
};

export type ProductoDeInteres = {
  id: string;
  nombre: string;
  tipo: "vio" | "pidio";
  moneda: string;
  precioListaCentavos: number;
  efectivoCentavos: number | null;
  planes: Array<{ cuotas: number; recargoCentavos: number }>;
  /** Sólo en productos a demanda. */
  plazoEntregaDias: number | null;
  /** Si se cobra por suscripción, su precio ya escrito ("$ 60.000 por mes"). No va en un pedido. */
  suscripcion: { precio: string } | null;
};

/** Copia de EstadoSuscripcionCliente en api/src/comercio/suscripciones-clientes.rules.ts. */
export type EstadoSuscripcionCliente = "pendiente" | "activa" | "pausada" | "cancelada" | "terminada";

/** Una suscripción que el cliente del chat contrató o tiene por contratar. */
export type SuscripcionDelChat = {
  id: string;
  productoId: string | null;
  nombreProducto: string;
  precio: string;
  estado: EstadoSuscripcionCliente;
  /** Sólo mientras el link sirve para mandárselo al cliente. */
  linkPago: string | null;
  cobrosHechos: number;
  createdAt: string;
};

/** Lo que manda el panel para generar el link de una suscripción. */
export type PedidoLinkSuscripcion = { productoId: string; email: string };

export type FichaChat = {
  resumen: string | null;
  productos: ProductoDeInteres[];
  pedido: { id: string; estado: string; totalCentavos: number | null; moneda: string } | null;
  suscripciones: SuscripcionDelChat[];
  trato: EstadoTrato | null;
  /** null hasta que el asistente lo calcule (cada pocos mensajes). */
  analisis: AnalisisVenta | null;
};

/** Lo que manda el panel al marcar el trato. Los precios los pone la API. */
export type CambioDeTrato = {
  estado: EstadoTrato;
  items?: Array<{ productoId: string; cantidad: number }>;
  formaPago?: "efectivo" | "cuotas";
  cuotas?: number;
};

export type ListaChats = {
  chats: ChatResumen[];
  cuenta: { todos: number; asistente: number; humana: number };
  /** Tus etiquetas manuales: filtros de la lista y lo que se puede poner en un chat. */
  etiquetas: EtiquetaChat[];
  /** Las etiquetas automáticas de Trato que prendiste (además de Todos, Vos y Bot). */
  etiquetasTrato: EtiquetaTrato[];
};

export type DetalleChat = {
  chat: ChatResumen;
  mensajes: MensajeChat[];
  /** Por la API oficial: "cerrada" si pasaron 24 h y hace falta una plantilla. null si no aplica. */
  ventana: "abierta" | "cerrada" | null;
  /**
   * El mensaje para retomar que espera su hora. `texto` es cómo saldría con tu
   * plantilla de seguimiento; null si hoy no se puede armar (se muestra `mensaje`).
   */
  seguimiento: { programadoPara: string; mensaje: string; texto: string | null } | null;
};

export async function respuestaJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const cuerpo = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
    const mensaje = Array.isArray(cuerpo?.message) ? cuerpo.message[0] : cuerpo?.message;
    throw new ErrorDeApi(res.status < 500 && mensaje ? mensaje : "No pudimos completar la operación.");
  }
  return (await res.json()) as T;
}

export function postarJson<T>(ruta: string, cuerpo: unknown): Promise<T> {
  return apiFetch(ruta, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  }).then((res) => respuestaJson<T>(res));
}

export function listarChats(): Promise<ListaChats> {
  return apiFetch("/chats").then((res) => respuestaJson<ListaChats>(res));
}

export function obtenerChat(id: string): Promise<DetalleChat> {
  return apiFetch(`/chats/${encodeURIComponent(id)}`).then((res) => respuestaJson<DetalleChat>(res));
}

export function tomarControl(id: string): Promise<{ chat: ChatResumen; contesta: boolean }> {
  return postarJson(`/chats/${encodeURIComponent(id)}/atencion`, { humana: true });
}

/**
 * Le devuelve el chat al bot. `contestar`: que responda lo que el cliente
 * escribió sin respuesta, con la nota como contexto. Si no, espera al
 * próximo mensaje ("Ya lo resolví").
 */
export function devolverAlBot(
  id: string,
  opciones: { contestar: boolean; nota?: string },
): Promise<{ chat: ChatResumen; contesta: boolean }> {
  const nota = opciones.contestar ? opciones.nota?.trim() : undefined;
  return postarJson(`/chats/${encodeURIComponent(id)}/atencion`, {
    humana: false,
    contestar: opciones.contestar,
    ...(nota ? { nota } : {}),
  });
}

export function obtenerIndicadores(): Promise<IndicadoresChats> {
  return apiFetch("/chats/indicadores").then((res) => respuestaJson<IndicadoresChats>(res));
}

export function obtenerFicha(id: string): Promise<FichaChat> {
  return apiFetch(`/chats/${encodeURIComponent(id)}/ficha`).then((res) => respuestaJson<FichaChat>(res));
}

export function cambiarTrato(id: string, cambio: CambioDeTrato): Promise<ChatResumen> {
  return postarJson(`/chats/${encodeURIComponent(id)}/trato`, cambio);
}

/** El link de Mercado Pago para que el cliente contrate una suscripción. No se lo manda: lo copia el dueño. */
export function pedirLinkSuscripcion(id: string, pedido: PedidoLinkSuscripcion): Promise<SuscripcionDelChat> {
  return postarJson(`/chats/${encodeURIComponent(id)}/suscripciones`, pedido);
}

/** Las etiquetas manuales que quedan en el chat (reemplaza las que tenía). */
export function etiquetarChat(id: string, etiquetaIds: string[]): Promise<ChatResumen> {
  return apiFetch(`/chats/${encodeURIComponent(id)}/etiquetas`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ etiquetaIds }),
  }).then((res) => respuestaJson<ChatResumen>(res));
}

/** Cancela el mensaje para retomar que espera su hora. Devuelve el chat actualizado. */
export function cancelarSeguimiento(id: string): Promise<DetalleChat> {
  return apiFetch(`/chats/${encodeURIComponent(id)}/seguimiento`, { method: "DELETE" }).then((res) =>
    respuestaJson<DetalleChat>(res),
  );
}

/** `clave` evita mandarlo dos veces si se reintenta: la misma clave para el mismo mensaje. */
export function enviarMensaje(id: string, texto: string, clave: string): Promise<MensajeChat> {
  return postarJson(`/chats/${encodeURIComponent(id)}/mensajes`, { texto, clave });
}

/** Una foto o un documento con pie. `clave`, como en `enviarMensaje`. */
export function enviarAdjunto(id: string, adjunto: AdjuntoBorrador, texto: string, clave: string): Promise<MensajeChat> {
  const datos = new FormData();
  // Los campos de texto antes que el archivo: así la API los tiene al recibirlo.
  datos.append("clave", clave);
  datos.append("nombre", adjunto.nombre);
  if (texto) datos.append("texto", texto);
  datos.append("archivo", adjunto.archivo, adjunto.tipo === "imagen" ? "foto.jpg" : "documento");
  return apiFetch(`/chats/${encodeURIComponent(id)}/adjuntos`, { method: "POST", body: datos }).then((res) => {
    if (res.status === 413) throw new ErrorDeApi("El archivo pesa demasiado para mandarlo.");
    return respuestaJson<MensajeChat>(res);
  });
}

function extensionDe(nombre: string): string {
  const punto = nombre.lastIndexOf(".");
  return punto > 0 ? nombre.slice(punto + 1).toLowerCase() : "";
}

/**
 * Valida un archivo elegido, pegado o soltado y lo deja listo para mandar. Las
 * fotos se achican en el navegador; lo demás se manda tal cual. La API vuelve
 * a validar todo: esto sólo evita esperar una subida que va a fallar.
 */
export async function prepararAdjunto(archivo: File): Promise<AdjuntoBorrador> {
  if (FORMATOS_FOTO.split(",").includes(archivo.type)) {
    const blob = await achicarParaSubir(archivo);
    if (blob.size > MAX_BYTES_FOTO_CHAT) {
      throw new ErrorDeApi(`La foto pesa demasiado: el máximo es ${MAX_BYTES_FOTO_CHAT / 1024 / 1024} MB.`);
    }
    return { tipo: "imagen", archivo: blob, nombre: archivo.name || "foto.jpg" };
  }
  if (archivo.type.startsWith("image/") || archivo.type.startsWith("video/")) {
    throw new ErrorDeApi("La foto tiene que ser JPG, PNG o WebP.");
  }
  if (!(EXTENSIONES_DOCUMENTO as readonly string[]).includes(extensionDe(archivo.name))) {
    throw new ErrorDeApi("Ese tipo de archivo no se puede mandar por WhatsApp. Probá con PDF, Word, Excel, PowerPoint o texto.");
  }
  if (archivo.size > MAX_BYTES_DOCUMENTO) {
    throw new ErrorDeApi(`El archivo pesa demasiado: el máximo es ${MAX_BYTES_DOCUMENTO / 1024 / 1024} MB.`);
  }
  return { tipo: "documento", archivo, nombre: archivo.name };
}

/** "240 KB", "1,2 MB". */
export function pesoLegible(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString("es-AR", { maximumFractionDigits: 1 })} MB`;
}

// --- Cómo se muestra ------------------------------------------------------------------

/** El nombre que dio el cliente; si no, su número; si tampoco, algo genérico. */
export function nombreDe(chat: Pick<ChatResumen, "nombre" | "telefono">): string {
  if (chat.nombre) return chat.nombre;
  if (chat.telefono) return `+${chat.telefono}`;
  return "Cliente sin número";
}

/** "CG" para Carla Giménez; "#" si todavía no dio su nombre. */
export function inicialesDe(chat: Pick<ChatResumen, "nombre">): string {
  const palabras = chat.nombre?.trim().split(/\s+/).filter(Boolean) ?? [];
  const elegidas = palabras.length > 1 ? [palabras[0]!, palabras.at(-1)!] : palabras;
  return elegidas.map((palabra) => [...palabra][0]!.toUpperCase()).join("") || "#";
}

const ZONA = "America/Argentina/Buenos_Aires";
const HORA = new Intl.DateTimeFormat("es-AR", { timeZone: ZONA, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const DIA = new Intl.DateTimeFormat("es-AR", { timeZone: ZONA, day: "numeric", month: "short" });
const TURNO = new Intl.DateTimeFormat("es-AR", { timeZone: ZONA, weekday: "short", day: "numeric" });
const CLAVE_DIA = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA });

const DIA_SEGUIMIENTO = new Intl.DateTimeFormat("es-AR", { timeZone: ZONA, weekday: "long", day: "numeric", month: "numeric" });

/**
 * Cuándo sale un mensaje para retomar, en hora argentina: "el jueves 17/12 a las 10:00".
 * Con `corto`, "jue 17/12 a las 10:00" para la lista.
 */
export function cuandoSale(iso: string, corto = false): string {
  const fecha = new Date(iso);
  const partes = Object.fromEntries(DIA_SEGUIMIENTO.formatToParts(fecha).map((parte) => [parte.type, parte.value]));
  const dia = corto ? partes.weekday!.slice(0, 3) : `el ${partes.weekday}`;
  return `${dia} ${partes.day}/${partes.month} a las ${HORA.format(fecha)}`;
}

/** "10:42" si es de hoy, "Ayer" o "3 nov." si no. */
export function horaCorta(iso: string, ahora: Date = new Date()): string {
  const fecha = new Date(iso);
  const dia = CLAVE_DIA.format(fecha);
  if (dia === CLAVE_DIA.format(ahora)) return HORA.format(fecha);
  if (dia === CLAVE_DIA.format(new Date(ahora.getTime() - 24 * 60 * 60_000))) return "Ayer";
  return DIA.format(fecha);
}

export function horaDeMensaje(iso: string, ahora: Date = new Date()): string {
  const fecha = new Date(iso);
  const hora = HORA.format(fecha);
  return CLAVE_DIA.format(fecha) === CLAVE_DIA.format(ahora) ? hora : `${horaCorta(iso, ahora)} · ${hora}`;
}

/** El contexto del negocio en una línea: el próximo turno o el pedido abierto. */
export function contextoDe(chat: Pick<ChatResumen, "turno" | "pedido">): string | null {
  if (chat.turno) {
    const fecha = new Date(chat.turno.inicio);
    return `Turno ${TURNO.format(fecha)} · ${HORA.format(fecha)}`;
  }
  if (chat.pedido) {
    const estado = ETIQUETA_ESTADO[chat.pedido.estado as EstadoVenta] ?? chat.pedido.estado;
    return `Pedido · ${estado.toLowerCase()}`;
  }
  return null;
}

// --- Etapa de la venta ----------------------------------------------------------------

export type Tono = "neutral" | "info" | "warning" | "primary" | "success" | "danger";

/** Las etapas en orden, para la etiqueta de cada chat y los filtros. */
export const ETAPAS_VISIBLES = [
  { id: "consulta", label: "Consulta", tono: "neutral" },
  { id: "vio_productos", label: "Vio productos", tono: "info" },
  { id: "eligiendo", label: "Eligiendo", tono: "warning" },
  { id: "lista", label: "Decidido", tono: "warning" },
  { id: "pedido", label: "Trato hecho", tono: "primary" },
  { id: "pagado", label: "Pagado", tono: "success" },
] as const satisfies ReadonlyArray<{ id: EtapaVenta; label: string; tono: Tono }>;

export type EtiquetaVenta = { id: EtapaVenta | "cancelado"; label: string; tono: Tono; paso: number | null };

/**
 * La etiqueta del chat: lo que marcó el dueño (o el último pedido) manda
 * sobre la etapa que registró el asistente. null en cuentas de agenda o en
 * chats todavía sin registrar.
 */
export function etiquetaDeVenta(chat: Pick<ChatResumen, "venta" | "trato">): EtiquetaVenta | null {
  if (chat.trato === "cancelado") return { id: "cancelado", label: "Cancelado", tono: "danger", paso: null };
  const etapa: EtapaVenta | null =
    chat.trato === "pagado" ? "pagado" : chat.trato === "hecho" ? "pedido" : (chat.venta?.etapa ?? null);
  if (!etapa) return null;
  const indice = ETAPAS_VISIBLES.findIndex((visible) => visible.id === etapa);
  const visible = ETAPAS_VISIBLES[indice];
  return visible ? { id: visible.id, label: visible.label, tono: visible.tono, paso: indice + 1 } : null;
}

/** "Abandonado" cuando corresponde; nada si está activo, estancado o cerrado (la lista no marca los estancados). */
export function demoraDe(chat: Pick<ChatResumen, "venta" | "trato">): string | null {
  if (!chat.venta || chat.trato) return null;
  if (chat.venta.estado === "abandonado") return "Abandonado";
  return null;
}
