"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { MarcoAdmin } from "@/components/admin/MarcoAdmin";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { crearEdicion, ESTADOS, listarEdiciones, type ResumenEdicion } from "@/lib/novedades";
import { useSession } from "@/lib/session";

const FECHA = new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeStyle: "short" });

function Progreso({ edicion }: Readonly<{ edicion: ResumenEdicion }>) {
  if (edicion.estado === "borrador") return <span className="text-muted">—</span>;
  return (
    <span>
      {edicion.enviados} de {edicion.total}
      {edicion.fallidos > 0 ? <span className="text-danger-text"> · {edicion.fallidos} con error</span> : null}
    </span>
  );
}

/** Lista de ediciones del email de novedades. */
export default function AdminNovedadesPage() {
  const router = useRouter();
  const { user } = useSession();
  const [ediciones, setEdiciones] = useState<ResumenEdicion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creando, setCreando] = useState(false);

  useEffect(() => {
    if (!user?.esAdmin) return;
    let vigente = true;
    const cargar = () =>
      listarEdiciones()
        .then((lista) => {
          if (!vigente) return;
          setEdiciones(lista);
          // Un corte de red en una actualización no deja el error pegado: la siguiente que anda lo limpia.
          setError(null);
        })
        .catch((e: Error) => vigente && setError(e.message));
    void cargar();
    // Mientras alguna se manda, el progreso se actualiza solo.
    const timer = setInterval(() => void cargar(), 10_000);
    return () => {
      vigente = false;
      clearInterval(timer);
    };
  }, [user?.esAdmin]);

  async function nueva() {
    setCreando(true);
    try {
      const creada = await crearEdicion();
      router.push(`/admin/novedades/${creada.id}`);
    } catch (e) {
      setError((e as Error).message);
      setCreando(false);
    }
  }

  return (
    <MarcoAdmin
      titulo="Novedades por email"
      acciones={
        <Button onClick={() => void nueva()} disabled={creando}>
          {creando ? "Creando…" : "Nueva edición"}
        </Button>
      }
    >
      <p className="max-w-[640px] text-sm leading-[1.6] text-ink-secondary">
        Cada edición es un email con lo nuevo de Trato. Se manda a las cuentas de Google y a los
        miembros de equipo que ya eligieron su contraseña, salvo a quien se dio de baja, de a poco
        para no superar el límite diario de Gmail.
      </p>

      {error ? (
        <p role="alert" className="text-sm text-danger-text">
          {error}
        </p>
      ) : null}

      {ediciones === null && !error ? <p className="text-sm text-muted">Cargando las ediciones…</p> : null}

      {ediciones?.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line-strong bg-card p-8 text-center text-sm text-ink-secondary">
          Todavía no armaste ninguna edición.
        </div>
      ) : null}

      {ediciones && ediciones.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-line bg-card shadow-sm">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-line text-xs text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Asunto</th>
                <th scope="col" className="px-4 py-3 font-semibold">Estado</th>
                <th scope="col" className="px-4 py-3 font-semibold">Enviados</th>
                <th scope="col" className="px-4 py-3 font-semibold">Última modificación</th>
              </tr>
            </thead>
            <tbody>
              {ediciones.map((e) => (
                <tr key={e.id} className="border-b border-line last:border-b-0 hover:bg-sunken">
                  <td className="px-4 py-3">
                    <Link href={`/admin/novedades/${e.id}`} className="font-semibold text-ink hover:text-link">
                      {e.asunto || "(Sin asunto)"}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={ESTADOS[e.estado].tono}>{ESTADOS[e.estado].texto}</Badge>
                  </td>
                  <td className="px-4 py-3 text-ink-secondary">
                    <Progreso edicion={e} />
                  </td>
                  <td className="px-4 py-3 text-ink-secondary">{FECHA.format(new Date(e.updatedAt))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </MarcoAdmin>
  );
}
