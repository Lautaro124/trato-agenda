"use client";

import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from "react";
import { AvatarChat } from "@/components/chats/AvatarChat";
import { EtiquetaManual, etiquetasDelChat, SelectorEtiquetas } from "@/components/chats/EtiquetasChat";
import { SelectorEmojis } from "@/components/chats/SelectorEmojis";
import { Button } from "@/components/ui/Button";
import {
  contextoDe,
  MOTIVOS,
  motivoVisible,
  cuandoSale,
  etiquetaDeVenta,
  EXTENSIONES_DOCUMENTO,
  horaDeMensaje,
  LARGO_MAX_MENSAJE,
  nombreDe,
  pesoLegible,
  prepararAdjunto,
  type AdjuntoBorrador,
  type AdjuntoEnviado,
  type DetalleChat,
  type MensajeChat,
} from "@/lib/chats";
import { cn } from "@/lib/cn";
import type { EtiquetaChat } from "@/lib/etiquetas";
import { FORMATOS_FOTO, urlImagenEnviada, type ImagenEnviada } from "@/lib/imagenes";
import { ErrorDeApi } from "@/lib/productos";
import { vendeServicios } from "@/lib/rubro";
import { useSession } from "@/lib/session";

/** Una foto que el bot le mandó al cliente, con su pie. Si ya no existe (producto borrado), queda sólo el pie. */
function FotoEnviada({ imagen }: { imagen: ImagenEnviada }) {
  const [rota, setRota] = useState(false);
  return (
    <span className="flex min-w-0 flex-col gap-1">
      {rota ? (
        <span className="flex aspect-square items-center justify-center rounded-md bg-sunken text-xs text-ink-secondary">
          Foto no disponible
        </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- viene de la API con la cookie de sesión; el optimizador de Next no la tiene
        <img
          src={urlImagenEnviada(imagen)}
          alt={imagen.leyenda ? `Foto enviada: ${imagen.leyenda}` : "Foto enviada"}
          loading="lazy"
          onError={() => setRota(true)}
          className="aspect-square w-full rounded-md bg-sunken object-cover"
        />
      )}
      {imagen.leyenda && <span className="text-xs break-words whitespace-pre-line text-ink-secondary">{imagen.leyenda}</span>}
    </span>
  );
}

const BURBUJA: Record<MensajeChat["de"], string> = {
  cliente: "self-start rounded-bl-[4px] bg-card",
  asistente: "self-end rounded-br-[4px] bg-accent-subtle",
  dueno: "self-end rounded-br-[4px] bg-primary-subtle",
};
/**
 * El texto en párrafos: una línea en blanco separa con un respiro corto en
 * vez de un renglón vacío entero, que en pantallas chicas comía la mitad del chat.
 */
function parrafos(texto: string | null | undefined): { texto: string; desde: number }[] {
  if (!texto) return [];
  // `desde` (dónde empieza en el mensaje) sirve de key estable, aunque dos párrafos digan lo mismo.
  const resultado: { texto: string; desde: number }[] = [];
  let desde = 0;
  for (const separador of texto.matchAll(/\n[ \t]*\n\s*/g)) {
    const parrafo = texto.slice(desde, separador.index).trim();
    if (parrafo) resultado.push({ texto: parrafo, desde });
    desde = separador.index + separador[0].length;
  }
  const ultimo = texto.slice(desde).trim();
  if (ultimo) resultado.push({ texto: ultimo, desde });
  return resultado;
}

const AUTOR: Record<Exclude<MensajeChat["de"], "cliente">, { texto: string; color: string }> = {
  asistente: { texto: "Bot", color: "text-success-text" },
  dueno: { texto: "Vos", color: "text-primary-active" },
};

/**
 * Un chat, como en WhatsApp: arriba con quién hablás, quién contesta (y, si
 * sos vos, el botón para devolverlo al bot) y lo principal de la venta; abajo,
 * tomar el control o escribir.
 */
export function Conversacion({
  detalle,
  trabajando,
  enviando,
  onVolver,
  onTomar,
  onDevolver,
  onEnviar,
  onPlantilla,
  etiquetas,
  onEtiquetar,
  onCancelarSeguimiento,
  tira,
  onDatos,
}: Readonly<{
  detalle: DetalleChat;
  trabajando: boolean;
  enviando: boolean;
  /** Cierra el chat: con poco ancho vuelve a la lista; con columnas, deja ver los indicadores. */
  onVolver: () => void;
  onTomar: () => void;
  onDevolver: () => void;
  /** Devuelve true si salió, para limpiar lo escrito. Con adjunto, el texto va como pie. */
  onEnviar: (texto: string, adjunto?: AdjuntoBorrador) => Promise<boolean>;
  /** Abre las plantillas de WhatsApp. Sólo en cuentas que las tienen. */
  onPlantilla?: () => void;
  /** Todas tus etiquetas manuales, para ponerlas o sacarlas del chat. */
  etiquetas: EtiquetaChat[];
  onEtiquetar: (ids: string[]) => void;
  /** Cancela el mensaje para retomar que espera su hora. */
  onCancelarSeguimiento: () => void;
  /** Lo principal de la venta en una línea, cuando los datos no están a la vista. */
  tira?: ReactNode;
  /** Muestra los datos de la venta al tocar el nombre. */
  onDatos?: () => void;
}>) {
  const { chat, mensajes, ventana, seguimiento } = detalle;
  const motivo = motivoVisible(chat.motivo, vendeServicios(useSession().user));
  const nombre = nombreDe(chat);
  const contexto = contextoDe(chat);
  const etiqueta = etiquetaDeVenta(chat);
  const esVos = chat.atencion === "humana";
  const puestas = etiquetasDelChat(chat.etiquetas, etiquetas);
  const [borrador, setBorrador] = useState("");
  const [adjunto, setAdjunto] = useState<AdjuntoBorrador | null>(null);
  const [problema, setProblema] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<"emojis" | "adjuntar" | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const historial = useRef<HTMLDivElement>(null);
  const compositor = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const elegirFoto = useRef<HTMLInputElement>(null);
  const elegirDocumento = useRef<HTMLInputElement>(null);
  const ultimo = mensajes.at(-1)?.id;
  const puedeEscribir = esVos && ventana !== "cerrada";

  // Los paneles de emojis y de adjuntar se cierran con Escape o tocando afuera.
  useEffect(() => {
    if (!abierto) return;
    const alTocar = (e: PointerEvent) => {
      if (!compositor.current?.contains(e.target as Node)) setAbierto(null);
    };
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAbierto(null);
    };
    document.addEventListener("pointerdown", alTocar);
    document.addEventListener("keydown", alTeclear);
    return () => {
      document.removeEventListener("pointerdown", alTocar);
      document.removeEventListener("keydown", alTeclear);
    };
  }, [abierto]);

  const adjuntar = async (archivo: File | undefined) => {
    setAbierto(null);
    if (!archivo) return;
    try {
      setAdjunto(await prepararAdjunto(archivo));
      setProblema(null);
    } catch (err) {
      setProblema(err instanceof ErrorDeApi ? err.message : "No pudimos leer ese archivo. Probá con otro.");
    }
  };

  /** El emoji va donde está el cursor, y el cursor queda después del emoji. */
  const ponerEmoji = (emoji: string) => {
    const el = campo.current;
    const desde = el?.selectionStart ?? borrador.length;
    const hasta = el?.selectionEnd ?? borrador.length;
    const nuevo = borrador.slice(0, desde) + emoji + borrador.slice(hasta);
    if (nuevo.length > LARGO_MAX_MENSAJE) return;
    setBorrador(nuevo);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(desde + emoji.length, desde + emoji.length);
    });
  };

  /** Pegar una imagen (una captura, una foto copiada) la adjunta; el texto se pega como siempre. */
  const alPegar = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const archivo = Array.from(e.clipboardData.files)[0];
    if (!archivo) return;
    e.preventDefault();
    void adjuntar(archivo);
  };

  const conArchivos = (e: DragEvent) => puedeEscribir && Array.from(e.dataTransfer.types).includes("Files");
  const alArrastrar = (e: DragEvent<HTMLElement>) => {
    if (!conArchivos(e)) return;
    e.preventDefault();
    setArrastrando(true);
  };
  const alSalir = (e: DragEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastrando(false);
  };
  const alSoltar = (e: DragEvent<HTMLElement>) => {
    if (!conArchivos(e)) return;
    e.preventDefault();
    setArrastrando(false);
    void adjuntar(e.dataTransfer.files[0]);
  };

  // Al abrir un chat o llegar un mensaje, se ve el último.
  useEffect(() => {
    const el = historial.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.id, ultimo, seguimiento?.programadoPara]);

  const enviar = async () => {
    const texto = borrador.trim();
    if ((!texto && !adjunto) || enviando) return;
    setAbierto(null);
    if (await onEnviar(texto, adjunto ?? undefined)) {
      setBorrador("");
      setAdjunto(null);
      setProblema(null);
    }
  };

  // La etapa ya está en la tira cuando se muestra; si no, se lee acá.
  const subtitulo = [
    esVos ? "Contestás vos" : "Contesta el bot",
    tira ? null : etiqueta?.label,
    contexto,
    chat.nombre && chat.telefono ? `+${chat.telefono}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <section
      aria-label={`Chat con ${nombre}`}
      onDragOver={alArrastrar}
      onDragLeave={alSalir}
      onDrop={alSoltar}
      className="relative flex min-h-0 flex-1 flex-col bg-page"
    >
      {arrastrando && (
        <div className="pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center gap-2.5 rounded-md border-2 border-dashed border-primary bg-primary-subtle/95 text-primary-active">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <path d="m17 8-5-5-5 5" />
            <path d="M12 3v12" />
          </svg>
          <p className="text-base font-bold">Soltá el archivo para adjuntarlo</p>
          <p className="text-[13px]">Se manda recién cuando tocás Enviar</p>
        </div>
      )}
      <header className="relative z-10 flex-none border-b border-line bg-card">
        <div className="flex min-h-[60px] items-center gap-0.5 py-1.5 pr-2 pl-1">
          {/* Con una sola columna vuelve a la lista; con lista y chat lado a lado, lo cierra y vuelven los indicadores. */}
          <button
            type="button"
            onClick={onVolver}
            aria-label="Volver a los chats"
            // Mismo corte (`md`) que las columnas de BandejaChats.
            className="grid size-11 flex-none cursor-pointer place-items-center rounded-full text-ink hover:bg-sunken md:hidden"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          <button
            type="button"
            onClick={onVolver}
            aria-label="Cerrar el chat"
            title="Cerrar el chat"
            className="hidden size-11 flex-none cursor-pointer place-items-center rounded-full text-ink-secondary hover:bg-sunken hover:text-ink md:grid"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
          <div className="relative flex min-h-11 min-w-0 flex-1 items-center gap-2.5">
            <AvatarChat chat={chat} motivo={motivo ?? undefined} className="size-10 text-[15px]" marca="size-4" />
            <div className="flex min-w-0 flex-1 flex-col">
              <h2 className="truncate font-display text-[16px] leading-[1.3] font-bold text-ink">
                {onDatos ? (
                  // El toque vale en todo el bloque (foto, nombre y estado), como en WhatsApp.
                  <button type="button" title="Ver los datos de la venta" onClick={onDatos} className="block max-w-full cursor-pointer truncate after:absolute after:inset-0">
                    {nombre}
                  </button>
                ) : (
                  nombre
                )}
              </h2>
              <p className="truncate text-[12.5px] text-ink-secondary" title={motivo ? MOTIVOS[motivo].descripcion : undefined}>
                {motivo && (
                  <>
                    <span className={cn("font-bold", MOTIVOS[motivo].texto)}>{MOTIVOS[motivo].label}</span>
                    {" · "}
                  </>
                )}
                {subtitulo}
              </p>
            </div>
          </div>

          <div data-tutorial="control-chat" className="flex flex-none items-center gap-1">
            <SelectorEtiquetas
              etiquetas={etiquetas}
              puestas={puestas.map((etiqueta) => etiqueta.id)}
              trabajando={trabajando}
              onCambiar={onEtiquetar}
            />
            {esVos && (
              <button
                type="button"
                disabled={trabajando}
                onClick={onDevolver}
                title="Devolver al bot"
                className="group flex h-11 cursor-pointer items-center disabled:cursor-default disabled:opacity-60"
              >
                <span className="inline-flex h-[34px] items-center gap-1.5 rounded-full bg-accent-subtle px-3 text-[13px] font-bold whitespace-nowrap text-success-text group-hover:bg-[var(--color-primitive-green-100)]">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <rect x="4" y="8" width="16" height="12" rx="3" />
                    <path d="M12 4v4M9 14h.01M15 14h.01" />
                  </svg>
                  {/* En una tableta con el menú desplegado el nombre necesita el lugar: queda el ícono. */}
                  <span className="md:max-lg:sr-only">
                    Devolver<span className="max-xl:sr-only"> al bot</span>
                  </span>
                </span>
              </button>
            )}
          </div>
        </div>
        {tira}
      </header>

      {esVos && (
        <p className="flex-none bg-primary-subtle px-4 py-1.5 text-center text-[12.5px] font-bold text-primary-active">
          El bot está en pausa en este chat hasta que lo devuelvas.
        </p>
      )}

      <div ref={historial} className="flex min-h-0 flex-1 flex-col gap-[3px] overflow-y-auto px-3 py-3.5">
        {/* Con pocos mensajes, quedan abajo, cerca de donde se escribe. */}
        <div aria-hidden className="mt-auto" />
        {puestas.length > 0 && (
          <ul aria-label="Etiquetas del chat" className="mb-2 flex flex-wrap justify-center gap-1.5">
            {puestas.map((etiqueta) => (
              <li key={etiqueta.id} className="max-w-full">
                <EtiquetaManual etiqueta={etiqueta} />
              </li>
            ))}
          </ul>
        )}
        {mensajes.length === 0 && <p className="m-auto text-sm text-ink-secondary">Todavía no hay mensajes de texto.</p>}
        {mensajes.map((mensaje, indice) => {
          // Como en WhatsApp: los mensajes seguidos del mismo autor van juntos y el autor se nombra una vez.
          const abreGrupo = mensajes[indice - 1]?.de !== mensaje.de;
          const hora = horaDeMensaje(mensaje.createdAt);
          return (
            <div
              key={mensaje.id}
              className={cn(
                "relative max-w-[82%] rounded-lg px-[11px] py-[7px] text-[15px] leading-[1.4] shadow-[0_1px_2px_rgba(44,44,42,0.08)]",
                BURBUJA[mensaje.de],
                abreGrupo && indice > 0 && "mt-2",
              )}
            >
              {abreGrupo && mensaje.de !== "cliente" && (
                <span className={cn("block text-xs font-bold", AUTOR[mensaje.de].color)}>{AUTOR[mensaje.de].texto}</span>
              )}
              {mensaje.imagenes && mensaje.imagenes.length > 0 && (
                <span className="mt-1 mb-1 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {mensaje.imagenes.map((imagen) => (
                    <FotoEnviada key={urlImagenEnviada(imagen)} imagen={imagen} />
                  ))}
                </span>
              )}
              {mensaje.adjunto && <AdjuntoEnHistorial adjunto={mensaje.adjunto} />}
              {parrafos(mensaje.texto).map((parrafo, i, todos) => (
                <span key={parrafo.desde} className={cn("block break-words whitespace-pre-line", i > 0 && "mt-1")}>
                  {parrafo.texto}
                  {/* Reserva el lugar de la hora en el último renglón, así no ocupa uno propio. */}
                  {i === todos.length - 1 && (
                    <span aria-hidden className="invisible ml-2 text-[11px]">
                      {hora}
                    </span>
                  )}
                </span>
              ))}
              {!mensaje.texto && <span aria-hidden className="block h-3" />}
              <span className="absolute right-[11px] bottom-1.5 text-[11px] leading-none text-ink-secondary">{hora}</span>
            </div>
          );
        })}
        {seguimiento && (
          <EnEspera
            seguimiento={seguimiento}
            nombre={chat.nombre}
            trabajando={trabajando}
            onCancelar={onCancelarSeguimiento}
          />
        )}
      </div>

      <div className="flex-none bg-sunken px-2 pt-1.5 pb-[max(10px,env(safe-area-inset-bottom))]">
        {esVos && ventana === "cerrada" && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-1.5 pt-1">
            <p className="flex-1 basis-44 text-[13px] leading-[1.45] text-ink-secondary">
              Pasaron más de 24 horas desde su último mensaje.{" "}
              {onPlantilla
                ? "Hasta que te responda, WhatsApp sólo permite mandarle una plantilla."
                : "WhatsApp no permite escribirle hasta que te responda."}
            </p>
            {onPlantilla && (
              <Button className="min-h-11" onClick={onPlantilla}>
                Mandar plantilla
              </Button>
            )}
          </div>
        )}
        {puedeEscribir && (
          <div ref={compositor} className="relative">
            {abierto === "emojis" && <SelectorEmojis onElegir={ponerEmoji} />}
            {abierto === "adjuntar" && (
              <MenuAdjuntar
                onFoto={() => elegirFoto.current?.click()}
                onDocumento={() => elegirDocumento.current?.click()}
              />
            )}
            {problema && (
              <p role="alert" className="mb-2 flex items-start gap-2 rounded-sm bg-danger-subtle px-2.5 py-2 text-[13px] font-semibold text-danger-text">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden className="mt-px flex-none">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M12 8v4M12 16h.01" />
                </svg>
                <span className="flex-1">{problema}</span>
              </p>
            )}
            {adjunto && (
              <VistaAdjunto key={adjuntoKey(adjunto)} adjunto={adjunto} onQuitar={() => setAdjunto(null)} />
            )}
            <form
              className="flex items-end gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                void enviar();
              }}
            >
              <div className="flex min-w-0 flex-1 items-end rounded-[24px] border border-line bg-card px-0.5 focus-within:border-line-strong">
              <BotonCompositor
                etiqueta="Emojis"
                abierto={abierto === "emojis"}
                onClick={() => setAbierto(abierto === "emojis" ? null : "emojis")}
              >
                <circle cx="12" cy="12" r="10" />
                <path d="M8 14s1.5 2 4 2 4-2 4-2" />
                <path d="M9 9h.01M15 9h.01" />
              </BotonCompositor>
              <label className="min-w-0 flex-1">
                <span className="sr-only">Tu mensaje para {nombre}</span>
                <textarea
                  ref={campo}
                  rows={1}
                  maxLength={LARGO_MAX_MENSAJE}
                  value={borrador}
                  onChange={(e) => setBorrador(e.target.value)}
                  onPaste={alPegar}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void enviar();
                    }
                  }}
                  placeholder={adjunto ? "Agregá un comentario… (opcional)" : "Escribí tu respuesta"}
                  className="field-sizing-content block max-h-32 min-h-[46px] w-full resize-none bg-transparent px-1 py-3 text-[16px] leading-[1.35] text-ink outline-none md:text-[15px]"
                />
              </label>
              <BotonCompositor
                etiqueta="Adjuntar foto o archivo"
                abierto={abierto === "adjuntar"}
                onClick={() => setAbierto(abierto === "adjuntar" ? null : "adjuntar")}
              >
                <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
              </BotonCompositor>
              </div>
              <button
                type="submit"
                aria-label="Enviar mensaje"
                disabled={enviando || (!borrador.trim() && !adjunto)}
                className="grid size-12 flex-none cursor-pointer place-items-center rounded-full bg-primary-hover text-primary-on hover:bg-primary-active disabled:cursor-default disabled:opacity-40"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M22 2 11 13" />
                  <path d="M22 2 15 22l-4-9-9-4 20-7z" />
                </svg>
              </button>
            </form>
            <input
              ref={elegirFoto}
              type="file"
              accept={FORMATOS_FOTO}
              tabIndex={-1}
              aria-hidden
              className="hidden"
              onChange={(e) => {
                void adjuntar(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <input
              ref={elegirDocumento}
              type="file"
              accept={EXTENSIONES_DOCUMENTO.map((ext) => `.${ext}`).join(",")}
              tabIndex={-1}
              aria-hidden
              className="hidden"
              onChange={(e) => {
                void adjuntar(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
        )}
        {!esVos && (
          <div className="flex items-center justify-between gap-3 px-1.5 pt-0.5">
            <p className="flex-1 text-[13px] leading-[1.35] text-ink-secondary">El bot está contestando este chat.</p>
            <button
              type="button"
              disabled={trabajando}
              onClick={onTomar}
              className="min-h-11 flex-none cursor-pointer rounded-full bg-primary-hover px-[18px] text-[14.5px] font-bold text-primary-on hover:bg-primary-active disabled:cursor-default disabled:opacity-60"
            >
              Tomar el control
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

/** Un botón de 44 px adentro de la caja del mensaje. */
function BotonCompositor({
  etiqueta,
  abierto,
  onClick,
  children,
}: Readonly<{ etiqueta: string; abierto: boolean; onClick: () => void; children: ReactNode }>) {
  return (
    <button
      type="button"
      aria-label={etiqueta}
      title={etiqueta}
      aria-expanded={abierto}
      onClick={onClick}
      className={cn(
        "grid size-11 flex-none cursor-pointer place-items-center rounded-full",
        abierto ? "bg-primary-subtle text-primary-active" : "text-ink-secondary hover:bg-sunken hover:text-ink",
      )}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {children}
      </svg>
    </button>
  );
}

function IconoFoto({ tamano = 18 }: Readonly<{ tamano?: number }>) {
  return (
    <svg width={tamano} height={tamano} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21" />
    </svg>
  );
}

function IconoDocumento() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="M16 13H8M16 17H8" />
    </svg>
  );
}

/** Dos opciones, porque WhatsApp las manda distinto: la foto se ve en el chat y el documento llega como archivo. */
function MenuAdjuntar({ onFoto, onDocumento }: Readonly<{ onFoto: () => void; onDocumento: () => void }>) {
  const opcion = "flex min-h-[52px] w-full cursor-pointer items-center gap-3 rounded-sm px-2.5 py-1.5 text-left hover:bg-sunken";
  return (
    <fieldset className="absolute right-0 bottom-[calc(100%+8px)] z-20 m-0 w-[280px] min-w-0 rounded-lg border border-line bg-card p-1.5 shadow-[var(--ds-shadow-lg)]">
      <legend className="sr-only">Adjuntar</legend>
      <button type="button" className={opcion} onClick={onFoto}>
        <span className="grid size-9 flex-none place-items-center rounded-sm bg-primary-subtle text-primary-active">
          <IconoFoto />
        </span>
        <span className="flex flex-col">
          <span className="text-sm font-semibold text-ink">Foto</span>
          <span className="text-xs text-ink-secondary">JPG, PNG o WebP</span>
        </span>
      </button>
      <button type="button" className={opcion} onClick={onDocumento}>
        <span className="grid size-9 flex-none place-items-center rounded-sm bg-[var(--color-semantic-info-subtle)] text-[var(--color-semantic-info-text)]">
          <IconoDocumento />
        </span>
        <span className="flex flex-col">
          <span className="text-sm font-semibold text-ink">Documento</span>
          <span className="text-xs text-ink-secondary">PDF, Word, Excel u otro, hasta 10 MB</span>
        </span>
      </button>
    </fieldset>
  );
}

/** Cambia con cada archivo nuevo: así la vista previa se arma de cero y libera la anterior. */
function adjuntoKey(adjunto: AdjuntoBorrador): string {
  return `${adjunto.tipo}:${adjunto.nombre}:${adjunto.archivo.size}`;
}

/** Lo que está por salir: miniatura de la foto o el nombre del documento, con su ✕. */
function VistaAdjunto({ adjunto, onQuitar }: Readonly<{ adjunto: AdjuntoBorrador; onQuitar: () => void }>) {
  const [url] = useState(() => (adjunto.tipo === "imagen" ? URL.createObjectURL(adjunto.archivo) : null));
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);
  return (
    <div className="relative mt-1.5 mb-2 inline-flex max-w-full">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:), no pasa por el optimizador
        <img src={url} alt={`Foto para enviar: ${adjunto.nombre}`} className="size-16 rounded-sm bg-sunken object-cover" />
      ) : (
        <span className="flex h-16 max-w-full min-w-0 items-center gap-2.5 rounded-sm border border-line bg-page py-0 pr-9 pl-2.5">
          <span className="grid size-9 flex-none place-items-center rounded-sm bg-[var(--color-semantic-info-subtle)] text-[var(--color-semantic-info-text)]">
            <IconoDocumento />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-[13.5px] font-semibold text-ink">{adjunto.nombre}</span>
            <span className="text-xs text-ink-secondary">{pesoLegible(adjunto.archivo.size)}</span>
          </span>
        </span>
      )}
      <button
        type="button"
        onClick={onQuitar}
        aria-label={`Quitar ${adjunto.nombre}`}
        className="absolute -top-1.5 -right-1.5 grid size-6 cursor-pointer place-items-center rounded-full bg-ink text-card hover:bg-ink-secondary"
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden>
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}

/** Lo que adjuntaste, en el historial. El archivo no se guarda: se muestra el tipo y el nombre. */
function AdjuntoEnHistorial({ adjunto }: Readonly<{ adjunto: AdjuntoEnviado }>) {
  const esFoto = adjunto.tipo === "imagen";
  return (
    <span className="mt-1 mb-1 flex max-w-full min-w-0 items-center gap-2.5 rounded-md bg-card/70 px-2.5 py-2">
      <span
        className={cn(
          "grid size-9 flex-none place-items-center rounded-sm",
          esFoto ? "bg-primary-subtle text-primary-active" : "bg-[var(--color-semantic-info-subtle)] text-[var(--color-semantic-info-text)]",
        )}
      >
        {esFoto ? <IconoFoto /> : <IconoDocumento />}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-[13.5px] font-semibold">{esFoto ? "Foto enviada" : "Documento enviado"}</span>
        {adjunto.nombre && <span className="truncate text-xs text-ink-secondary">{adjunto.nombre}</span>}
      </span>
    </span>
  );
}

function Reloj() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

/**
 * El mensaje para retomar que todavía no salió: va al final del chat, con
 * borde punteado (no es un mensaje enviado), cuándo sale y cómo cancelarlo.
 */
function EnEspera({
  seguimiento,
  nombre,
  trabajando,
  onCancelar,
}: Readonly<{
  seguimiento: NonNullable<DetalleChat["seguimiento"]>;
  nombre: string | null;
  trabajando: boolean;
  onCancelar: () => void;
}>) {
  const { texto, mensaje } = seguimiento;
  // Con la plantilla armada, lo propio de este cliente se destaca dentro del texto fijo.
  const desde = texto ? texto.indexOf(mensaje) : -1;
  return (
    <section aria-label="Mensaje en espera" className="mt-3.5 flex flex-col gap-1">
      <p className="flex items-center gap-2.5 text-xs font-bold text-[var(--color-semantic-info-text)]">
        <span aria-hidden className="flex-1 border-t border-dashed border-[var(--color-semantic-info-default)] opacity-40" />
        <span className="inline-flex items-center gap-1.5">
          <Reloj />
          En espera
        </span>
        <span aria-hidden className="flex-1 border-t border-dashed border-[var(--color-semantic-info-default)] opacity-40" />
      </p>
      <div className="flex max-w-[82%] flex-col items-end gap-1.5 self-end">
        <div className="rounded-lg rounded-br-sm border-[1.5px] border-dashed border-[var(--color-semantic-info-default)] bg-card px-[11px] py-[7px] text-[15px] leading-[1.4]">
          <span className="block text-xs font-bold text-[var(--color-semantic-info-text)]">
            {texto ? "Mensaje para retomar · plantilla" : "Mensaje para retomar"}
          </span>
          <span className="block break-words whitespace-pre-line">
            {desde >= 0 && texto ? (
              <>
                {texto.slice(0, desde)}
                <strong className="font-bold">{mensaje}</strong>
                {texto.slice(desde + mensaje.length)}
              </>
            ) : (
              (texto ?? mensaje)
            )}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
          <span className="inline-flex h-[26px] items-center gap-1.5 rounded-full bg-[var(--color-semantic-info-subtle)] px-2.5 text-[12.5px] font-bold text-[var(--color-semantic-info-text)]">
            <Reloj />
            Sale {cuandoSale(seguimiento.programadoPara)}
          </span>
          <button
            type="button"
            disabled={trabajando}
            onClick={onCancelar}
            className="min-h-11 cursor-pointer rounded-sm px-2 text-[13px] font-bold text-link hover:bg-sunken disabled:cursor-default disabled:opacity-60"
          >
            Cancelar envío
          </button>
        </div>
        <p className="text-xs text-ink-secondary">
          Si {nombre ?? "el cliente"} escribe antes o compra, no se manda.
        </p>
      </div>
    </section>
  );
}
