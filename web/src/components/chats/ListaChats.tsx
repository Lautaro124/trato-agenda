"use client";

import Link from "next/link";
import { EtiquetaManual, etiquetasDelChat, PuntoEtiqueta, RUTA_ETIQUETAS } from "@/components/chats/EtiquetasChat";
import { Badge } from "@/components/ui/Badge";
import {
  contextoDe,
  etiquetaDeVenta,
  horaCorta,
  inicialDe,
  nombreDe,
  type AtencionChat,
  type ChatResumen,
  type EtapaVenta,
  type ListaChats as Lista,
  TEMPERATURAS,
  type Temperatura,
  type Tono,
} from "@/lib/chats";
import { cn } from "@/lib/cn";
import type { EtiquetaChat } from "@/lib/etiquetas";

/**
 * De Trato sólo Todos, Vos y Bot; el resto son tus etiquetas manuales. La
 * etapa de la venta y "con turno" quedan como filtros a los que se llega
 * desde los indicadores.
 */
export type Filtro = "todos" | AtencionChat | EtapaVenta | "cancelado" | "con_turno" | `etiqueta:${string}`;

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

/** El chip elegido va oscuro. */
function estiloDeFiltro(elegido: boolean): string {
  if (elegido) return "border-ink bg-ink text-white";
  return "border-line bg-card text-ink-secondary hover:bg-sunken";
}

/** Bot o Vos: quién contesta este chat. */
export function InsigniaAtencion({ atencion }: Readonly<{ atencion: AtencionChat }>) {
  return atencion === "humana" ? <Badge tone="primary">Vos</Badge> : <Badge tone="success">Bot</Badge>;
}

function vistaPrevia(chat: ChatResumen): string {
  if (!chat.ultimo) return "";
  const quien = chat.ultimo.de === "asistente" ? "Bot: " : chat.ultimo.de === "dueno" ? "Vos: " : "";
  // Un mensaje del bot que fue sólo fotos no tiene texto que mostrar.
  return quien + (chat.ultimo.texto || (chat.ultimo.imagenes?.length ? "📷 Fotos" : ""));
}

/** Normaliza para buscar: sin mayúsculas ni tildes. */
function plano(texto: string): string {
  return texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

function pasaFiltro(chat: ChatResumen, filtro: Filtro): boolean {
  if (filtro === "todos") return true;
  if (filtro === "asistente" || filtro === "humana") return chat.atencion === filtro;
  if (filtro === "con_turno") return chat.turno !== null;
  if (filtro.startsWith("etiqueta:")) return chat.etiquetas.includes(filtro.slice("etiqueta:".length));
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
  onFiltro,
  onBusqueda,
  onElegir,
}: Readonly<{
  lista: Lista;
  filtro: Filtro;
  busqueda: string;
  seleccionado: string | null;
  onFiltro: (filtro: Filtro) => void;
  onBusqueda: (texto: string) => void;
  onElegir: (id: string) => void;
}>) {
  const cuenta = (id: Filtro): number =>
    id === "todos"
      ? lista.cuenta.todos
      : id === "asistente" || id === "humana"
        ? lista.cuenta[id]
        : lista.chats.filter((chat) => pasaFiltro(chat, id)).length;
  const visibles = lista.chats.filter((chat) => coincide(chat, filtro, busqueda));
  const deIndicador = FILTROS_DE_INDICADOR[filtro];
  const filtros = deIndicador ? [...FILTROS, { id: filtro, label: deIndicador }] : FILTROS;

  return (
    <section
      aria-label="Lista de chats"
      data-tutorial="lista-chats"
      className="flex min-h-0 flex-col rounded-lg border border-line bg-card"
    >
      <div className="flex flex-col gap-2.5 border-b border-line p-3">
        <label className="flex h-10 items-center gap-2 rounded-md border border-line bg-page px-3">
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
            className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none"
          />
        </label>
        <div
          role="group"
          aria-label="Filtrar chats por quién contesta o por etiqueta"
          data-tutorial="filtro-chats"
          className="flex gap-2 overflow-x-auto pb-0.5"
        >
          {filtros.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={filtro === id}
              onClick={() => onFiltro(id)}
              className={cn(
                "h-8 flex-none rounded-full border px-3 text-[13px] font-semibold whitespace-nowrap",
                estiloDeFiltro(filtro === id),
              )}
            >
              {label} · {cuenta(id)}
            </button>
          ))}
          {lista.etiquetas.map((etiqueta) => {
            const id = filtroDeEtiqueta(etiqueta.id);
            return (
              <button
                key={id}
                type="button"
                aria-pressed={filtro === id}
                title={etiqueta.descripcion ?? undefined}
                onClick={() => onFiltro(filtro === id ? "todos" : id)}
                className={cn(
                  "inline-flex h-8 flex-none items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold whitespace-nowrap",
                  estiloDeFiltro(filtro === id),
                )}
              >
                <PuntoEtiqueta color={etiqueta.color} />
                {etiqueta.nombre} · {cuenta(id)}
              </button>
            );
          })}
          <Link
            href={RUTA_ETIQUETAS}
            aria-label={lista.etiquetas.length === 0 ? "Crear etiquetas" : "Administrar etiquetas"}
            title={lista.etiquetas.length === 0 ? "Crear etiquetas" : "Administrar etiquetas"}
            className="inline-flex h-8 flex-none items-center gap-1 rounded-full border border-dashed border-line-strong px-3 text-[13px] font-semibold whitespace-nowrap text-ink-secondary hover:bg-sunken"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" aria-hidden>
              <path d="M12 5v14M5 12h14" />
            </svg>
            {lista.etiquetas.length === 0 && "Etiquetas"}
          </Link>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <ul>
          {visibles.map((chat) => (
            <FilaChat
              key={chat.id}
              chat={chat}
              etiquetas={etiquetasDelChat(chat.etiquetas, lista.etiquetas)}
              activo={chat.id === seleccionado}
              onElegir={onElegir}
            />
          ))}
        </ul>
      </div>
      {visibles.length === 0 && (
        <p className="px-4 py-8 text-center text-sm text-ink-secondary">
          {lista.chats.length === 0
            ? "Todavía no hay chats. Cuando un cliente le escriba a tu WhatsApp, lo vas a ver acá."
            : "No hay chats en este filtro."}
        </p>
      )}
    </section>
  );
}

/** Qué tan cerca está de comprar: estimado por el asistente. */
export function EtiquetaTemperatura({ temperatura }: Readonly<{ temperatura: Temperatura }>) {
  const { label, tono } = TEMPERATURAS[temperatura];
  return (
    <span className={cn("inline-flex h-[22px] items-center gap-1 rounded-full px-2 text-xs font-bold whitespace-nowrap", TONOS_ETIQUETA[tono])}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z" />
      </svg>
      {label}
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

function FilaChat({
  chat,
  etiquetas,
  activo,
  onElegir,
}: Readonly<{ chat: ChatResumen; etiquetas: EtiquetaChat[]; activo: boolean; onElegir: (id: string) => void }>) {
  const contexto = contextoDe(chat);
  return (
    <li className="border-b border-sunken last:border-b-0">
      <button
        type="button"
        aria-current={activo ? "true" : undefined}
        onClick={() => onElegir(chat.id)}
        className={cn("flex w-full gap-2.5 px-3 py-2.5 text-left", activo ? "bg-primary-subtle" : "hover:bg-page")}
      >
        <span aria-hidden className="grid size-9 flex-none place-items-center rounded-full bg-sunken text-sm font-bold text-ink-secondary">
          {inicialDe(chat)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate text-[14px] font-bold text-ink">{nombreDe(chat)}</span>
            {chat.ultimo && <span className="flex-none text-xs text-ink-secondary">{horaCorta(chat.ultimo.createdAt)}</span>}
          </span>
          <span className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-[13px] text-ink-secondary">{vistaPrevia(chat)}</span>
            <span className="flex-none">
              <InsigniaAtencion atencion={chat.atencion} />
            </span>
          </span>
          {chat.teEspera && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-danger-text">
              <span aria-hidden className="size-2 rounded-full bg-danger" />
              Te espera
            </span>
          )}
          {(etiquetas.length > 0 || contexto) && (
            <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
              {etiquetas.map((etiqueta) => (
                <EtiquetaManual key={etiqueta.id} etiqueta={etiqueta} />
              ))}
              {contexto && <span className="text-xs text-ink-secondary">{contexto}</span>}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}
