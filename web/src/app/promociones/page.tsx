"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { AppHeader } from "@/components/AppHeader";
import { DescuentoEfectivo } from "@/components/promociones/DescuentoEfectivo";
import { FormularioCuotas } from "@/components/promociones/FormularioCuotas";
import { FormularioPromocion } from "@/components/promociones/FormularioPromocion";
import { useAvisos } from "@/components/ui/Avisos";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { guardarCondicionesPago } from "@/lib/condiciones-pago";
import { activarPromocion, eliminarPromocion, vigenciaDe, type Descuento } from "@/lib/descuentos";
import { formatearMonto, listarCategorias } from "@/lib/productos";
import {
  activarCuotasPromocion,
  eliminarCuotasPromocion,
  obtenerResumenPromociones,
  tituloCuotas,
  type CuotasPromocion,
  type ProductoConCondiciones,
  type ResumenPromociones,
} from "@/lib/promociones";
import { useRequireSession } from "@/lib/session";

export default function PromocionesPage() {
  const { user, status } = useRequireSession();

  if (status !== "authenticated" || !user) {
    return (
      <main className="grid min-h-dvh place-items-center bg-page p-6">
        <p className="text-sm text-muted">Cargando tus promociones…</p>
      </main>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader active="promociones" user={user} />
      <PromocionesYCuotas />
    </div>
  );
}

type Tipo = "cuotas" | "descuento" | "otra";
type Filtro = "todas" | Tipo;

/** Qué se está creando o editando. */
type Edicion =
  | { clase: "elegir" }
  | { clase: "cuotas"; cuotas: CuotasPromocion | null }
  | { clase: "descuento"; promo: Descuento | null }
  | { clase: "lleva_paga"; promo: Descuento | null }
  | { clase: "efectivo" }
  | { clase: "envio" };

const OPCIONES_NUEVA: Array<{ clase: Exclude<Edicion["clase"], "elegir">; titulo: string; ayuda: string }> = [
  { clase: "cuotas", titulo: "Cuotas", ayuda: "Pagar en varias cuotas, sin interés o con recargo." },
  { clase: "descuento", titulo: "Descuento", ayuda: "Un % o un monto menos, con nombre y fechas si querés." },
  { clase: "efectivo", titulo: "Pago en efectivo", ayuda: "Un % menos sólo pagando en efectivo." },
  { clase: "lleva_paga", titulo: "Llevá X, pagá Y", ayuda: "Por ejemplo, 3x2 en una categoría." },
  { clase: "envio", titulo: "Envío gratis", ayuda: "Desde un monto de compra, en cada zona de envío." },
];

const TITULO_EDICION: Record<Exclude<Edicion["clase"], "elegir">, string> = {
  cuotas: "Cuotas",
  descuento: "Descuento",
  lleva_paga: "Llevá X, pagá Y",
  efectivo: "Pago en efectivo",
  envio: "Envío gratis",
};

/** Un renglón de la lista de la cuenta (todo el catálogo o una categoría). */
type Fila = {
  clave: string;
  tipo: Tipo;
  titulo: string;
  detalle: string;
  alcance: string;
  /** null = no se pausa desde acá (efectivo, envío). */
  activa: boolean | null;
  onAlternar?: () => void;
  onEditar?: () => void;
  onBorrar?: () => void;
  /** Se edita en otra pantalla. */
  enlace?: { href: string; texto: string };
};

const ESTILO_TIPO: Record<Tipo, string> = {
  cuotas: "bg-success-subtle text-success-text",
  descuento: "bg-primary-subtle text-primary-active",
  otra: "bg-warning-subtle text-warning-text",
};

/** El formulario vacío de lo que se eligió en «¿Qué querés ofrecer?». */
function edicionNueva(clase: Exclude<Edicion["clase"], "elegir">): Edicion {
  if (clase === "cuotas") return { clase, cuotas: null };
  if (clase === "descuento" || clase === "lleva_paga") return { clase, promo: null };
  return { clase };
}

/** Si un producto puntual suma al filtro de ese tipo (cuotas o descuento propios). */
function productoTieneTipo(producto: ProductoConCondiciones, tipo: Tipo): boolean {
  if (tipo === "cuotas") return producto.cuotas !== null;
  if (tipo === "descuento") return producto.descuento !== null;
  return false;
}

function alcanceDe(categoria: string | null): string {
  return categoria ? `Categoría: ${categoria}` : "Todo el catálogo";
}

/**
 * Promociones y cuotas: todo lo que baja o reparte el precio, en un lugar.
 * Arriba lo de la cuenta (todo el catálogo o una categoría); abajo, los
 * productos que tienen descuento o cuotas propios, que se editan en el
 * producto. El envío gratis se lista acá pero es de cada zona de envío.
 */
function PromocionesYCuotas() {
  const [resumen, setResumen] = useState<ResumenPromociones | null>(null);
  const [categorias, setCategorias] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [edicion, setEdicion] = useState<Edicion | null>(null);
  const [recargas, setRecargas] = useState(0);
  const { confirmar, avisar } = useAvisos();

  const recargar = useCallback(() => setRecargas((n) => n + 1), []);

  useEffect(() => {
    const ctrl = { cancelado: false };
    obtenerResumenPromociones()
      .then((datos) => {
        if (ctrl.cancelado) return;
        setResumen(datos);
        setError(null);
      })
      .catch(() => !ctrl.cancelado && setError("No pudimos cargar tus promociones. Probá de nuevo en un rato."));
    return () => {
      ctrl.cancelado = true;
    };
  }, [recargas]);

  useEffect(() => {
    listarCategorias()
      .then((lista) => setCategorias(lista.map((categoria) => categoria.nombre)))
      .catch(() => {});
  }, []);

  const cerrarYRecargar = () => {
    setEdicion(null);
    recargar();
  };

  const fallar = (texto: string) => () => setError(texto);

  const borrarPromo = async (promo: Descuento) => {
    if (!(await confirmar({ titulo: `¿Borrar la promoción «${promo.nombre}»?`, confirmar: "Sí, borrar" }))) return;
    eliminarPromocion(promo.id)
      .then(() => {
        recargar();
        avisar(`Borraste la promoción «${promo.nombre}».`);
      })
      .catch(fallar("No pudimos borrar la promoción."));
  };

  const borrarCuotas = async (cuotas: CuotasPromocion) => {
    const titulo = tituloCuotas(cuotas);
    if (!(await confirmar({ titulo: `¿Borrar «${titulo}»?`, confirmar: "Sí, borrar" }))) return;
    eliminarCuotasPromocion(cuotas.id)
      .then(() => {
        recargar();
        avisar(`Borraste «${titulo}».`);
      })
      .catch(fallar("No pudimos borrar las cuotas."));
  };

  const quitarEfectivo = async () => {
    if (!(await confirmar({ titulo: "¿Quitar el descuento en efectivo?", confirmar: "Sí, quitar" }))) return;
    guardarCondicionesPago({ descuentoEfectivoPorcentaje: null })
      .then(() => {
        recargar();
        avisar("Quitaste el descuento en efectivo.");
      })
      .catch(fallar("No pudimos quitar el descuento en efectivo."));
  };

  const filas: Fila[] = resumen
    ? [
        ...resumen.cuotas.map(
          (cuotas): Fila => ({
            clave: `cuotas-${cuotas.id}`,
            tipo: "cuotas",
            titulo: tituloCuotas(cuotas),
            detalle:
              cuotas.recargoPorcentaje === 0
                ? "El cliente paga el mismo precio, en cuotas."
                : `Se suma un ${cuotas.recargoPorcentaje}% al precio con promociones.`,
            alcance: alcanceDe(cuotas.categoria),
            activa: cuotas.activo,
            onAlternar: () =>
              activarCuotasPromocion(cuotas.id, !cuotas.activo).then(recargar).catch(fallar("No pudimos cambiar las cuotas.")),
            onEditar: () => setEdicion({ clase: "cuotas", cuotas }),
            onBorrar: () => borrarCuotas(cuotas),
          }),
        ),
        ...(resumen.efectivoPorcentaje !== null
          ? [
              {
                clave: "efectivo",
                tipo: "descuento" as const,
                titulo: "Pago en efectivo",
                detalle: `${resumen.efectivoPorcentaje}% off pagando en efectivo.`,
                alcance: "Todo el catálogo",
                activa: null,
                onEditar: () => setEdicion({ clase: "efectivo" }),
                onBorrar: quitarEfectivo,
              },
            ]
          : []),
        ...resumen.promociones.map(
          (promo): Fila => ({
            clave: `promo-${promo.id}`,
            tipo: promo.tipo === "lleva_paga" ? "otra" : "descuento",
            titulo: promo.nombre,
            detalle: `${promo.etiqueta} · ${vigenciaDe(promo)}`,
            alcance: alcanceDe(promo.categoria),
            activa: promo.activo,
            onAlternar: () =>
              activarPromocion(promo.id, !promo.activo).then(recargar).catch(fallar("No pudimos cambiar la promoción.")),
            onEditar: () => setEdicion({ clase: promo.tipo === "lleva_paga" ? "lleva_paga" : "descuento", promo }),
            onBorrar: () => borrarPromo(promo),
          }),
        ),
        ...resumen.enviosGratis.map(
          (envio): Fila => ({
            clave: `envio-${envio.zonaId}`,
            tipo: "otra",
            titulo: "Envío gratis",
            detalle: `En compras desde ${formatearMonto(envio.gratisDesdeCentavos, envio.moneda)}${envio.activa ? "." : " (zona pausada)."}`,
            alcance: `Zona: ${envio.nombre}`,
            activa: null,
            enlace: { href: "/envios", texto: "Editar en Envíos" },
          }),
        ),
      ]
    : [];

  const productos = (resumen?.productos ?? []).flatMap((producto) => {
    const etiquetas: Array<{ tipo: Tipo; texto: string }> = [];
    if (producto.cuotas) etiquetas.push({ tipo: "cuotas", texto: producto.cuotas });
    if (producto.descuento) {
      const hasta = producto.descuento.hasta ? ` · hasta el ${producto.descuento.hasta.slice(8, 10)}/${producto.descuento.hasta.slice(5, 7)}` : "";
      etiquetas.push({
        tipo: "descuento",
        texto: `${producto.descuento.etiqueta}${hasta}${producto.descuento.activo ? "" : " (pausado)"}`,
      });
    }
    const visibles = etiquetas.filter((etiqueta) => filtro === "todas" || etiqueta.tipo === filtro);
    return visibles.length > 0 ? [{ ...producto, etiquetas: visibles }] : [];
  });

  const filasVisibles = filas.filter((fila) => filtro === "todas" || fila.tipo === filtro);
  const contar = (tipo: Tipo) =>
    filas.filter((fila) => fila.tipo === tipo).length +
    (resumen?.productos ?? []).filter((producto) => productoTieneTipo(producto, tipo)).length;
  const filtros: Array<{ valor: Filtro; texto: string; cantidad: number }> = [
    { valor: "todas", texto: "Todas", cantidad: contar("cuotas") + contar("descuento") + contar("otra") },
    { valor: "cuotas", texto: "Cuotas", cantidad: contar("cuotas") },
    { valor: "descuento", texto: "Descuentos", cantidad: contar("descuento") },
    { valor: "otra", texto: "Otras", cantidad: contar("otra") },
  ];

  return (
    <main className="flex-1 bg-page p-5 md:pb-8">
      <div className="mx-auto flex max-w-[1040px] flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="max-w-[640px]">
            <h1 className="mb-1 font-display text-[27px] leading-[1.15] font-bold tracking-[-0.025em] text-ink">
              Promociones y cuotas
            </h1>
            <p className="text-sm leading-[1.6] text-ink-secondary">
              Las cuotas, descuentos y promos que ofrece tu asistente. Las que cargás dentro de un producto también
              aparecen acá.
            </p>
          </div>
          {edicion === null && <Button onClick={() => setEdicion({ clase: "elegir" })}>Nueva promoción</Button>}
        </div>

        {edicion !== null && (
          <Panel
            edicion={edicion}
            categorias={categorias}
            onCerrar={() => setEdicion(null)}
            onGuardado={cerrarYRecargar}
            onActualizado={recargar}
            onElegir={setEdicion}
          />
        )}

        {error && (
          <p role="alert" className="text-sm text-danger-text">
            {error}
          </p>
        )}

        {resumen && (
          <>
            <fieldset aria-label="Filtrar por tipo" className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0">
              {filtros.map((opcion) => (
                <button
                  key={opcion.valor}
                  type="button"
                  aria-pressed={filtro === opcion.valor}
                  onClick={() => setFiltro(opcion.valor)}
                  className={cn(
                    "min-h-10 cursor-pointer rounded-full border px-3.5 text-[14px] font-semibold",
                    filtro === opcion.valor ? "border-ink bg-ink text-card" : "border-line bg-card text-ink hover:border-line-strong",
                  )}
                >
                  {opcion.texto} <span className="opacity-80">{opcion.cantidad}</span>
                </button>
              ))}
            </fieldset>

            {filasVisibles.length > 0 && (
              <Seccion titulo="Para todo el catálogo o una categoría">
                <ul aria-label="Promociones y cuotas de la cuenta" className="overflow-hidden rounded-lg border border-line bg-card">
                  {filasVisibles.map((fila) => (
                    <FilaPromocion key={fila.clave} fila={fila} />
                  ))}
                </ul>
              </Seccion>
            )}

            {productos.length > 0 && (
              <Seccion
                titulo="En productos puntuales"
                ayuda="Las cuotas y descuentos que cargaste dentro de cada producto. Se editan desde el producto."
              >
                <ul aria-label="Productos con descuento o cuotas" className="overflow-hidden rounded-lg border border-line bg-card">
                  {productos.map((producto) => (
                    <li
                      key={producto.id}
                      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-4 py-3 first:border-t-0"
                    >
                      <div className="flex min-w-0 flex-[0_1_240px] flex-col">
                        <span className="truncate text-[15px] font-bold text-ink">{producto.nombre}</span>
                        <span className="text-[13.5px] text-ink-secondary">{formatearMonto(producto.precioCentavos, producto.moneda)}</span>
                      </div>
                      <div className="flex flex-[1_1_260px] flex-wrap gap-1.5">
                        {producto.etiquetas.map((etiqueta) => (
                          <span
                            key={etiqueta.texto}
                            className={cn("rounded-sm px-2.5 py-1 text-[13px] font-semibold", ESTILO_TIPO[etiqueta.tipo])}
                          >
                            {etiqueta.texto}
                          </span>
                        ))}
                      </div>
                      <Link
                        href={`/productos/${encodeURIComponent(producto.id)}`}
                        className="inline-flex min-h-11 items-center text-[14px] font-semibold text-link"
                        aria-label={`Editar ${producto.nombre} en el producto`}
                      >
                        Editar en el producto
                      </Link>
                    </li>
                  ))}
                </ul>
                {resumen.productosRestantes > 0 && filtro === "todas" && (
                  <p className="text-[13px] text-ink-secondary">
                    Y {resumen.productosRestantes} productos más con descuento o cuotas propios.
                  </p>
                )}
              </Seccion>
            )}

            {filasVisibles.length === 0 && productos.length === 0 && (
              <div className="rounded-lg border border-dashed border-line-strong bg-card p-6 text-center">
                <p className="mb-1 font-semibold text-ink">
                  {filtro === "todas" ? "Todavía no tenés promociones ni cuotas" : "No hay nada de este tipo todavía"}
                </p>
                <p className="text-sm text-ink-secondary">
                  Creá cuotas, descuentos o promos para todo el catálogo, o cargalos dentro de un producto.
                </p>
              </div>
            )}

            <p className="text-[13px] leading-[1.6] text-ink-secondary">
              Si a un producto le toca más de un descuento, tu asistente aplica sólo el que más le conviene al cliente: no
              se acumulan. Las cuotas se cobran en pesos, así que no aplican a productos en dólares.
            </p>
          </>
        )}
      </div>
    </main>
  );
}

function Seccion({ titulo, ayuda, children }: Readonly<{ titulo: string; ayuda?: string; children: ReactNode }>) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2.5">
      <div>
        <h2 id={id} className="font-display text-[17px] font-bold text-ink">
          {titulo}
        </h2>
        {ayuda && <p className="text-[13.5px] text-ink-secondary">{ayuda}</p>}
      </div>
      {children}
    </section>
  );
}

function FilaPromocion({ fila }: Readonly<{ fila: Fila }>) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-4 py-3 first:border-t-0">
      <div className={cn("flex min-w-0 flex-[1_1_260px] flex-col", fila.activa === false && "opacity-70")}>
        <span className="text-[15px] font-bold text-ink">{fila.titulo}</span>
        <span className="text-[13.5px] text-ink-secondary">{fila.detalle}</span>
      </div>
      <span className={cn("rounded-full px-2.5 py-1 text-[12.5px] font-semibold whitespace-nowrap", ESTILO_TIPO[fila.tipo])}>
        {fila.alcance}
      </span>
      {fila.activa !== null && fila.onAlternar && (
        <button
          type="button"
          onClick={fila.onAlternar}
          aria-pressed={fila.activa}
          aria-label={`${fila.titulo}: ${fila.activa ? "activa" : "pausada"}`}
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-[13px] text-ink-secondary"
        >
          <span
            aria-hidden="true"
            className={cn("relative h-5 w-9 rounded-full transition-colors", fila.activa ? "bg-success" : "bg-line-strong")}
          >
            <span
              className={cn(
                "absolute top-0.5 size-4 rounded-full bg-card shadow-sm transition-[left]",
                fila.activa ? "left-[18px]" : "left-0.5",
              )}
            />
          </span>
          {fila.activa ? "Activa" : "Pausada"}
        </button>
      )}
      <div className="flex gap-1">
        {fila.enlace ? (
          <Link href={fila.enlace.href} className="inline-flex min-h-11 items-center px-2 text-[14px] font-semibold text-link">
            {fila.enlace.texto}
          </Link>
        ) : (
          <>
            <Button variant="ghost" size="sm" onClick={fila.onEditar} aria-label={`Editar ${fila.titulo}`}>
              Editar
            </Button>
            <Button variant="ghost" size="sm" onClick={fila.onBorrar} aria-label={`Borrar ${fila.titulo}`}>
              Borrar
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

/** El alta o la edición: primero qué se ofrece, después su formulario. */
function Panel({
  edicion,
  categorias,
  onCerrar,
  onGuardado,
  onActualizado,
  onElegir,
}: Readonly<{
  edicion: Edicion;
  categorias: string[];
  onCerrar: () => void;
  onGuardado: () => void;
  /** Guardó algo sin cerrar el panel (el efectivo muestra su aviso). */
  onActualizado: () => void;
  onElegir: (edicion: Edicion) => void;
}>) {
  const id = useId();
  const editando =
    (edicion.clase === "cuotas" && edicion.cuotas !== null) ||
    ((edicion.clase === "descuento" || edicion.clase === "lleva_paga") && edicion.promo !== null);
  const accion = editando ? "Editar" : "Nueva";
  return (
    <section aria-labelledby={id} className="flex flex-col gap-5 rounded-lg border border-line bg-card p-5 sm:p-6">
      <h2 id={id} className="font-display text-[18px] font-bold text-ink">
        {edicion.clase === "elegir" ? "¿Qué querés ofrecer?" : `${accion}: ${TITULO_EDICION[edicion.clase]}`}
      </h2>
      {edicion.clase === "elegir" && (
        <>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[repeat(auto-fit,minmax(170px,1fr))]">
            {OPCIONES_NUEVA.map((opcion) => (
              <button
                key={opcion.clase}
                type="button"
                onClick={() => onElegir(edicionNueva(opcion.clase))}
                className="flex cursor-pointer flex-col items-start gap-1 rounded-md border border-line bg-card p-3.5 text-left hover:border-primary hover:bg-primary-subtle"
              >
                <span className="text-[15px] font-bold text-ink">{opcion.titulo}</span>
                <span className="text-[13px] leading-[1.45] text-ink-secondary">{opcion.ayuda}</span>
              </button>
            ))}
          </div>
          <div className="flex justify-end">
            <Button variant="secondary" onClick={onCerrar}>
              Cancelar
            </Button>
          </div>
        </>
      )}
      {edicion.clase === "cuotas" && (
        <FormularioCuotas cuotas={edicion.cuotas} categorias={categorias} onCancelar={onCerrar} onGuardada={onGuardado} />
      )}
      {(edicion.clase === "descuento" || edicion.clase === "lleva_paga") && (
        <FormularioPromocion
          promo={edicion.promo}
          llevaPaga={edicion.clase === "lleva_paga"}
          categorias={categorias}
          onCancelar={onCerrar}
          onGuardada={onGuardado}
        />
      )}
      {edicion.clase === "efectivo" && (
        <>
          <DescuentoEfectivo onGuardado={onActualizado} />
          <div className="flex justify-end">
            <Button variant="secondary" onClick={onCerrar}>
              Cerrar
            </Button>
          </div>
        </>
      )}
      {edicion.clase === "envio" && (
        <>
          <p className="text-[14px] leading-[1.6] text-ink-secondary">
            El envío gratis depende de a dónde se manda, así que se configura en cada zona de envío con «Gratis desde».
            Las zonas que lo tengan aparecen en esta lista.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onCerrar}>
              Cancelar
            </Button>
            <Link
              href="/envios"
              className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-[15px] font-semibold text-primary-on shadow-sm hover:bg-primary-hover"
            >
              Ir a Envíos
            </Link>
          </div>
        </>
      )}
    </section>
  );
}
