"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { AvatarChat } from "@/components/chats/AvatarChat";
import { etiquetasDelChat, PuntoEtiqueta, RUTA_ETIQUETAS } from "@/components/chats/EtiquetasChat";
import { Badge } from "@/components/ui/Badge";
import {
  ACCIONES,
  contextoDe,
  cuandoSale,
  demoraDe,
  ETAPAS_VISIBLES,
  etiquetaDeVenta,
  horaCorta,
  nombreDe,
  type AtencionChat,
  type ChatResumen,
  type EtapaVenta,
  type ListaChats as Lista,
  MOTIVOS,
  motivoVisible,
  type MotivoChat,
  TEMPERATURAS,
  type Temperatura,
  type Tono,
} from "@/lib/chats";
import { cn } from "@/lib/cn";
import type { EtiquetaChat, EtiquetaTrato } from "@/lib/etiquetas";
import { vendeServicios } from "@/lib/rubro";
import { useSession } from "@/lib/session";

/**
 * De Trato van siempre Todos, Vos y Bot; el resto de lo automático (Necesitan
 * acción, etapas…) se prende en la configuración de etiquetas. Después van tus
 * etiquetas manuales. "Pagado" y "con turno" se eligen desde el indicador de
 * conversión.
 */
export type Filtro =
  | "todos"
  | "accion"
  | AtencionChat
  | EtapaVenta
  | "cancelado"
  | "con_turno"
  | `motivo:${MotivoChat}`
  | `etiqueta:${string}`;

/** El filtro de una etiqueta manual. */
export function filtroDeEtiqueta(id: string): Filtro {
  return `etiqueta:${id}`;
}

/** Los filtros que no tienen chip propio: se muestran sólo mientras están elegidos (vienen de un indicador). */
const FILTROS_DE_INDICADOR: Partial<Record<Filtro, string>> = {
  pagado: "Pagado",
  con_turno: "Con turno",
};

const FILTROS: Array<{ id: Filtro; label: string }> = [
  { id: "todos", label: "Todos" },
  { id: "humana", label: "Vos" },
  { id: "asistente", label: "Bot" },
];

const FILTRO_ACCION: { id: Filtro; label: string } = { id: "accion", label: "Necesitan acción" };

/** Para qué vino: van siempre a la vista, con el punto de su color como las etiquetas. */
const FILTROS_MOTIVO: Array<{ id: Filtro; motivo: MotivoChat }> = (["nuevo", "retener", "soporte"] as const).map((motivo) => ({
  id: `motivo:${motivo}`,
  motivo,
}));

const FILTROS_VENTA: Array<{ id: Filtro; label: string }> = [
  ...ETAPAS_VISIBLES.map((etapa) => ({ id: etapa.id, label: etapa.label })),
  { id: "cancelado", label: "Cancelado" },
];

/** El chip elegido va oscuro; "Necesitan acción" con chats pendientes se resalta para que se vea. */
function estiloDeFiltro(elegido: boolean, resaltado = false): string {
  if (elegido) return "bg-ink text-white";
  if (resaltado) return "bg-primary-subtle text-primary-active group-hover:bg-line";
  return "bg-sunken text-ink-secondary group-hover:bg-line";
}

/** Un filtro de la lista: el botón mide 44 px para el dedo y el chip que se ve, 34. */
function ChipFiltro({
  elegido,
  resaltado,
  title,
  onClick,
  children,
}: Readonly<{ elegido: boolean; resaltado?: boolean; title?: string; onClick: () => void; children: ReactNode }>) {
  return (
    <button type="button" aria-pressed={elegido} title={title} onClick={onClick} className="group flex h-11 flex-none cursor-pointer items-center">
      <span
        className={cn(
          "inline-flex h-[34px] items-center gap-1.5 rounded-full px-3 text-[13.5px] font-bold whitespace-nowrap",
          estiloDeFiltro(elegido, resaltado),
        )}
      >
        {children}
      </span>
    </button>
  );
}

/** Bot o Vos: quién contesta este chat. */
function InsigniaAtencion({ atencion }: Readonly<{ atencion: AtencionChat }>) {
  return atencion === "humana" ? <Badge tone="primary">Vos</Badge> : <Badge tone="success">Bot</Badge>;
}

function vistaPrevia(chat: ChatResumen): string {
  if (!chat.ultimo) return "";
  const quien = chat.ultimo.de === "asistente" ? "Bot: " : chat.ultimo.de === "dueno" ? "Vos: " : "";
  // Un mensaje que fue sólo fotos o un adjunto no tiene texto que mostrar.
  return quien + (chat.ultimo.texto || sinTexto(chat.ultimo));
}

/** Lo que se muestra de un mensaje que fue sólo fotos o un adjunto. */
function sinTexto({ imagenes, adjunto }: NonNullable<ChatResumen["ultimo"]>): string {
  if (adjunto) return adjunto.tipo === "imagen" ? "📷 Foto" : `📎 ${adjunto.nombre || "Documento"}`;
  return imagenes?.length ? "📷 Fotos" : "";
}

/** Normaliza para buscar: sin mayúsculas ni tildes. */
function plano(texto: string): string {
  return texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

function pasaFiltro(chat: ChatResumen, filtro: Filtro): boolean {
  if (filtro === "todos") return true;
  if (filtro === "accion") return chat.accion !== null;
  if (filtro === "asistente" || filtro === "humana") return chat.atencion === filtro;
  if (filtro === "con_turno") return chat.turno !== null;
  if (filtro.startsWith("etiqueta:")) return chat.etiquetas.includes(filtro.slice("etiqueta:".length));
  if (filtro.startsWith("motivo:")) return chat.motivo === filtro.slice("motivo:".length);
  return etiquetaDeVenta(chat)?.id === filtro;
}

export function coincide(chat: ChatResumen, filtro: Filtro, busqueda: string): boolean {
  if (!pasaFiltro(chat, filtro)) return false;
  const q = plano(busqueda.trim());
  if (!q) return true;
  const digitos = q.replace(/\D/g, "");
  return plano(chat.nombre ?? "").includes(q) || (digitos !== "" && (chat.telefono ?? "").includes(digitos));
}

/** La lista de chats con buscador, filtros Todos/Vos/Bot y tus etiquetas, como en WhatsApp. */
export function ListaChats({
  lista,
  filtro,
  busqueda,
  seleccionado,
  resumen,
  vacio,
  onFiltro,
  onBusqueda,
  onElegir,
}: Readonly<{
  /** Los indicadores, cuando van arriba de los chats (con una sola columna). */
  resumen?: ReactNode;
  /** Lo que se muestra si la cuenta todavía no tiene ningún chat. */
  vacio?: ReactNode;
  lista: Lista;
  filtro: Filtro;
  busqueda: string;
  seleccionado: string | null;
  onFiltro: (filtro: Filtro) => void;
  onBusqueda: (texto: string) => void;
  onElegir: (id: string) => void;
}>) {
  const [conTodos, setConTodos] = useState(false);
  const servicios = vendeServicios(useSession().user);
  const cuenta = (id: Filtro): number =>
    id === "todos"
      ? lista.cuenta.todos
      : id === "asistente" || id === "humana"
        ? lista.cuenta[id]
        : lista.chats.filter((chat) => pasaFiltro(chat, id)).length;
  const activas = new Set<EtiquetaTrato>(lista.etiquetasTrato);
  // Lo de ventas se muestra sólo en una cuenta de ventas (los chats traen su etapa, su trato o su análisis).
  const ventas = lista.chats.some(
    (chat) => chat.venta !== null || chat.trato !== null || chat.temperatura !== null || chat.accion !== null,
  );
  const conAccion = ventas && activas.has("necesitan_accion");
  const visibles = lista.chats.filter((chat) => coincide(chat, filtro, busqueda));
  const filtros: Array<{ id: Filtro; label: string }> = [
    FILTROS[0]!,
    ...(conAccion ? [FILTRO_ACCION] : []),
    ...FILTROS.slice(1),
    ...(ventas && activas.has("etapas") ? FILTROS_VENTA : []),
  ];
  const deIndicador = FILTROS_DE_INDICADOR[filtro];
  if (deIndicador && !filtros.some((f) => f.id === filtro)) filtros.push({ id: filtro, label: deIndicador });
  // Plegados quedan los de siempre y el elegido; las etapas y tus etiquetas aparecen con "Más".
  const deSiempre = new Set<Filtro>([...FILTROS, FILTRO_ACCION].map((f) => f.id));
  const seVe = (id: Filtro) => conTodos || filtro === id || deSiempre.has(id);
  const hayMas = lista.etiquetas.length > 0 || filtros.some((f) => !deSiempre.has(f.id));
  const pendientes = lista.chats.filter((chat) => chat.accion !== null).length;
  // En "Todos", lo que necesita al dueño va primero y separado de lo que sigue el bot.
  const grupos =
    conAccion && filtro === "todos" && visibles.some((chat) => chat.accion !== null)
      ? [
          { titulo: "Necesitan acción", chats: visibles.filter((chat) => chat.accion !== null) },
          { titulo: "Los sigue el bot", chats: visibles.filter((chat) => chat.accion === null) },
        ].filter((grupo) => grupo.chats.length > 0)
      : [{ titulo: null, chats: visibles }];

  return (
    <section
      aria-label="Lista de chats"
      data-tutorial="lista-chats"
      className="flex min-h-0 flex-1 flex-col bg-card"
    >
      <div className="flex flex-none flex-col gap-1 px-4 pt-3 pb-1">
        <label className="flex h-11 items-center gap-2.5 rounded-full bg-sunken px-3.5 focus-within:outline-2 focus-within:outline-primary">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden className="text-ink-secondary">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <span className="sr-only">Buscar chat</span>
          <input
            type="search"
            value={busqueda}
            onChange={(e) => onBusqueda(e.target.value)}
            placeholder="Buscar por nombre o teléfono"
            className="min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none md:text-[15px]"
          />
        </label>
        <div
          role="group"
          aria-label="Filtrar chats por quién contesta o por etiqueta"
          data-tutorial="filtro-chats"
          className="flex max-h-[60dvh] flex-wrap gap-x-1.5 overflow-y-auto"
        >
          {filtros.filter(({ id }) => seVe(id)).map(({ id, label }) => (
            <ChipFiltro key={id} elegido={filtro === id} resaltado={id === "accion" && pendientes > 0} onClick={() => onFiltro(id)}>
              {label} {cuenta(id)}
            </ChipFiltro>
          ))}
          {FILTROS_MOTIVO.filter(
            ({ id, motivo }) => filtro === id || (motivo === "soporte" ? cuenta(id) > 0 : motivoVisible(motivo, servicios) !== null),
          ).map(({ id, motivo }) => (
            <ChipFiltro
              key={id}
              elegido={filtro === id}
              title={MOTIVOS[motivo].descripcion}
              onClick={() => onFiltro(filtro === id ? "todos" : id)}
            >
              <span aria-hidden className={cn("size-2 flex-none rounded-full", MOTIVOS[motivo].fondo)} />
              {MOTIVOS[motivo].filtro} {cuenta(id)}
            </ChipFiltro>
          ))}
          {lista.etiquetas.filter((etiqueta) => seVe(filtroDeEtiqueta(etiqueta.id))).map((etiqueta) => {
            const id = filtroDeEtiqueta(etiqueta.id);
            return (
              <ChipFiltro
                key={id}
                elegido={filtro === id}
                title={etiqueta.descripcion ?? undefined}
                onClick={() => onFiltro(filtro === id ? "todos" : id)}
              >
                <PuntoEtiqueta color={etiqueta.color} />
                {etiqueta.nombre} {cuenta(id)}
              </ChipFiltro>
            );
          })}
          {(conTodos || !hayMas) && (
            <Link
              href={RUTA_ETIQUETAS}
              aria-label={lista.etiquetas.length === 0 ? "Crear etiquetas" : "Administrar etiquetas"}
              title={lista.etiquetas.length === 0 ? "Crear etiquetas" : "Administrar etiquetas"}
              className="group flex h-11 flex-none items-center"
            >
              <span className="inline-flex h-[34px] items-center gap-1 rounded-full border border-dashed border-line-strong px-3 text-[13.5px] font-bold whitespace-nowrap text-ink-secondary group-hover:bg-sunken">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" aria-hidden>
                  <path d="M12 5v14M5 12h14" />
                </svg>
                {lista.etiquetas.length === 0 && "Etiquetas"}
              </span>
            </Link>
          )}
          {hayMas && (
            <button
              type="button"
              aria-expanded={conTodos}
              aria-label={conTodos ? "Menos filtros" : "Más filtros"}
              onClick={() => setConTodos(!conTodos)}
              className="group flex h-11 flex-none cursor-pointer items-center"
            >
              <span className="inline-flex h-[34px] items-center gap-1 rounded-full border border-line-strong pr-2.5 pl-3 text-[13.5px] font-bold whitespace-nowrap text-ink group-hover:bg-sunken">
                {conTodos ? "Menos" : "Más"}
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={cn(conTodos && "rotate-180")}>
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </span>
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom)]">
        {resumen}
        {grupos.map((grupo) => (
          <section key={grupo.titulo ?? "todos"} aria-label={grupo.titulo ?? undefined}>
            {grupo.titulo && (
              <h3 className="sticky top-0 z-[1] flex items-baseline justify-between gap-2 border-b border-sunken bg-page px-4 pt-2.5 pb-1.5 text-xs font-bold text-ink-secondary">
                {grupo.titulo} · {grupo.chats.length}
              </h3>
            )}
            <ul>
              {grupo.chats.map((chat) => (
                <FilaChat
                  key={chat.id}
                  chat={chat}
                  etiquetas={etiquetasDelChat(chat.etiquetas, lista.etiquetas)}
                  activas={activas}
                  activo={chat.id === seleccionado}
                  onElegir={onElegir}
                />
              ))}
            </ul>
          </section>
        ))}
        {visibles.length === 0 &&
          (lista.chats.length === 0 && vacio ? (
            vacio
          ) : (
            <p className="px-4 py-8 text-center text-sm text-ink-secondary">
              {lista.chats.length === 0
                ? "Todavía no hay chats. Cuando un cliente le escriba a tu WhatsApp, lo vas a ver acá."
                : "No hay chats en este filtro."}
            </p>
          ))}
      </div>
    </section>
  );
}

/** Qué tan cerca está de comprar: estimado por el asistente. */
export function EtiquetaTemperatura({
  temperatura,
  probabilidad = null,
}: Readonly<{ temperatura: Temperatura; probabilidad?: number | null }>) {
  const { label, tono } = TEMPERATURAS[temperatura];
  return (
    <span className={cn("inline-flex h-[22px] items-center gap-1 rounded-full px-2 text-xs font-bold whitespace-nowrap", TONOS_ETIQUETA[tono])}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z" />
      </svg>
      {label}
      {probabilidad !== null && ` ${probabilidad} %`}
    </span>
  );
}

const TONOS_ETIQUETA: Record<Tono, string> = {
  neutral: "bg-sunken text-ink-secondary",
  info: "bg-[var(--color-semantic-info-subtle)] text-[var(--color-semantic-info-text)]",
  warning: "bg-warning-subtle text-warning-text",
  primary: "bg-primary-subtle text-primary-active",
  success: "bg-success-subtle text-success-text",
  danger: "bg-danger-subtle text-danger-text",
};

/** Con "Necesitan acción" se ve el motivo (te espera o lista para cerrar); si no, sólo "Te espera" si está prendido. */
function accionVisible(chat: ChatResumen, activas: ReadonlySet<EtiquetaTrato>): { label: string; tono: Tono } | null {
  if (activas.has("necesitan_accion") && chat.accion) return ACCIONES[chat.accion];
  if (activas.has("te_espera") && chat.teEspera) return ACCIONES.te_espera;
  return null;
}

/** La marca de la derecha: lo que te pide el chat; si no pide nada, quién contesta. */
const MARCA_ACCION: Record<Tono, string> = {
  neutral: "bg-ink-secondary",
  info: "bg-[var(--color-semantic-info-text)]",
  warning: "bg-warning-text",
  primary: "bg-primary-hover",
  success: "bg-success-text",
  danger: "bg-danger-text",
};

function FilaChat({
  chat,
  etiquetas,
  activas,
  activo,
  onElegir,
}: Readonly<{
  chat: ChatResumen;
  etiquetas: EtiquetaChat[];
  /** Las etiquetas de Trato prendidas en la configuración. */
  activas: ReadonlySet<EtiquetaTrato>;
  activo: boolean;
  onElegir: (id: string) => void;
}>) {
  const contexto = contextoDe(chat);
  const etapa = activas.has("etapas") ? etiquetaDeVenta(chat) : null;
  const demora = activas.has("etapas") ? demoraDe(chat) : null;
  const temperatura = activas.has("temperatura") ? chat.temperatura : null;
  const tema = activas.has("tema") ? chat.tema : null;
  const accion = accionVisible(chat, activas);
  const visible = motivoVisible(chat.motivo, vendeServicios(useSession().user));
  const motivo = visible ? MOTIVOS[visible] : null;
  return (
    <li>
      <button
        type="button"
        aria-current={activo ? "true" : undefined}
        onClick={() => onElegir(chat.id)}
        className={cn(
          "flex w-full cursor-pointer items-center gap-3 px-4 text-left",
          activo ? "bg-sunken" : "hover:bg-page active:bg-sunken",
        )}
      >
        <AvatarChat
          chat={chat}
          motivo={visible ?? undefined}
          className="size-[50px] text-[17px] md:max-lg:size-10 md:max-lg:text-[15px]"
          marca="size-5 md:max-lg:size-4"
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 border-b border-line py-2.5">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate font-display text-[16px] font-semibold text-ink">{nombreDe(chat)}</span>
            {chat.ultimo && (
              <span className={cn("flex-none text-xs", accion ? "font-bold text-danger-text" : "text-ink-secondary")}>
                {horaCorta(chat.ultimo.createdAt)}
              </span>
            )}
          </span>
          <span className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-[14px] text-ink-secondary">{vistaPrevia(chat)}</span>
            <span className="flex-none">
              {accion ? (
                <span
                  className={cn(
                    "inline-flex items-center rounded-full px-2 py-0.5 text-xs leading-[1.4] font-bold whitespace-nowrap text-white",
                    MARCA_ACCION[accion.tono],
                  )}
                >
                  {accion.label}
                </span>
              ) : (
                <InsigniaAtencion atencion={chat.atencion} />
              )}
            </span>
          </span>
          {/* Siempre hay tercera línea: arranca con para qué vino y, pegado, de qué habla. */}
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-semibold text-ink-secondary">
            <span className="inline-flex max-w-full min-w-0 items-center gap-1.5" title={motivo?.descripcion}>
              {motivo && <span className={cn("font-bold", motivo.texto)}>{motivo.label}</span>}
              {tema && (
                <>
                  {motivo && <span aria-hidden>·</span>}
                  <span className="truncate">{tema.texto}</span>
                </>
              )}
            </span>
            {chat.seguimiento && (
              <span className="inline-flex items-center gap-1 font-bold text-[var(--color-semantic-info-text)]">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 2" />
                </svg>
                Retoma el {cuandoSale(chat.seguimiento.programadoPara, true)}
              </span>
            )}
            {etiquetas.map((etiqueta) => (
              <span key={etiqueta.id} title={etiqueta.descripcion ?? undefined} className="inline-flex max-w-full min-w-0 items-center gap-1.5">
                <PuntoEtiqueta color={etiqueta.color} className="size-2" />
                <span className="truncate">{etiqueta.nombre}</span>
              </span>
            ))}
            {temperatura && <EtiquetaTemperatura temperatura={temperatura} />}
            {etapa && <span>{etapa.label}</span>}
            {demora && <span>{demora}</span>}
            {!etapa && contexto && <span>{contexto}</span>}
          </span>
        </span>
      </button>
    </li>
  );
}
