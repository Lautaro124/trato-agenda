"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { FilaProducto, type VistaCatalogo } from "@/components/productos/FilaProducto";
import { ImportarProductos } from "@/components/productos/ImportarProductos";
import { useAvisos } from "@/components/ui/Avisos";
import { Button } from "@/components/ui/Button";
import { BotonVerMas, usePlegado } from "@/components/ui/VerMas";
import { cn } from "@/lib/cn";
import {
  eliminarProducto,
  listarCategorias,
  listarProductos,
  obtenerResumenCatalogo,
  type Categoria,
  type EstadoStock,
  type ListadoProductos,
  type OrdenProductos,
  type Producto,
  type ResumenCatalogo,
} from "@/lib/productos";
import { vendeServicios } from "@/lib/rubro";
import { useRequireSession } from "@/lib/session";
import { useTutorial } from "@/lib/tutorial";

/** Cuánto espera la búsqueda del panel a que se deje de tipear. */
const ESPERA_BUSQUEDA_MS = 300;
const CATEGORIAS_A_LA_VISTA = 8;

/** Dónde se recuerda si el dueño prefiere tarjetas o lista. */
const CLAVE_VISTA = "trato:productos:vista";

const ORDENES: { valor: OrdenProductos; texto: string }[] = [
  { valor: "nombre", texto: "Nombre" },
  { valor: "recientes", texto: "Recientes" },
  { valor: "precio", texto: "Menor precio" },
  { valor: "stock", texto: "Menos stock" },
];

/** Los recuadros de arriba: por estado del stock o sólo las suscripciones. */
type FiltroCatalogo = EstadoStock | "suscripciones";

const SIN_RESULTADOS: Record<FiltroCatalogo, string> = {
  suscripciones: "Todavía no tenés suscripciones.",
  bajo: "No hay productos con stock bajo.",
  sin: "No hay productos sin stock.",
};

function vistaGuardada(): VistaCatalogo {
  if (typeof window === "undefined") return "tarjetas";
  try {
    return window.localStorage.getItem(CLAVE_VISTA) === "lista" ? "lista" : "tarjetas";
  } catch {
    return "tarjetas";
  }
}

export default function ProductosPage() {
  const { user, status } = useRequireSession();

  if (status !== "authenticated" || !user) {
    return (
      <main className="grid min-h-dvh place-items-center bg-page p-6">
        <p className="text-sm text-muted">Cargando tu catálogo…</p>
      </main>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader active="productos" user={user} />
      {/* useSearchParams necesita un límite de Suspense para prerenderizar la ruta. */}
      <Suspense>
        <Catalogo servicios={vendeServicios(user)} />
      </Suspense>
    </div>
  );
}

/**
 * El catálogo. Cada producto se carga y se edita en su propia pantalla
 * (/productos/nuevo, /productos/[id]). `?importar=1` abre la planilla.
 */
function Catalogo({ servicios }: Readonly<{ servicios: boolean }>) {
  const router = useRouter();
  // Una cuenta de servicios usa el mismo catálogo con sus palabras (lib/rubro.ts).
  const uno = servicios ? "servicio" : "producto";
  const varios = servicios ? "servicios" : "productos";
  const importarPedido = useSearchParams().get("importar") === "1";
  const [consulta, setConsulta] = useState("");
  const [consultaAplicada, setConsultaAplicada] = useState("");
  const [categoria, setCategoria] = useState("");
  const [estado, setEstado] = useState<FiltroCatalogo | null>(null);
  const [orden, setOrden] = useState<OrdenProductos>("nombre");
  const [vista, setVista] = useState<VistaCatalogo>(vistaGuardada);
  const [resumen, setResumen] = useState<ResumenCatalogo | null>(null);
  const [pagina, setPagina] = useState(1);
  const [listado, setListado] = useState<ListadoProductos | null>(null);
  useTutorial("productos", listado !== null);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const categoriasPlegadas = usePlegado(categorias, CATEGORIAS_A_LA_VISTA, (c) => c.nombre === categoria);
  const [error, setError] = useState(false);
  const [recargas, setRecargas] = useState(0);
  const [importando, setImportando] = useState(importarPedido);

  const recargar = useCallback(() => setRecargas((n) => n + 1), []);

  // La búsqueda espera a que se deje de tipear; el setState va en el callback
  // del timer, no en el cuerpo del efecto.
  useEffect(() => {
    const timer = setTimeout(() => {
      setConsultaAplicada(consulta.trim());
      setPagina(1);
    }, ESPERA_BUSQUEDA_MS);
    return () => clearTimeout(timer);
  }, [consulta]);

  useEffect(() => {
    const ctrl = { cancelado: false };
    const filtro = estado === "suscripciones" ? { tipo: "suscripcion" as const } : { estado };
    listarProductos({ q: consultaAplicada, categoria, pagina, orden, ...filtro })
      .then((datos) => {
        if (ctrl.cancelado) return;
        setListado(datos);
        setError(false);
      })
      .catch(() => !ctrl.cancelado && setError(true));
    return () => {
      ctrl.cancelado = true;
    };
  }, [consultaAplicada, categoria, pagina, estado, orden, recargas]);

  // Los contadores cambian con cada alta, baja o edición de stock.
  const [cambiosDeStock, setCambiosDeStock] = useState(0);
  useEffect(() => {
    obtenerResumenCatalogo()
      .then(setResumen)
      .catch(() => {});
  }, [recargas, cambiosDeStock]);

  useEffect(() => {
    listarCategorias()
      .then(setCategorias)
      .catch(() => {});
  }, [recargas]);

  const reemplazar = (producto: Producto) => {
    setListado((actual) =>
      actual ? { ...actual, productos: actual.productos.map((p) => (p.id === producto.id ? producto : p)) } : actual,
    );
    setCambiosDeStock((n) => n + 1);
  };

  const elegirVista = (nueva: VistaCatalogo) => {
    setVista(nueva);
    try {
      window.localStorage.setItem(CLAVE_VISTA, nueva);
    } catch {
      // Sin almacenamiento (modo privado): la elección vale hasta recargar.
    }
  };

  const filtrar = (cambio: { estado?: FiltroCatalogo | null; categoria?: string }) => {
    if (cambio.estado !== undefined) setEstado(cambio.estado);
    if (cambio.categoria !== undefined) setCategoria(cambio.categoria);
    setPagina(1);
  };

  const { confirmar, avisar } = useAvisos();
  const borrar = async (producto: Producto) => {
    const confirmado = await confirmar({
      titulo: `¿Borrar «${producto.nombre}»?`,
      texto: "El asistente deja de ofrecerlo. Las ventas pasadas no cambian.",
      confirmar: "Sí, borrar",
    });
    if (!confirmado) return;
    eliminarProducto(producto.id)
      .then(() => {
        recargar();
        avisar(`Borraste «${producto.nombre}».`);
      })
      .catch(() => setError(true));
  };

  const totalPaginas = listado ? Math.max(1, Math.ceil(listado.total / listado.porPagina)) : 1;
  const catalogoVacio = listado !== null && listado.total === 0 && !consultaAplicada && !categoria && !estado;
  const tarjetasEstado: { id: FiltroCatalogo | null; texto: string; cantidad: number | undefined; punto: string }[] = [
    { id: null, texto: "Todos", cantidad: resumen?.total, punto: "bg-muted" },
    // Las suscripciones son sólo de las cuentas de servicios, que no tienen stock (lib/rubro.ts).
    ...(servicios
      ? [{ id: "suscripciones" as const, texto: "Suscripciones", cantidad: resumen?.suscripciones, punto: "bg-primary" }]
      : [
          { id: "bajo" as const, texto: "Stock bajo", cantidad: resumen?.stockBajo, punto: "bg-warning" },
          { id: "sin" as const, texto: "Sin stock", cantidad: resumen?.sinStock, punto: "bg-danger" },
        ]),
  ];

  return (
    <main className="flex-1 bg-page p-5 md:pb-8">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="mb-1 font-display text-[27px] leading-[1.15] font-bold tracking-[-0.025em] text-ink">
              {servicios ? "Tus servicios" : "Tus productos"}
            </h1>
            <p className="text-sm leading-[1.6] text-ink-secondary">
              {servicios
                ? "Lo que tu asistente puede ofrecer, cada uno con su precio y si se paga una vez o por suscripción. Los cambios valen desde el próximo mensaje."
                : "Lo que tu asistente puede vender, cada uno con su precio, stock y descuento. Los cambios valen desde el próximo mensaje."}
            </p>
          </div>
          <div data-tutorial="cargar-productos" className="flex flex-wrap gap-2">
            {!servicios && (
            <Link
              href="/productos/importar-enlace"
              className="inline-flex items-center justify-center gap-2 rounded-md border border-line-strong bg-card px-4 py-2 font-body text-[15px] leading-none font-semibold whitespace-nowrap text-ink shadow-sm hover:bg-sunken"
            >
              Importar desde un enlace
            </Link>
            )}
            <Button variant="secondary" onClick={() => setImportando(true)}>
              Importar planilla
            </Button>
            <Link
              href="/productos/nuevo"
              className="inline-flex items-center justify-center rounded-md border border-transparent bg-primary px-4 py-2 font-body text-[15px] leading-none font-semibold whitespace-nowrap text-primary-on shadow-sm hover:bg-primary-hover active:bg-primary-active"
            >
              {servicios ? "Nuevo servicio" : "Nuevo producto"}
            </Link>
          </div>
        </div>

        {!catalogoVacio && (
          <fieldset className={cn("m-0 grid min-w-0 grid-cols-2 gap-3 border-0 p-0", !servicios && "md:grid-cols-4")}>
            <legend className="sr-only">Filtrar el catálogo</legend>
            {tarjetasEstado.map((t) => {
              const activa = estado === t.id;
              return (
                <button
                  key={t.texto}
                  type="button"
                  aria-pressed={activa}
                  onClick={() => filtrar({ estado: t.id })}
                  className={cn(
                    "flex cursor-pointer flex-col items-start gap-2.5 rounded-lg bg-card px-4 py-3.5 text-left hover:bg-sunken",
                    activa ? "border-2 border-primary px-[15px] py-[13px]" : "border border-line",
                  )}
                >
                  <span className="flex items-center gap-2 text-[13px] font-semibold text-ink-secondary">
                    <span aria-hidden className={cn("size-2 rounded-full", t.punto)} />
                    {t.texto}
                  </span>
                  <span className="font-display text-[26px] leading-none font-extrabold tracking-[-0.02em] text-ink">
                    {t.cantidad === undefined ? "–" : t.cantidad.toLocaleString("es-AR")}
                  </span>
                </button>
              );
            })}
          </fieldset>
        )}

        <div className="flex min-w-0 flex-col gap-3">
          {importando && <ImportarProductos onCerrar={() => setImportando(false)} onImportado={recargar} />}

          {catalogoVacio && !importando ? (
            <div className="rounded-lg border border-dashed border-line-strong bg-card p-6 text-center">
              <p className="mb-1 font-semibold text-ink">Todavía no cargaste {varios}</p>
              <p className="mb-4 text-sm text-ink-secondary">
                Cargalos de a uno o, si tenés muchos, subí tu lista en una planilla (CSV o Excel).
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="secondary" onClick={() => setImportando(true)}>
                  Importar planilla
                </Button>
                <Button onClick={() => router.push("/productos/nuevo")}>Cargar mi primer {uno}</Button>
              </div>
            </div>
          ) : (
            <>
              <div data-tutorial="buscar-productos" className="flex flex-col gap-3">
                <div className="flex flex-wrap gap-2">
                  <label className="flex h-11 min-w-0 flex-[999_1_280px] items-center gap-2 rounded-md border border-line bg-card px-3 focus-within:border-[var(--color-semantic-border-focus)]">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden className="flex-none text-ink-secondary">
                      <circle cx="11" cy="11" r="7" />
                      <path d="m20 20-3.5-3.5" />
                    </svg>
                    <input
                      type="search"
                      value={consulta}
                      onChange={(e) => setConsulta(e.target.value)}
                      placeholder="Buscar por nombre, código o descripción"
                      aria-label={`Buscar ${varios}`}
                      className="w-full min-w-0 bg-transparent text-[14.5px] text-ink outline-none"
                    />
                  </label>
                  <label className="flex h-11 flex-none items-center gap-1.5 rounded-md border border-line bg-card pl-3 text-[13.5px] text-ink-secondary">
                    Ordenar
                    <select
                      value={orden}
                      onChange={(e) => {
                        setOrden(e.target.value as OrdenProductos);
                        setPagina(1);
                      }}
                      aria-label={`Ordenar ${varios}`}
                      className="h-full cursor-pointer rounded-md bg-transparent pr-2 font-semibold text-ink outline-none"
                    >
                      {ORDENES.map((o) => (
                        <option key={o.valor} value={o.valor}>
                          {o.texto}
                        </option>
                      ))}
                    </select>
                  </label>
                  <fieldset className="m-0 flex h-11 min-w-0 flex-none gap-0.5 rounded-md border border-line bg-card p-[3px]">
                    <legend className="sr-only">Vista</legend>
                    {(["tarjetas", "lista"] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        aria-pressed={vista === v}
                        aria-label={v === "tarjetas" ? "Ver en tarjetas" : "Ver en lista"}
                        title={v === "tarjetas" ? "Ver en tarjetas" : "Ver en lista"}
                        onClick={() => elegirVista(v)}
                        className={cn(
                          "grid w-10 cursor-pointer place-items-center rounded-sm",
                          vista === v ? "bg-primary-subtle text-primary-active" : "text-ink-secondary hover:bg-sunken",
                        )}
                      >
                        {v === "tarjetas" ? (
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                            <rect x="3" y="3" width="7" height="7" rx="1.5" />
                            <rect x="14" y="3" width="7" height="7" rx="1.5" />
                            <rect x="3" y="14" width="7" height="7" rx="1.5" />
                            <rect x="14" y="14" width="7" height="7" rx="1.5" />
                          </svg>
                        ) : (
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                            <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
                          </svg>
                        )}
                      </button>
                    ))}
                  </fieldset>
                </div>

                {categorias.length > 0 && (
                  <fieldset className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0">
                    <legend className="sr-only">Filtrar por categoría</legend>
                    {[{ nombre: "", cantidad: resumen?.total }, ...categoriasPlegadas.visibles].map((c) => {
                      const activa = categoria === c.nombre;
                      return (
                        <button
                          key={c.nombre || "todas"}
                          type="button"
                          aria-pressed={activa}
                          onClick={() => filtrar({ categoria: c.nombre })}
                          className={cn(
                            "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-[13.5px] font-semibold",
                            activa ? "border-ink bg-ink text-white" : "border-line bg-card text-ink hover:bg-sunken",
                          )}
                        >
                          {c.nombre || "Todas"}
                          {c.cantidad !== undefined && <span className="font-medium opacity-75">{c.cantidad}</span>}
                        </button>
                      );
                    })}
                    <BotonVerMas plegado={categoriasPlegadas} que="categorías" />
                  </fieldset>
                )}
              </div>

              {error && (
                <p role="alert" className="text-sm text-danger-text">
                  No pudimos cargar tus {varios}. Probá de nuevo en un rato.
                </p>
              )}

              {listado && (
                <>
                  <p className="text-[12.5px] text-ink-secondary">
                    {listado.total === 1 ? `1 ${uno}` : `${listado.total.toLocaleString("es-AR")} ${varios}`}
                  </p>
                  {listado.total === 0 ? (
                    <p className="rounded-lg border border-dashed border-line-strong bg-card p-6 text-center text-sm text-ink-secondary">
                      {estado && !consultaAplicada && !categoria ? SIN_RESULTADOS[estado] : `No encontramos ${varios} con esos filtros.`}
                    </p>
                  ) : (
                    <div className="@container">
                      <ul
                        aria-label="Productos"
                        className={cn(
                          vista === "tarjetas"
                            ? "grid grid-cols-1 gap-4 @lg:grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-4"
                            : "overflow-hidden rounded-lg border border-line bg-card",
                        )}
                      >
                        {listado.productos.map((producto) => (
                          <FilaProducto
                            key={producto.id}
                            producto={producto}
                            vista={vista}
                            onCambio={reemplazar}
                            onEditar={() => router.push(`/productos/${encodeURIComponent(producto.id)}`)}
                            onBorrar={() => borrar(producto)}
                          />
                        ))}
                      </ul>
                    </div>
                  )}
                  {totalPaginas > 1 && (
                    <nav aria-label="Páginas" className="flex items-center justify-center gap-3">
                      <Button variant="secondary" size="sm" disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)}>
                        Anterior
                      </Button>
                      <span className="text-[13px] text-ink-secondary">
                        Página {pagina} de {totalPaginas}
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={pagina >= totalPaginas}
                        onClick={() => setPagina((p) => p + 1)}
                      >
                        Siguiente
                      </Button>
                    </nav>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>

    </main>
  );
}
