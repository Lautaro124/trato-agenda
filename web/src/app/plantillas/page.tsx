"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { EditorPlantilla } from "@/components/plantillas/EditorPlantilla";
import { ListaPlantillas } from "@/components/plantillas/ListaPlantillas";
import { NuevaVariableDialog } from "@/components/plantillas/NuevaVariableDialog";
import { VariablesPlantillas } from "@/components/plantillas/VariablesPlantillas";
import { VistaPreviaPlantilla } from "@/components/plantillas/VistaPreviaPlantilla";
import { useAvisos } from "@/components/ui/Avisos";
import { Button } from "@/components/ui/Button";
import type { InsertarDato } from "@/components/ui/TextoConDatos";
import { tiene } from "@/lib/asistentes";
import { cn } from "@/lib/cn";
import { useMediaQuery } from "@/lib/pantalla";
import {
  activarPlantilla,
  cambiarVariable,
  crearPlantilla,
  descartarPlantilla,
  eliminarPlantilla,
  eliminarVariable,
  esEditable,
  guardarPlantilla,
  LARGO_MAX_NOMBRE,
  mandarARevision,
  obtenerPlantillas,
  personalizarPlantilla,
  valoresDeEjemplo,
  type ConfiguracionPlantillas,
  type DatosPlantilla,
  type Plantilla,
  type TipoVariable,
  type VariablePropia,
} from "@/lib/plantillas";
import { ErrorDeApi } from "@/lib/productos";
import { useRequireSession } from "@/lib/session";

function Cargando() {
  return (
    <main className="grid min-h-dvh place-items-center bg-page p-6">
      <p className="text-sm text-ink-secondary">Cargando las plantillas…</p>
    </main>
  );
}

export default function PlantillasPage() {
  const { user, status } = useRequireSession();
  const router = useRouter();
  // Las plantillas son de la API oficial y hoy sólo tienen usos en ventas.
  const disponible = tiene(user, "ventas");

  useEffect(() => {
    if (status === "authenticated" && user && !disponible) router.replace("/inicio");
  }, [status, user, disponible, router]);

  if (status !== "authenticated" || !user || !disponible) return <Cargando />;

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader active="plantillas" user={user} />
      <Plantillas />
    </div>
  );
}

function iguales(a: DatosPlantilla, b: DatosPlantilla): boolean {
  return a.nombre === b.nombre && a.envio === b.envio && a.texto === b.texto;
}

/** Lo que cambió y todavía no se guardó. */
function cambiosEntre(config: ConfiguracionPlantillas, guardada: ConfiguracionPlantillas) {
  return {
    plantillas: config.plantillas.filter((plantilla) => {
      const previa = guardada.plantillas.find(({ id }) => id === plantilla.id);
      return previa !== undefined && !iguales(plantilla, previa);
    }),
    variables: config.variables.filter((variable) => {
      const previa = guardada.variables.find(({ clave }) => clave === variable.clave);
      return previa !== undefined && previa.valor !== variable.valor;
    }),
  };
}

const VISTAS = [
  ["plantillas", "Plantillas"],
  ["variables", "Variables"],
] as const;
const MODOS = [
  ["editar", "Editar"],
  ["previa", "Así lo ve el cliente"],
] as const;

function Plantillas() {
  const { avisar, confirmar } = useAvisos();
  // `config` es lo que se ve y se edita; `guardada`, lo último que confirmó la API.
  const [config, setConfig] = useState<ConfiguracionPlantillas | null>(null);
  const [guardada, setGuardada] = useState<ConfiguracionPlantillas | null>(null);
  const [errorDeCarga, setErrorDeCarga] = useState(false);
  const [vista, setVista] = useState<(typeof VISTAS)[number][0]>("plantillas");
  const [modo, setModo] = useState<(typeof MODOS)[number][0]>("editar");
  const [elegida, setElegida] = useState<string | null>(null);
  // En el celular se ve la lista o el editor de a uno.
  const [editandoEnCelular, setEditandoEnCelular] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const enCurso = useRef(false);
  const [creandoVariable, setCreandoVariable] = useState(false);
  const insertar = useRef<InsertarDato>(null);
  // Con menos de 1440px la vista previa es una pestaña del editor. En rem: un corte en px queda antes que `md` en el CSS y pierde.
  const conColumnaPrevia = useMediaQuery("(min-width: 90rem)");
  // Guardar va arriba desde md; en el celular, en una barra fija abajo. Uno solo, para no repetir el aviso.
  const guardarArriba = useMediaQuery("(min-width: 768px)");

  useEffect(() => {
    let vigente = true;
    obtenerPlantillas().then(
      (datos) => {
        if (!vigente) return;
        setConfig(datos);
        setGuardada(datos);
        setElegida(datos.plantillas[0]?.id ?? null);
      },
      () => vigente && setErrorDeCarga(true),
    );
    return () => {
      vigente = false;
    };
  }, []);

  const cambios = config && guardada ? cambiosEntre(config, guardada) : { plantillas: [], variables: [] };
  const hayCambios = cambios.plantillas.length + cambios.variables.length > 0;

  // Avisa antes de cerrar la pestaña con cambios sin guardar.
  useEffect(() => {
    if (!hayCambios) return;
    const avisarAlSalir = (evento: BeforeUnloadEvent) => evento.preventDefault();
    window.addEventListener("beforeunload", avisarAlSalir);
    return () => window.removeEventListener("beforeunload", avisarAlSalir);
  }, [hayCambios]);

  if (errorDeCarga) {
    return (
      <main className="w-full flex-1 px-4 py-8 md:px-6 xl:px-8">
        <p role="alert" className="rounded-md bg-danger-subtle px-4 py-3 text-danger-text">
          No pudimos cargar las plantillas. Probá de nuevo en un rato.
        </p>
      </main>
    );
  }
  if (!config || !guardada) return <Cargando />;

  const actual = config.plantillas.find(({ id }) => id === elegida) ?? config.plantillas[0] ?? null;

  /** Cambia las dos copias: lo que ya confirmó la API no queda como pendiente. */
  const enAmbas = (cambio: (previa: ConfiguracionPlantillas) => ConfiguracionPlantillas) => {
    setConfig((previa) => previa && cambio(previa));
    setGuardada((previa) => previa && cambio(previa));
  };

  const elegir = (id: string) => {
    setElegida(id);
    setModo("editar");
    setEditandoEnCelular(true);
  };

  const cambiarActual = (datos: Partial<DatosPlantilla>) =>
    setConfig(
      (previa) =>
        previa && {
          ...previa,
          plantillas: previa.plantillas.map((plantilla) => (plantilla.id === actual?.id ? { ...plantilla, ...datos } : plantilla)),
        },
    );

  const cambiarValor = (clave: string, valor: string) =>
    setConfig(
      (previa) =>
        previa && {
          ...previa,
          variables: previa.variables.map((variable) => (variable.clave === clave ? { ...variable, valor } : variable)),
        },
    );

  /** Una operación por vez. Devuelve true si terminó bien; si falla, muestra el motivo. */
  const hacer = async (tarea: () => Promise<void>, mensajeDeError: string): Promise<boolean> => {
    if (enCurso.current) return false;
    enCurso.current = true;
    setOcupado(true);
    try {
      await tarea();
      return true;
    } catch (err) {
      avisar(err instanceof ErrorDeApi ? err.message : mensajeDeError, "error");
      return false;
    } finally {
      enCurso.current = false;
      setOcupado(false);
    }
  };

  /** Lo que respondió la API por una plantilla. Lo que el dueño siguió escribiendo mientras tanto no se pisa. */
  const recibir = (respuesta: Plantilla, enviada: Plantilla) => {
    const { id, estado } = respuesta;
    // Cambiar el texto o volver a revisión apaga el envío automático.
    const apaga = !respuesta.deTrato && estado !== enviada.estado;
    const activas = (previa: ConfiguracionPlantillas) => ({
      activaPago: apaga && previa.activaPago === id ? null : previa.activaPago,
      activaSeguimiento: apaga && previa.activaSeguimiento === id ? null : previa.activaSeguimiento,
    });
    const rechazo = respuesta.rechazo ?? (estado === "rechazada" ? enviada.rechazo : null);
    setGuardada(
      (previa) =>
        previa && {
          ...previa,
          ...activas(previa),
          plantillas: previa.plantillas.map((p) => (p.id === id ? { ...respuesta, rechazo } : p)),
        },
    );
    setConfig(
      (previa) =>
        previa && {
          ...previa,
          ...activas(previa),
          plantillas: previa.plantillas.map((p) => {
            if (p.id !== id) return p;
            return iguales(p, enviada) ? { ...respuesta, rechazo } : { ...p, estado, rechazo };
          }),
        },
    );
  };

  /** Una de Trato cambiada se guarda como propia nueva: la de Trato queda descartada y se pasa a la nueva. */
  const personalizar = async (enviada: Plantilla): Promise<string> => {
    const { plantilla: nueva, activaPago, activaSeguimiento } = await personalizarPlantilla(enviada.id, enviada);
    const conNueva = (previa: ConfiguracionPlantillas, original: Plantilla | undefined): ConfiguracionPlantillas => ({
      ...previa,
      activaPago,
      activaSeguimiento,
      plantillas: [
        ...previa.plantillas.filter(({ deTrato }) => !deTrato),
        nueva,
        ...previa.plantillas
          .filter(({ deTrato }) => deTrato)
          .map((p) => (p.id === enviada.id ? { ...(original ?? p), descartada: true } : p)),
      ],
    });
    const original = guardada.plantillas.find(({ id }) => id === enviada.id);
    setGuardada((previa) => previa && conNueva(previa, original));
    setConfig((previa) => previa && conNueva(previa, original));
    if (elegida === enviada.id || actual?.id === enviada.id) setElegida(nueva.id);
    return nueva.id;
  };

  /** Antes de reemplazar alguna de Trato, el dueño confirma. */
  const confirmarPersonalizar = async (): Promise<boolean> => {
    const deTrato = cambios.plantillas.filter(({ deTrato }) => deTrato);
    if (deTrato.length === 0) return true;
    const usaPago = deTrato.some(({ id }) => id === config.activaPago);
    const usaSeguimiento = deTrato.some(({ id }) => id === config.activaSeguimiento);
    return confirmar({
      titulo: "¿Guardar como plantilla tuya?",
      texto:
        "Tus cambios se guardan en una plantilla nueva, que Meta tiene que revisar antes de usarla. La de Trato deja de usarse; podés volver a usarla cuando quieras." +
        (usaPago ? " El aviso de pago se apaga hasta que actives tu versión aprobada." : "") +
        (usaSeguimiento ? " El seguimiento de compras se apaga hasta que actives tu versión aprobada." : ""),
      confirmar: "Sí, guardar",
    });
  };

  /** Guarda lo que se ve. Devuelve qué id nuevo tomó cada plantilla de Trato que se personalizó. */
  const guardarPendientes = async (): Promise<Map<string, string>> => {
    const vacia = cambios.variables.find(({ valor }) => !valor.trim());
    if (vacia) throw new ErrorDeApi(`«${vacia.etiqueta}» no puede quedar vacía.`);
    for (const enviada of cambios.variables) {
      const respuesta = await cambiarVariable(enviada.clave, enviada.valor);
      const poner = (variable: VariablePropia, soloSiEs?: string) =>
        variable.clave === respuesta.clave && (soloSiEs === undefined || variable.valor === soloSiEs) ? respuesta : variable;
      setGuardada((previa) => previa && { ...previa, variables: previa.variables.map((v) => poner(v)) });
      setConfig((previa) => previa && { ...previa, variables: previa.variables.map((v) => poner(v, enviada.valor)) });
    }
    const nuevas = new Map<string, string>();
    for (const enviada of cambios.plantillas) {
      if (enviada.deTrato) nuevas.set(enviada.id, await personalizar(enviada));
      else recibir(await guardarPlantilla(enviada), enviada);
    }
    return nuevas;
  };

  const guardar = async () => {
    if (!(await confirmarPersonalizar())) return;
    if (await hacer(async () => {
        await guardarPendientes();
      }, "No pudimos guardar los cambios. Probá de nuevo.")) avisar("Cambios guardados.", "exito");
  };

  const agregar = (datos: DatosPlantilla) =>
    hacer(async () => {
      const nueva = await crearPlantilla(datos);
      // Después de las propias y antes de las de Trato, como la manda la API.
      enAmbas((previa) => ({
        ...previa,
        plantillas: [
          ...previa.plantillas.filter(({ deTrato }) => !deTrato),
          nueva,
          ...previa.plantillas.filter(({ deTrato }) => deTrato),
        ],
      }));
      setVista("plantillas");
      elegir(nueva.id);
    }, "No pudimos crear la plantilla. Probá de nuevo.");

  const eliminar = async (plantilla: Plantilla) => {
    const ok = await confirmar({
      titulo: "¿Eliminar la plantilla?",
      texto: "Se borra de Trato y no se puede recuperar. Si ya la mandaste a Meta, ahí sigue. Tus variables no se borran.",
      confirmar: "Sí, eliminar",
      tono: "peligro",
    });
    if (!ok) return;
    await hacer(async () => {
      await eliminarPlantilla(plantilla.id);
      enAmbas((previa) => ({
        ...previa,
        activaPago: previa.activaPago === plantilla.id ? null : previa.activaPago,
        activaSeguimiento: previa.activaSeguimiento === plantilla.id ? null : previa.activaSeguimiento,
        plantillas: previa.plantillas.filter(({ id }) => id !== plantilla.id),
      }));
      setElegida(null);
      setEditandoEnCelular(false);
    }, "No pudimos eliminar la plantilla. Probá de nuevo.");
  };

  const revisar = async (plantilla: Plantilla) => {
    if (!(await confirmarPersonalizar())) return;
    const ok = await hacer(async () => {
      // A Meta va lo guardado: primero se guarda lo que se ve.
      const nuevas = await guardarPendientes();
      const id = nuevas.get(plantilla.id) ?? plantilla.id;
      recibir(await mandarARevision(id), { ...plantilla, id, deTrato: id === plantilla.id && plantilla.deTrato });
    }, "Meta no respondió. Actualizá la página en unos minutos para ver si se creó.");
    if (ok) avisar("Listo. Actualizá la página más tarde para ver si Meta la aprobó.", "exito");
  };

  /** Dejar de usar una de Trato (o volver a usarla). Lo que se había cambiado sin guardar se descarta. */
  const descartar = (plantilla: Plantilla, descartada: boolean) =>
    hacer(async () => {
      const { activaPago, activaSeguimiento } = await descartarPlantilla(plantilla.id, descartada);
      const original = guardada.plantillas.find(({ id }) => id === plantilla.id) ?? plantilla;
      enAmbas((previa) => ({
        ...previa,
        activaPago,
        activaSeguimiento,
        plantillas: previa.plantillas.map((p) => (p.id === plantilla.id ? { ...original, descartada } : p)),
      }));
      avisar(descartada ? "Listo, ya no la usás." : "Listo, la volviste a usar.", "exito");
    }, "No pudimos guardar el cambio. Probá de nuevo.");

  const activar = (id: string, activa: boolean) =>
    hacer(async () => {
      const activas = await activarPlantilla(id, activa);
      enAmbas((previa) => ({ ...previa, ...activas }));
    }, "No pudimos guardar el cambio. Probá de nuevo.");

  const borrarVariable = async (variable: VariablePropia) => {
    const ok = await confirmar({
      titulo: `¿Eliminar «${variable.etiqueta}»?`,
      texto: "No se puede recuperar. Ninguna de tus plantillas la usa.",
      confirmar: "Sí, eliminar",
      tono: "peligro",
    });
    if (!ok) return;
    await hacer(async () => {
      await eliminarVariable(variable.clave);
      enAmbas((previa) => ({ ...previa, variables: previa.variables.filter(({ clave }) => clave !== variable.clave) }));
    }, "No pudimos eliminar la variable. Probá de nuevo.");
  };

  const seInserta = (tipo: TipoVariable) =>
    vista === "plantillas" && actual !== null && esEditable(actual) && (tipo === "fija" || actual.envio === "manual");

  const variableCreada = (variable: VariablePropia) => {
    enAmbas((previa) => ({ ...previa, variables: [...previa.variables, variable] }));
    if (seInserta(variable.tipo)) insertar.current?.(variable.clave);
    setCreandoVariable(false);
  };

  const estadoDeGuardado = (
    <span className="text-[13.5px] text-ink-secondary" aria-live="polite">
      {hayCambios ? "Tenés cambios sin guardar." : "Todo guardado."}
    </span>
  );
  const previa = actual && (
    <VistaPreviaPlantilla
      titulo="Así lo ve el cliente"
      negocio={config.negocio}
      texto={actual.texto}
      valores={valoresDeEjemplo(config.negocio, config.variables)}
      nota="Lo resaltado sale de las variables. Los datos del cliente y los valores que se escriben al enviar son ejemplos."
    />
  );

  return (
    <main className="flex w-full flex-1 flex-col gap-6 px-4 pt-6 pb-28 md:px-6 md:pt-8 md:pb-16 xl:px-8">
      <div className={cn("flex flex-wrap items-end justify-between gap-4", editandoEnCelular && "max-md:hidden")}>
        <div className="flex max-w-[600px] flex-col gap-1">
          <h1 className="font-display text-[30px] leading-tight font-extrabold text-ink">Mensajes para retomar</h1>
          <p className="text-ink-secondary">
            Los mensajes que podés mandar cuando pasaron más de 24 horas desde que tu cliente te escribió. Meta tiene que
            aprobarlos antes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 max-md:w-full">
          {guardarArriba && estadoDeGuardado}
          {guardarArriba && (
            <Button variant="secondary" className="min-h-11" disabled={!hayCambios || ocupado} onClick={() => void guardar()}>
              Guardar cambios
            </Button>
          )}
          <Button
            variant="secondary"
            className="min-h-11 max-md:w-full"
            disabled={ocupado}
            onClick={() => void agregar({ nombre: "Nueva plantilla", envio: "manual", texto: "" })}
          >
            Nueva plantilla
          </Button>
        </div>
      </div>

      {!config.conectada && (
        <p className="rounded-md bg-warning-subtle px-4 py-3 text-sm text-warning-text">
          Podés preparar tus plantillas, pero para mandarlas a revisión tenés que{" "}
          <Link href="/vincular/oficial" className="font-bold underline">
            conectar tu WhatsApp Business
          </Link>
          .
        </p>
      )}

      <fieldset
        aria-label="Qué querés ver"
        className={cn("flex min-w-0 gap-1 self-start rounded-md bg-sunken p-1 max-md:w-full", editandoEnCelular && "max-md:hidden")}
      >
        {VISTAS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={vista === id}
            onClick={() => {
              setVista(id);
              setEditandoEnCelular(false);
            }}
            className={cn(
              "min-h-11 cursor-pointer rounded-[9px] px-4 text-sm font-bold max-md:flex-1",
              vista === id ? "bg-card text-ink shadow-sm" : "text-ink-secondary hover:text-ink",
            )}
          >
            {label}
          </button>
        ))}
      </fieldset>

      {vista === "variables" ? (
        <VariablesPlantillas
          variables={config.variables}
          plantillas={config.plantillas}
          negocio={config.negocio}
          ocupado={ocupado}
          onCambiar={cambiarValor}
          onCrear={() => setCreandoVariable(true)}
          onEliminar={(variable) => void borrarVariable(variable)}
        />
      ) : (
        <div className="grid items-start gap-5 md:grid-cols-[minmax(240px,300px)_minmax(0,1fr)] min-[90rem]:grid-cols-[minmax(260px,300px)_minmax(0,1fr)_minmax(280px,360px)] min-[90rem]:gap-6">
          <ListaPlantillas
            plantillas={config.plantillas}
            elegida={actual?.id ?? null}
            onElegir={elegir}
            className={cn(editandoEnCelular && "max-md:hidden")}
          />

          {actual && (
            <div className={cn("flex min-w-0 flex-col gap-3", !editandoEnCelular && "max-md:hidden")}>
              <div className="flex flex-wrap items-center justify-between gap-2 min-[90rem]:hidden">
                <button
                  type="button"
                  onClick={() => setEditandoEnCelular(false)}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-1 text-[14px] font-bold text-link md:hidden"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                  Plantillas
                </button>
                <fieldset
                  aria-label="Vista de la plantilla"
                  className="min-w-0 ml-auto flex gap-1 rounded-md bg-sunken p-1 max-md:w-full"
                >
                  {MODOS.map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={modo === id}
                      onClick={() => setModo(id)}
                      className={cn(
                        "min-h-11 cursor-pointer rounded-sm px-3 text-[13.5px] font-bold max-md:flex-1",
                        modo === id ? "bg-card text-ink shadow-sm" : "text-ink-secondary",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </fieldset>
              </div>
              {modo === "previa" && !conColumnaPrevia && previa}
              <div className={cn(modo === "previa" && "max-[90rem]:hidden")}>
                <EditorPlantilla
                  plantilla={actual}
                  variables={config.variables}
                  negocio={config.negocio}
                  conectada={config.conectada}
                  activa={config.activaPago === actual.id || config.activaSeguimiento === actual.id}
                  modificada={cambios.plantillas.some(({ id }) => id === actual.id)}
                  ocupado={ocupado}
                  insertar={insertar}
                  onCambio={cambiarActual}
                  onVariable={cambiarValor}
                  onCrearVariable={() => setCreandoVariable(true)}
                  onDuplicar={() =>
                    void agregar({
                      nombre: `${actual.nombre.slice(0, LARGO_MAX_NOMBRE - 8)} (copia)`,
                      envio: actual.envio,
                      texto: actual.texto,
                    })
                  }
                  onEliminar={() => void eliminar(actual)}
                  onRevision={() => void revisar(actual)}
                  onActivar={(activa) => void activar(actual.id, activa)}
                  onDescartar={(descartada) => void descartar(actual, descartada)}
                />
              </div>
            </div>
          )}

          {conColumnaPrevia && <div className="sticky top-4 min-w-0">{previa}</div>}
        </div>
      )}

      {!guardarArriba && hayCambios && (
        <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-end gap-3 rounded-lg border border-line bg-card p-3 shadow-lg">
          {estadoDeGuardado}
          <Button className="min-h-11 w-full" disabled={ocupado} onClick={() => void guardar()}>
            Guardar cambios
          </Button>
        </div>
      )}

      {creandoVariable && (
        <NuevaVariableDialog
          seInserta={seInserta}
          onCreada={variableCreada}
          onCancelar={() => setCreandoVariable(false)}
        />
      )}
    </main>
  );
}
