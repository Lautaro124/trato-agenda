"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { useAvisos } from "@/components/ui/Avisos";
import { Button } from "@/components/ui/Button";
import { CampoNumero } from "@/components/ui/CampoNumero";
import { FilaInterruptor } from "@/components/ui/FilaInterruptor";
import { cn } from "@/lib/cn";
import { soloLectura } from "@/lib/equipo";
import { ErrorDeApi, formatearMonto } from "@/lib/productos";
import { guardarRetencion, obtenerRetencion, precioConRebaja, type ConfigRetencion, type Escalon, type Retencion } from "@/lib/retencion";
import { vendeServicios } from "@/lib/rubro";
import { useRequireSession, type Usuario } from "@/lib/session";

export default function RetencionPage() {
  const { user, status } = useRequireSession();
  const router = useRouter();
  const servicios = vendeServicios(user);

  // Las suscripciones son de las cuentas de servicios: las demás no tienen a quién retener.
  useEffect(() => {
    if (status === "authenticated" && user && !servicios) router.replace("/inicio");
  }, [status, user, servicios, router]);

  if (status !== "authenticated" || !user || !servicios) {
    return (
      <main className="grid min-h-dvh place-items-center bg-page p-6">
        <p className="text-sm text-muted">Cargando la retención…</p>
      </main>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader active="retencion" user={user} />
      <PantallaRetencion user={user} />
    </div>
  );
}

const PASOS = [
  { titulo: "Detecta la baja", texto: "«Quiero cancelar», «me paso a otro», «no lo uso más»." },
  { titulo: "Pregunta el motivo", texto: "Una pregunta abierta y, según el motivo, una de seguimiento." },
  { titulo: "Ofrece el escalón 1", texto: "La rebaja más chica para ese motivo." },
  { titulo: "Sube si la rechaza", texto: "De a un escalón, hasta el último que cargaste." },
  { titulo: "Cierra sin trabas", texto: "Si acepta, Mercado Pago le cobra menos. Si no, le da la baja." },
];

const ESCALONES = ["Oferta 1", "Oferta 2", "Tope"];
const CAMPO = "h-11 rounded-sm border border-line-strong bg-card px-3 text-[15px] text-ink outline-none focus:border-[var(--color-semantic-border-focus)]";

const aNumero = (texto: string) => Number(texto.replace(/\./g, "")) || 0;

function PantallaRetencion({ user }: Readonly<{ user: Usuario }>) {
  const { avisar } = useAvisos();
  const editable = !soloLectura(user, "catalogo");
  const [datos, setDatos] = useState<Retencion | null>(null);
  const [config, setConfig] = useState<ConfigRetencion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [motivo, setMotivo] = useState("competencia");
  const [ejemplo, setEjemplo] = useState("24.000");

  useEffect(() => {
    let cancelado = false;
    obtenerRetencion()
      .then((leida) => {
        if (cancelado) return;
        setDatos(leida);
        setConfig(leida.config);
      })
      .catch(() => !cancelado && setError("No pudimos cargar la retención. Probá de nuevo en un rato."));
    return () => {
      cancelado = true;
    };
  }, []);

  if (error) return <main className="flex-1 bg-page p-6 text-sm text-danger-text">{error}</main>;
  if (!datos || !config) return <main className="flex-1 bg-page p-6 text-sm text-muted">Cargando la retención…</main>;

  const cambiar = (cambios: Partial<ConfigRetencion>) => setConfig({ ...config, ...cambios });
  const delMotivo = config.motivos[motivo];
  const cambiarMotivo = (cambios: Partial<typeof delMotivo>) =>
    cambiar({ motivos: { ...config.motivos, [motivo]: { ...delMotivo, ...cambios } } });
  const cambiarEscalon = (indice: number, cambios: Partial<Escalon>) =>
    cambiarMotivo({ escalones: delMotivo.escalones.map((e, i) => (i === indice ? { ...e, ...cambios } : e)) });
  const precioEjemplo = aNumero(ejemplo) * 100;
  const catalogo = datos.motivos.find((m) => m.clave === motivo);

  const guardar = async () => {
    setGuardando(true);
    try {
      const guardada = await guardarRetencion(config);
      setDatos(guardada);
      setConfig(guardada.config);
      avisar("Guardamos la retención.");
    } catch (e) {
      avisar(e instanceof ErrorDeApi ? e.message : "No pudimos guardar la retención.", "error");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <main className="flex-1 bg-page px-4 pt-6 pb-10 md:px-6">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-8">
        <header className="flex flex-wrap items-end justify-between gap-6">
          <div className="flex max-w-[720px] flex-col gap-2">
            <h1 className="font-display text-[27px] leading-[1.15] font-bold tracking-[-0.025em] text-ink">Rebajas para retener</h1>
            <p className="text-[15px] leading-[1.55] text-ink-secondary">
              Cuando un cliente pide la baja de su suscripción, el asistente primero averigua por qué se va y recién después ofrece algo.
              Empieza por lo más chico y sube de a un escalón sólo si el cliente rechaza la oferta. Nunca pasa los límites que pongas acá.
            </p>
          </div>
          <FilaInterruptor
            titulo="Retención prendida"
            ayuda={config.activa ? "El asistente negocia antes de dar de baja." : "Las bajas se hacen sin ofertas."}
            checked={config.activa}
            onChange={(activa) => editable && cambiar({ activa })}
            className="bg-card"
          />
        </header>

        <section aria-labelledby="flujo" className="flex flex-col gap-4">
          <h2 id="flujo" className="font-display text-[21px] font-semibold text-ink">Cómo negocia el asistente</h2>
          <ol className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
            {PASOS.map((paso, i) => (
              <li key={paso.titulo} className="flex flex-col gap-1.5 rounded-lg border border-line bg-card p-4">
                <span className={cn("text-[12px] font-bold", i === PASOS.length - 1 ? "text-success-text" : "text-primary-hover")}>Paso {i + 1}</span>
                <strong className="text-[15px] text-ink">{paso.titulo}</strong>
                <span className="text-[13px] leading-[1.5] text-ink-secondary">{paso.texto}</span>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="limites" className="flex flex-col gap-4 rounded-lg border border-line bg-card p-6">
          <div className="flex flex-col gap-1">
            <h2 id="limites" className="font-display text-[21px] font-semibold text-ink">Límites para toda la cuenta</h2>
            <p className="text-[13px] text-ink-secondary">Ninguna oferta de ningún motivo puede pasarse de esto: lo controla Trato, no el asistente.</p>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
            <Limite etiqueta="Descuento máximo" unidad="%" valor={config.topePorcentaje} editable={editable} onCambiar={(topePorcentaje) => cambiar({ topePorcentaje })} />
            <Limite etiqueta="Duración máxima" unidad="cobros" valor={config.topeCobros} editable={editable} onCambiar={(topeCobros) => cambiar({ topeCobros })} />
            <Limite
              etiqueta="Una rebaja por cliente cada"
              unidad="meses"
              valor={config.mesesEntreRetenciones}
              editable={editable}
              onCambiar={(mesesEntreRetenciones) => cambiar({ mesesEntreRetenciones })}
            />
            <Limite etiqueta="Sólo si ya pagó al menos" unidad="cobros" valor={config.cobrosMinimos} editable={editable} onCambiar={(cobrosMinimos) => cambiar({ cobrosMinimos })} />
          </div>
          <p className="rounded-sm bg-sunken p-3 text-[13px] leading-[1.5] text-ink-secondary">
            Cuando se terminan los cobros con rebaja, Mercado Pago vuelve a cobrar el precio de lista y el asistente le avisa al cliente por WhatsApp.
          </p>
        </section>

        <section aria-labelledby="motivos" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 id="motivos" className="font-display text-[21px] font-semibold text-ink">Ofertas por motivo de baja</h2>
              <p className="text-[13px] text-ink-secondary">Hasta {datos.limites.maxEscalones} ofertas por motivo, cada una igual o mejor que la anterior.</p>
            </div>
            <label className="flex items-center gap-2 text-[13px] font-semibold text-ink">
              Calcular con un precio de{" "}
              <span className="flex items-center gap-1">
                $<CampoNumero value={ejemplo} onValueChange={setEjemplo} className={cn(CAMPO, "w-32")} aria-label="Precio de ejemplo por cobro" />
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-start gap-6">
            <nav aria-label="Motivos" className="flex flex-[1_1_240px] flex-col gap-2">
              {datos.motivos.map((m) => {
                const elegido = m.clave === motivo;
                const configurado = config.motivos[m.clave];
                const ultimo = configurado.escalones.at(-1);
                return (
                  <button
                    key={m.clave}
                    type="button"
                    aria-pressed={elegido}
                    onClick={() => setMotivo(m.clave)}
                    className={cn(
                      "flex min-h-14 cursor-pointer flex-col items-start justify-center gap-0.5 rounded-md border px-3.5 py-2.5 text-left",
                      elegido ? "border-primary bg-primary-subtle" : "border-line bg-card hover:bg-sunken",
                    )}
                  >
                    <span className="text-[15px] font-semibold text-ink">{m.nombre}</span>
                    <span className="text-[12px] text-ink-secondary">
                      {!configurado.activo ? "Apagado: usa «Otro motivo»" : ultimo ? `Tope ${ultimo.porcentaje}% × ${ultimo.cobros} cobros` : "Sin ofertas"}
                    </span>
                  </button>
                );
              })}
            </nav>

            <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-5 rounded-lg border border-line bg-card p-6">
              <div className="flex flex-col gap-1">
                <h3 className="font-display text-[18px] font-semibold text-ink">{catalogo?.nombre}</h3>
                <FilaInterruptor
                  titulo="Ofrecer rebajas por este motivo"
                  ayuda="Apagado, usa las ofertas de «Otro motivo»."
                  checked={delMotivo.activo}
                  onChange={(activo) => editable && cambiarMotivo({ activo })}
                />
              </div>

              {catalogo && (
                <div className="flex flex-col gap-2">
                  <span className="text-[13px] font-semibold text-ink">Qué averigua antes de ofrecer</span>
                  {catalogo.preguntas.map((p) => (
                    <p key={p} className="rounded-md bg-sunken px-3.5 py-2.5 text-[15px] leading-[1.5] text-ink">
                      «{p}»
                    </p>
                  ))}
                  {catalogo.regla && <p className="rounded-sm bg-warning-subtle px-3.5 py-2.5 text-[13px] leading-[1.5] text-warning-text">{catalogo.regla}</p>}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-separate border-spacing-0 overflow-clip rounded-md border border-line text-[13px]">
                  <thead>
                    <tr className="bg-sunken text-left">
                      <th scope="col" className="w-[18%] border-b border-line p-3 font-semibold">Escalón</th>
                      <th scope="col" className="w-[20%] border-b border-line p-3 font-semibold">Descuento</th>
                      <th scope="col" className="w-[20%] border-b border-line p-3 font-semibold">Durante</th>
                      <th scope="col" className="w-[16%] border-b border-line p-3 text-right font-semibold">Paga por cobro</th>
                      <th scope="col" className="w-[16%] border-b border-line p-3 text-right font-semibold">Resignás en total</th>
                      <th scope="col" className="w-[10%] border-b border-line p-3"><span className="sr-only">Acciones</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {delMotivo.escalones.map((escalon, i) => (
                      <FilaEscalon
                        key={i}
                        nombre={i === delMotivo.escalones.length - 1 && i > 0 ? "Tope" : ESCALONES[i]}
                        escalon={escalon}
                        precio={precioEjemplo}
                        editable={editable}
                        onCambiar={(cambios) => cambiarEscalon(i, cambios)}
                        onQuitar={() => cambiarMotivo({ escalones: delMotivo.escalones.filter((_, j) => j !== i) })}
                      />
                    ))}
                    {delMotivo.escalones.length === 0 && (
                      <tr>
                        <td colSpan={6} className="p-4 text-center text-ink-secondary">Sin ofertas para este motivo.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {editable && (
                <div className="flex flex-wrap gap-3">
                  <Button onClick={guardar} disabled={guardando}>
                    {guardando ? "Guardando…" : "Guardar"}
                  </Button>
                  {delMotivo.escalones.length < datos.limites.maxEscalones && (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        const anterior = delMotivo.escalones.at(-1);
                        const nuevo = anterior
                          ? { porcentaje: Math.min(anterior.porcentaje + 10, config.topePorcentaje), cobros: anterior.cobros }
                          : { porcentaje: 10, cobros: 2 };
                        cambiarMotivo({ escalones: [...delMotivo.escalones, nuevo] });
                      }}
                    >
                      Agregar oferta
                    </Button>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

function Limite({
  etiqueta,
  unidad,
  valor,
  editable,
  onCambiar,
}: Readonly<{ etiqueta: string; unidad: string; valor: number; editable: boolean; onCambiar: (valor: number) => void }>) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-semibold text-ink">
        {etiqueta}
      </label>
      <span className="flex items-center gap-2">
        <CampoNumero id={id} value={String(valor)} onValueChange={(t) => onCambiar(aNumero(t))} disabled={!editable} className={cn(CAMPO, "w-full")} />
        <span className="text-[13px] text-ink-secondary">{unidad}</span>
      </span>
    </div>
  );
}

function FilaEscalon({
  nombre,
  escalon,
  precio,
  editable,
  onCambiar,
  onQuitar,
}: Readonly<{
  nombre: string;
  escalon: Escalon;
  precio: number;
  editable: boolean;
  onCambiar: (cambios: Partial<Escalon>) => void;
  onQuitar: () => void;
}>) {
  const rebajado = precio > 0 ? precioConRebaja(precio, escalon.porcentaje) : 0;
  return (
    <tr>
      <th scope="row" className="border-b border-line p-3 text-left font-semibold text-ink">
        {nombre}
      </th>
      <td className="border-b border-line p-3">
        <span className="flex items-center gap-1.5">
          <CampoNumero
            value={String(escalon.porcentaje)}
            onValueChange={(t) => onCambiar({ porcentaje: aNumero(t) })}
            disabled={!editable}
            aria-label={`${nombre}: descuento en %`}
            className={cn(CAMPO, "w-20")}
          />
          %
        </span>
      </td>
      <td className="border-b border-line p-3">
        <span className="flex items-center gap-1.5">
          <CampoNumero
            value={String(escalon.cobros)}
            onValueChange={(t) => onCambiar({ cobros: aNumero(t) })}
            disabled={!editable}
            aria-label={`${nombre}: cantidad de cobros`}
            className={cn(CAMPO, "w-20")}
          />
          cobros
        </span>
      </td>
      <td className="border-b border-line p-3 text-right font-semibold tabular-nums">{precio > 0 ? formatearMonto(rebajado) : "—"}</td>
      <td className="border-b border-line p-3 text-right tabular-nums">{precio > 0 ? formatearMonto((precio - rebajado) * escalon.cobros) : "—"}</td>
      <td className="border-b border-line p-3 text-right">
        {editable && (
          <Button variant="ghost" size="sm" onClick={onQuitar} aria-label={`Quitar ${nombre}`}>
            Quitar
          </Button>
        )}
      </td>
    </tr>
  );
}
