/**
 * La baja de una suscripción desde el chat, igual para Ventas y Soporte: el
 * cliente la puede pedir con cualquiera de los dos atendiendo.
 */
import { SuscripcionRechazadaError, type SuscripcionesClientesService } from '../comercio/suscripciones-clientes.service.js';

/** Qué falta para darla de baja, o null: tiene que ser de este cliente y haberla confirmado. */
export function problemaDeBaja(suscripciones: Array<{ id: string }> | undefined, args: { suscripcionId: string; confirmada: boolean }): string | null {
  if (!suscripciones?.some(({ id }) => id === args.suscripcionId.trim())) {
    return 'Este cliente no tiene esa suscripción: usá el id [suscripcion …] de las suyas.';
  }
  if (args.confirmada) return null;
  return 'Antes preguntale si está seguro: darla de baja no tiene vuelta atrás. Volvé a llamarla cuando te diga que sí.';
}

/** La cancela en Mercado Pago y devuelve qué contarle al cliente. */
export async function darDeBaja(
  suscripciones: Pick<SuscripcionesClientesService, 'cancelarDelCliente'> | undefined,
  conversationId: string,
  suscripcionId: string,
): Promise<string> {
  try {
    const cancelada = await suscripciones?.cancelarDelCliente(conversationId, suscripcionId);
    if (!cancelada) return 'Este cliente no tiene esa suscripción activa: no había nada que dar de baja.';
    return `Listo, ${JSON.stringify(cancelada.nombreProducto)} quedó dada de baja: Mercado Pago no le cobra más. Contáselo.`;
  } catch (error) {
    if (!(error instanceof SuscripcionRechazadaError)) throw error;
    return (
      'No se pudo dar de baja y se le puede seguir cobrando: no le digas que quedó cancelada. Pasáselo al equipo con ' +
      'derivar_consulta y decile que también la puede cancelar él desde su cuenta de Mercado Pago.'
    );
  }
}
