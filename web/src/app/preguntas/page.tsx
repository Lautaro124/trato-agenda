"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { AvisoSinAtender } from "@/components/preguntas/AvisoSinAtender";
import { EditorPregunta, type ProductoElegible } from "@/components/preguntas/EditorPregunta";
import { LineaDeMomentos, type VistaDeLista } from "@/components/preguntas/LineaDeMomentos";
import { Button } from "@/components/ui/Button";
import { useAvisos } from "@/components/ui/Avisos";
import { obtenerAsistentes, tiene, usaPreguntas, type EstadoAsistente } from "@/lib/asistentes";
import { listarEtiquetas, type EtiquetaChat } from "@/lib/etiquetas";
import {
  coherentes,
  guardarPreguntas,
  MAX_PREGUNTAS,
  obtenerPreguntas,
  preguntaNueva,
  problemaDe,
  type MomentoPregunta,
  type PreguntaPedido,
} from "@/lib/preguntas";
import { ErrorDeApi, listarCategorias, listarProductos } from "@/lib/productos";
import { useRequireSession, type Usuario } from "@/lib/session";

function Cargando() {
  return (
    <main className="grid min-h-dvh place-items-center bg-page p-6">
      <p className="text-sm text-muted">Cargando las preguntas…</p>
    </main>
  );
}

export default function PreguntasPage() {
  const { user, status } = useRequireSession();
  const router = useRouter();
  const disponible = usaPreguntas(user);

  // Con un solo asistente que no vende no hay pedidos ni a quién derivar.
  useEffect(() => {
    if (status === "authenticated" && user && !disponible) router.replace("/inicio");
  }, [status, user, disponible, router]);

  if (status !== "authenticated" || !user || !disponible) return <Cargando />;

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader active="preguntas" user={user} />
      <Preguntas user={user} />
    </div>
  );
}

/** Todo el catálogo activo, para elegir a qué productos aplica una pregunta. */
async function todosLosProductos(): Promise<ProductoElegible[]> {
  const productos: ProductoElegible[] = [];
  for (let pagina = 1; pagina <= 50; pagina++) {
    const listado = await listarProductos({ pagina });
    productos.push(...listado.productos.map((producto) => ({ id: producto.id, nombre: producto.nombre })));
    if (pagina * listado.porPagina >= listado.total || listado.productos.length === 0) break;
  }
  return productos;
}

/** Lo que se está editando: la lista entera con el cambio, porque una pregunta puede arrastrar a las que dependen de ella. */
type Edicion = { id: string; nueva: boolean; lista: PreguntaPedido[]; inicial: string };

function Preguntas({ user }: Readonly<{ user: Usuario }>) {
  const { avisar, confirmar } = useAvisos();
  const [preguntas, setPreguntas] = useState<PreguntaPedido[] | null>(null);
  const [productos, setProductos] = useState<ProductoElegible[]>([]);
  const [categorias, setCategorias] = useState<string[]>([]);
  const [etiquetas, setEtiquetas] = useState<EtiquetaChat[]>([]);
  const [asistentes, setAsistentes] = useState<EstadoAsistente[]>([]);
  const [vista, setVista] = useState<VistaDeLista>({ busqueda: "", expandidos: [] });
  const [edicion, setEdicion] = useState<Edicion | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [problema, setProblema] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    Promise.all([obtenerPreguntas(), todosLosProductos()])
      .then(([lista, catalogo]) => {
        if (!vigente) return;
        setPreguntas(lista);
        setProductos(catalogo);
      })
      .catch(() => vigente && setError("No pudimos cargar las preguntas. Probá de nuevo en un rato."));
    // Sólo hacen falta para algunas acciones (y alguien del equipo puede no ver los chats): sin ellas se edita igual.
    listarCategorias()
      .then((lista) => vigente && setCategorias(lista.map((categoria) => categoria.nombre)))
      .catch(() => undefined);
    listarEtiquetas()
      .then((lista) => vigente && setEtiquetas(lista))
      .catch(() => undefined);
    // Para avisar si una respuesta lleva a uno que no puede atender.
    obtenerAsistentes()
      .then((panel) => vigente && setAsistentes(panel.asistentes))
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, []);

  const hayCambios = edicion !== null && JSON.stringify(edicion.lista) !== edicion.inicial;

  // Avisa antes de cerrar la pestaña con cambios sin guardar.
  useEffect(() => {
    if (!hayCambios) return;
    const avisarAlSalir = (evento: BeforeUnloadEvent) => evento.preventDefault();
    window.addEventListener("beforeunload", avisarAlSalir);
    return () => window.removeEventListener("beforeunload", avisarAlSalir);
  }, [hayCambios]);

  if (error) {
    return (
      <main className="w-full flex-1 px-4 py-8 md:px-6 xl:px-8">
        <p role="alert" className="rounded-md bg-danger-subtle px-4 py-3 text-danger-text">
          {error}
        </p>
      </main>
    );
  }
  if (preguntas === null) return <Cargando />;

  const editar = (id: string, lista: PreguntaPedido[], nueva: boolean) => {
    setProblema(null);
    setEdicion({ id, nueva, lista, inicial: JSON.stringify(lista) });
    window.scrollTo({ top: 0 });
  };

  const agregar = (momento: MomentoPregunta) => {
    if (preguntas.length >= MAX_PREGUNTAS) {
      avisar(`Podés tener hasta ${MAX_PREGUNTAS} preguntas.`, "error");
      return;
    }
    const nueva = preguntaNueva(momento);
    editar(nueva.id, coherentes([...preguntas, nueva]), true);
  };

  /** Guarda la lista entera; si la API la rechaza, avisa y devuelve false. */
  const guardarLista = async (lista: PreguntaPedido[], aviso?: string): Promise<boolean> => {
    setGuardando(true);
    try {
      setPreguntas(await guardarPreguntas(lista));
      if (aviso) avisar(aviso, "exito");
      return true;
    } catch (err) {
      avisar(err instanceof ErrorDeApi ? err.message : "No pudimos guardar las preguntas. Probá de nuevo.", "error");
      return false;
    } finally {
      setGuardando(false);
    }
  };

  const mover = async (id: string, delta: -1 | 1) => {
    if (guardando) return;
    const desde = preguntas.findIndex((pregunta) => pregunta.id === id);
    const hasta = desde + delta;
    const vecina = preguntas[hasta];
    if (!vecina || vecina.momento !== preguntas[desde].momento) return;
    const previas = preguntas;
    const copia = [...previas];
    [copia[desde], copia[hasta]] = [copia[hasta], copia[desde]];
    const [primera, segunda] = delta === 1 ? [vecina, preguntas[desde]] : [preguntas[desde], vecina];
    if (primera.dependeDe?.preguntaId === segunda.id) {
      avisar("Una pregunta que depende de otra va después de esa.", "info");
      return;
    }
    // Se ve al instante; si no se pudo guardar, vuelve a como estaba.
    setPreguntas(copia);
    if (!(await guardarLista(copia))) setPreguntas(previas);
  };

  if (edicion) {
    const actual = edicion.lista.find((pregunta) => pregunta.id === edicion.id);
    if (!actual) return null;

    const cambiar = (cambiada: PreguntaPedido) => {
      setProblema(null);
      // Sobre lo último: una imagen puede terminar de subirse después de salir del editor.
      setEdicion((previa) =>
        previa?.id === cambiada.id
          ? { ...previa, lista: coherentes(previa.lista.map((otra) => (otra.id === cambiada.id ? cambiada : otra))) }
          : previa,
      );
    };

    const volver = async () => {
      if (hayCambios) {
        const ok = await confirmar({
          titulo: "¿Salir sin guardar?",
          texto: "Se pierde lo que cambiaste en esta pregunta.",
          confirmar: "Salir sin guardar",
          cancelar: "Seguir editando",
          tono: "neutro",
        });
        if (!ok) return;
      }
      setEdicion(null);
    };

    const guardar = async () => {
      const falta = problemaDe(actual);
      setProblema(falta);
      if (falta) return;
      if (await guardarLista(edicion.lista, "Pregunta guardada. El asistente ya la usa.")) setEdicion(null);
    };

    const eliminar = async () => {
      const dependientes = preguntas.some((otra) => otra.dependeDe?.preguntaId === actual.id);
      const ok = await confirmar({
        titulo: "¿Eliminar la pregunta?",
        texto:
          (dependientes ? "Las que dependen de ésta pasan a hacerse siempre. " : "") + "Los pedidos ya hechos conservan sus respuestas.",
        confirmar: "Sí, eliminar",
        tono: "peligro",
      });
      if (!ok) return;
      const restantes = coherentes(preguntas.filter((otra) => otra.id !== actual.id));
      if (await guardarLista(restantes, "Pregunta eliminada.")) setEdicion(null);
    };

    return (
      <main className="w-full flex-1 px-4 pt-6 pb-16 md:px-6 md:pt-8 xl:px-8">
        <div className="@container">
          <div className="flex max-w-[880px] flex-col gap-5 @min-[1040px]:max-w-[1680px]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Volver a las preguntas"
                  onClick={() => void volver()}
                  className="-ml-2 grid size-11 flex-none cursor-pointer place-items-center rounded-md text-ink hover:bg-sunken"
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </button>
                <h1 className="font-display text-[26px] leading-tight font-extrabold text-ink">
                  {edicion.nueva ? "Nueva pregunta" : "Editar pregunta"}
                </h1>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => void volver()} className="min-h-11">
                  Cancelar
                </Button>
                <Button onClick={() => void guardar()} disabled={guardando} className="min-h-11">
                  {guardando ? "Guardando…" : "Guardar"}
                </Button>
              </div>
            </div>
            {problema && (
              <p role="alert" className="rounded-md bg-danger-subtle px-4 py-3 text-[14px] font-semibold text-danger-text">
                {problema}
              </p>
            )}
            <EditorPregunta
              key={actual.id}
              pregunta={actual}
              todas={edicion.lista}
              productos={productos}
              opcionesDeAccion={{
                categorias,
                etiquetas,
                onEtiquetaNueva: (nueva) => setEtiquetas((previas) => [...previas, nueva]),
                asistentes: user.asistentes,
                incompletos: asistentes.filter(({ falta }) => falta !== null).map(({ id }) => id),
              }}
              onCambio={cambiar}
              pie={
                !edicion.nueva && (
                  <Button
                    variant="ghost"
                    onClick={() => void eliminar()}
                    disabled={guardando}
                    className="min-h-11 text-danger-text hover:bg-danger-subtle"
                  >
                    Eliminar pregunta
                  </Button>
                )
              }
            />
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="w-full flex-1 px-4 pt-6 pb-16 md:px-6 md:pt-8 xl:px-8">
      <div className="flex max-w-[2200px] flex-col gap-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex max-w-[600px] flex-[1_1_320px] flex-col gap-1">
            <h1 className="font-display text-[30px] leading-tight font-extrabold text-ink">Preguntas</h1>
            <p className="text-ink-secondary">Lo que el asistente le pregunta al cliente, en el orden de la charla.</p>
          </div>
          <Button onClick={() => agregar(tiene(user, "ventas") ? "pedido" : "inicio")} className="min-h-11">
            Nueva pregunta
          </Button>
        </div>
        <AvisoSinAtender preguntas={preguntas} asistentes={asistentes} />
        <LineaDeMomentos
          preguntas={preguntas}
          productos={productos}
          vista={vista}
          onVista={setVista}
          onAbrir={(id) => editar(id, preguntas, false)}
          onAgregar={agregar}
          onMover={(id, delta) => void mover(id, delta)}
        />
      </div>
    </main>
  );
}
