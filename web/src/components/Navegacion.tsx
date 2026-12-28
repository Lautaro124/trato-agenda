"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { tiene, usaPreguntas } from "@/lib/asistentes";
import { cn } from "@/lib/cn";
import { puedeVerRuta } from "@/lib/equipo";
import { vendeServicios } from "@/lib/rubro";
import type { Usuario } from "@/lib/session";

export type Pantalla =
  | "inicio"
  | "vinculacion"
  | "calendario"
  | "reuniones"
  | "productos"
  | "promociones"
  | "preguntas"
  | "recomendaciones"
  | "ventas"
  | "envios"
  | "cobertura"
  | "retencion"
  | "plan"
  | "cuenta"
  | "asistente"
  | "asistentes"
  | "soporte"
  | "tickets"
  | "plantillas"
  | "rendimiento"
  | "anuncios"
  | "equipo"
  | "ayuda";

type Destino = { tipo: "destino"; pantalla: Pantalla; href: string; label: string; icono?: ReactNode; className?: string };
type Grupo = { tipo: "grupo"; id: string; label: string; icono: ReactNode; destinos: Destino[]; /** Se ve como grupo aunque tenga una sola pantalla. */ fijo?: boolean };
type Seccion = (Destino | Grupo)[];

function Icono({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="flex-none"
    >
      {children}
    </svg>
  );
}

const ICONOS = {
  inicio: (
    <Icono>
      <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <path d="M9 22V12h6v10" />
    </Icono>
  ),
  calendario: (
    <Icono>
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M3 10h18" />
      <path d="M8 2v4" />
      <path d="M16 2v4" />
    </Icono>
  ),
  reuniones: (
    <Icono>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </Icono>
  ),
  productos: (
    <Icono>
      <path d="M21 8 12 3 3 8v8l9 5 9-5z" />
      <path d="m3 8 9 5 9-5" />
      <path d="M12 13v8" />
    </Icono>
  ),
  resultados: (
    <Icono>
      <path d="M3 3v18h18" />
      <rect x="7" y="12" width="3" height="6" rx="1" />
      <rect x="12" y="8" width="3" height="10" rx="1" />
      <rect x="17" y="5" width="3" height="13" rx="1" />
    </Icono>
  ),
  asistente: (
    <Icono>
      <path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
      <path d="M19 17v4" />
      <path d="M17 19h4" />
    </Icono>
  ),
  // Un maletín: lo que se contrata. Lo usa el grupo Servicios en lugar de Productos.
  servicios: (
    <Icono>
      <rect x="3" y="7" width="18" height="13" rx="2.5" />
      <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7" />
      <path d="M3 12.5h18" />
    </Icono>
  ),
  soporte: (
    <Icono>
      <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
      <rect x="2" y="14" width="5" height="6" rx="1.5" />
      <rect x="17" y="14" width="5" height="6" rx="1.5" />
    </Icono>
  ),
  plan: (
    <Icono>
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M2 10h20" />
    </Icono>
  ),
  configuracion: (
    <Icono>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </Icono>
  ),
  ayuda: (
    <Icono>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14" />
      <path d="M12 17.5h.01" />
    </Icono>
  ),
};

const destino = (pantalla: Pantalla, href: string, label: string, icono?: ReactNode, className?: string): Destino => ({
  tipo: "destino",
  pantalla,
  href,
  label,
  icono,
  className,
});

/**
 * Las pantallas dependen de los asistentes prendidos: Ventas trae el catálogo,
 * Calendario la agenda y Soporte los tickets, debajo de Productos. Lo que se parece va junto:
 * en Resultados, Tratos (la plata) y Rendimiento (el recorrido de los chats y los tickets);
 * en Tus asistentes, cuáles atienden, cómo responden y los mensajes para retomar. Plan y pago va
 * aparte, al final, con el centro de ayuda debajo.
 */
export function seccionesDe(user: Usuario): Seccion[] {
  return sinGruposDeUno(soloLoQueVe(user, todasLasSecciones(user)));
}

/** Un miembro del equipo sólo ve las pantallas de su rol; el dueño, todas. */
function soloLoQueVe(user: Usuario, secciones: Seccion[]): Seccion[] {
  if (!user.miembro) return secciones;
  const ve = (d: Destino) => puedeVerRuta(user, d.href);
  return secciones
    .map((seccion) =>
      seccion.flatMap((entrada): (Destino | Grupo)[] => {
        if (entrada.tipo === "destino") return ve(entrada) ? [entrada] : [];
        const destinos = entrada.destinos.filter(ve);
        return destinos.length > 0 ? [{ ...entrada, destinos }] : [];
      }),
    )
    .filter((seccion) => seccion.length > 0);
}

/** Un grupo con una sola pantalla no agrupa nada: queda como enlace, con el ícono del grupo. */
function sinGruposDeUno(secciones: Seccion[]): Seccion[] {
  return secciones.map((seccion) =>
    seccion.map((entrada) =>
      entrada.tipo === "grupo" && !entrada.fijo && entrada.destinos.length === 1 ? { ...entrada.destinos[0], icono: entrada.icono } : entrada,
    ),
  );
}

function todasLasSecciones(user: Usuario): Seccion[] {
  // Las conversaciones de WhatsApp, el control bot/humano (LAU-81) y el estado del trato.
  const inicio = destino("inicio", "/inicio", "Inicio", ICONOS.inicio);
  const vende = tiene(user, "ventas");
  // Vende servicios: el grupo Productos pasa a ser Servicios (lib/rubro.ts).
  const servicios = vende && vendeServicios(user);
  // Lo que se le pregunta al cliente: para el pedido (LAU-100) y para elegir qué asistente lo atiende.
  const preguntas = destino("preguntas", "/preguntas", "Preguntas");
  // Cómo les va a los productos en los chats: conversión, etapas y abandono (LAU-30), y los tickets.
  const rendimiento = destino("rendimiento", "/rendimiento", "Rendimiento");
  const asistente: Grupo = {
    tipo: "grupo",
    id: "asistente",
    label: "Tus asistentes",
    icono: ICONOS.asistente,
    destinos: [
      // Cuáles atienden en el WhatsApp de la cuenta y cuál cuando no queda claro.
      destino("asistentes", "/asistentes", "Tus asistentes"),
      // Qué mensajes escribís vos y cuáles redacta el asistente, y el banco de pruebas.
      destino("asistente", "/asistente", "Cómo responde"),
      // Quien vende las tiene en Productos.
      ...(!vende && usaPreguntas(user) ? [preguntas] : []),
      // Las plantillas que aprueba Meta para después de las 24 h: sólo ventas con la API oficial.
      ...(vende ? [destino("plantillas", "/plantillas", "Mensajes para retomar")] : []),
    ],
  };
  // El centro de ayuda lo ve también el equipo: sólo muestra las guías de lo que cada uno puede abrir.
  // Configuración es la pantalla /cuenta: es del dueño, y a un miembro se la saca `soloLoQueVe`.
  const plan: Seccion = [
    destino("plan", "/plan", "Plan y pago", ICONOS.plan),
    destino("cuenta", "/cuenta", "Configuración", ICONOS.configuracion),
    destino("ayuda", "/ayuda", "Centro de ayuda", ICONOS.ayuda),
  ];
  const agenda: Seccion = [
    destino("calendario", "/calendario", "Calendario", ICONOS.calendario),
    destino("reuniones", "/reuniones", "Reuniones", ICONOS.reuniones),
  ];
  const ventas: Seccion = [
    {
      tipo: "grupo",
      id: "resultados",
      label: "Resultados",
      icono: ICONOS.resultados,
      destinos: [
        // Los pedidos: los que arma el asistente y los tratos que cerrás vos.
        destino("ventas", "/ventas", "Tratos"),
        rendimiento,
      ],
    },
    servicios
      ? {
          // El mismo catálogo, con lo que ofrece una cuenta de servicios: sin promociones, envíos ni anuncios.
          tipo: "grupo",
          id: "productos",
          label: "Servicios",
          icono: ICONOS.servicios,
          destinos: [
            destino("productos", "/productos", "Servicios"),
            // Dónde presta sus servicios, dónde va a llegar y dónde no: lo consulta el asistente.
            destino("cobertura", "/cobertura", "Cobertura"),
            // Las rebajas que ofrece el asistente cuando un suscriptor pide la baja.
            destino("retencion", "/retencion", "Retención"),
            preguntas,
            destino("recomendaciones", "/recomendaciones", "Recomendaciones"),
          ],
        }
      : {
          tipo: "grupo",
          id: "productos",
          label: "Productos",
          icono: ICONOS.productos,
          destinos: [
            destino("productos", "/productos", "Catálogo"),
            // Cuotas, descuentos y promos: de todo el catálogo, de una categoría o de cada producto.
            destino("promociones", "/promociones", "Promociones y cuotas"),
            preguntas,
            // Lo que el asistente recomienda o responde según lo que necesita el cliente (LAU-105).
            destino("recomendaciones", "/recomendaciones", "Recomendaciones"),
            // Zonas, tarifas y respuestas del asistente sobre envíos (LAU-102).
            destino("envios", "/envios", "Envíos"),
            // Los anuncios de Facebook o Instagram desde los que escriben los clientes (LAU-103).
            destino("anuncios", "/anuncios", "Anuncios"),
          ],
        },
  ];
  const soporte: Grupo = {
    tipo: "grupo",
    id: "soporte",
    label: "Soporte",
    icono: ICONOS.soporte,
    fijo: true,
    // Quien vende lo tiene en Resultados.
    destinos: [
      // Los tipos de ticket: qué problemas atiende Soporte y qué pide para cada uno.
      destino("soporte", "/soporte", "Problemas comunes"),
      // Los tickets que abrió Soporte, con su estado y un enlace al chat.
      destino("tickets", "/soporte/tickets", "Tickets activos"),
      ...(vende ? [] : [rendimiento]),
    ],
  };
  const trabajo: Seccion = [
    ...(tiene(user, "agenda") || user.asistentes.length === 0 ? agenda : []),
    ...(vende ? ventas : []),
    ...(tiene(user, "soporte") ? [soporte] : []),
  ];
  return [[inicio], trabajo, [asistente], plan];
}

/** Dónde está la pantalla en la navegación, para el encabezado: "Productos / Envíos". */
export function ubicacionDe(secciones: Seccion[], active: Pantalla): { grupo: string | null; label: string } | null {
  for (const entrada of secciones.flat()) {
    if (entrada.tipo === "destino" && entrada.pantalla === active) return { grupo: null, label: entrada.label };
    if (entrada.tipo === "grupo") {
      const d = entrada.destinos.find((x) => x.pantalla === active);
      if (d) return { grupo: entrada.label, label: d.label };
    }
  }
  return null;
}

const ITEM = "flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-sm px-3 text-left text-[14px] max-md:min-h-11";
const ACTIVO = "bg-primary-subtle font-semibold text-primary-active";
const INACTIVO = "font-medium text-ink-secondary hover:bg-sunken hover:text-ink";

function Flecha({ abierto }: Readonly<{ abierto: boolean }>) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={cn("flex-none text-muted transition-transform", abierto && "rotate-180")}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

type PropsNavegacion = Readonly<{
  id: string;
  secciones: Seccion[];
  active: Pantalla;
  /** Sólo íconos: los nombres quedan para lectores de pantalla y en el `title`. */
  contraida: boolean;
  gruposCerrados: readonly string[];
  onAlternarGrupo: (id: string) => void;
  /** Tocar un grupo con la barra contraída la despliega con ese grupo abierto. */
  onDesplegarEn: (id: string) => void;
  onNavegar?: () => void;
  tutorial?: string;
}>;

/** La lista de pantallas: la usan la barra lateral de escritorio y el cajón del celular. */
export function Navegacion({
  id,
  secciones,
  active,
  contraida,
  gruposCerrados,
  onAlternarGrupo,
  onDesplegarEn,
  onNavegar,
  tutorial,
}: PropsNavegacion) {
  const enlace = (d: Destino, conIcono: boolean) => {
    const activa = d.pantalla === active;
    return (
      <li key={d.pantalla} className={d.className}>
        <Link
          href={d.href}
          aria-current={activa ? "page" : undefined}
          title={contraida ? d.label : undefined}
          onClick={onNavegar}
          className={cn(ITEM, activa ? ACTIVO : INACTIVO, contraida && "justify-center px-0", !conIcono && "text-[13.5px]")}
        >
          {conIcono && d.icono}
          <span className={cn(contraida && "sr-only")}>{d.label}</span>
        </Link>
      </li>
    );
  };

  return (
    <nav id={id} aria-label="Navegación principal" data-tutorial={tutorial} className="min-h-0 flex-1 overflow-y-auto">
      {secciones.map((seccion, i) => (
        <ul key={i} className={cn("flex flex-col gap-0.5", i > 0 && "mt-2 border-t border-line pt-2")}>
          {seccion.map((entrada) => {
            if (entrada.tipo === "destino") return enlace(entrada, true);
            const abierto = !gruposCerrados.includes(entrada.id);
            const contieneActiva = entrada.destinos.some((d) => d.pantalla === active);
            const panel = `${id}-${entrada.id}`;
            const estilo =
              contieneActiva && (contraida || !abierto) ? ACTIVO : contieneActiva ? "font-semibold text-ink hover:bg-sunken" : INACTIVO;
            return (
              <li key={entrada.id}>
                <button
                  type="button"
                  aria-expanded={!contraida && abierto}
                  aria-controls={contraida ? undefined : panel}
                  title={contraida ? entrada.label : undefined}
                  onClick={() => (contraida ? onDesplegarEn(entrada.id) : onAlternarGrupo(entrada.id))}
                  className={cn(ITEM, estilo, contraida && "justify-center px-0")}
                >
                  {entrada.icono}
                  <span className={cn("flex-1", contraida && "sr-only")}>{entrada.label}</span>
                  {!contraida && <Flecha abierto={abierto} />}
                </button>
                {!contraida && abierto && (
                  <ul id={panel} className="my-0.5 ml-[21px] flex flex-col gap-0.5 border-l border-line pl-2.5">
                    {entrada.destinos.map((d) => enlace(d, false))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      ))}
    </nav>
  );
}
