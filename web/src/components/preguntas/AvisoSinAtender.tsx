import Link from "next/link";
import { NOMBRE_ASISTENTE, type EstadoAsistente } from "@/lib/asistentes";
import { asistenteDe, puedeFiltrar } from "@/lib/pregunta-filtro";
import type { PreguntaPedido } from "@/lib/preguntas";

const POR_QUE = {
  productos: { texto: "necesita al menos un producto activo que no sea una suscripción", enlace: "Ir a Productos", href: "/productos" },
  reuniones: { texto: "le falta cargar las reuniones", enlace: "Cargar reuniones", href: "/reuniones" },
  tickets: { texto: "le falta cargar los problemas comunes", enlace: "Cargar problemas comunes", href: "/soporte" },
  apagado: { texto: "está apagado", enlace: "Ir a Tus asistentes", href: "/asistentes" },
} as const;

/** Las respuestas que le pasan la charla a un asistente que hoy no puede atender. */
export function AvisoSinAtender({ preguntas, asistentes }: Readonly<{ preguntas: PreguntaPedido[]; asistentes: EstadoAsistente[] }>) {
  const opciones = preguntas.filter(puedeFiltrar).flatMap((pregunta) => pregunta.opciones);
  const avisos = asistentes.flatMap(({ id, activo, falta }) => {
    const motivo = activo ? falta : "apagado";
    const respuestas = opciones.filter((opcion) => asistenteDe(opcion) === id).map((opcion) => `«${opcion.texto}»`);
    return motivo && respuestas.length > 0 ? [{ id, respuestas, ...POR_QUE[motivo] }] : [];
  });
  if (avisos.length === 0) return null;
  return (
    <div role="status" className="flex max-w-[880px] flex-col gap-3 rounded-md border border-warning bg-warning-subtle px-5 py-4 text-[14px] text-warning-text">
      {avisos.map(({ id, respuestas, texto, enlace, href }) => (
        <p key={id}>
          <strong>{NOMBRE_ASISTENTE[id]} no puede atender:</strong> {texto}. Si el cliente responde {respuestas.join(" o ")}, le contesta otro
          asistente.{" "}
          <Link href={href} className="font-semibold underline">
            {enlace}
          </Link>
        </p>
      ))}
    </div>
  );
}
