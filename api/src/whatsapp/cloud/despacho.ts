import { createHash } from 'node:crypto';
import type { CanalesWhatsapp, EstadoCanal } from '../proveedor/canales.service.js';
import { SinDestinatario, type SesionCloud } from './cloud.proveedor.js';
import { ErrorDeGraph } from './graph.client.js';
import { motivoDeCodigo, type MotivoAviso } from './plantilla-pago.js';

export type ResultadoDespacho =
  | { estado: 'aceptado'; idExterno: string }
  | { estado: 'no_enviado' | 'incierto'; motivo: MotivoAviso; llamado: boolean };

/** El id de un mensaje puede llevar el número del cliente: se guarda sólo su huella. */
export function huella(idExterno: string): string {
  return createHash('sha256').update(idExterno).digest('hex');
}

/**
 * Manda algo por la API oficial una sola vez. No lanza: separa lo que seguro
 * no salió (`no_enviado`) de lo que no se sabe (`incierto`, que nunca se
 * reintenta). `llamado` dice si se llegó a llamar a Meta.
 */
export async function despachar(
  canales: CanalesWhatsapp,
  canal: EstadoCanal,
  sesion: SesionCloud,
  remoteJid: string,
  contenido: Parameters<SesionCloud['enviarConId']>[1],
): Promise<ResultadoDespacho> {
  // Mientras se consultaba pudieron pausar, desconectar o cambiar de número.
  if (!sesion.vigente() || !canales.vigente(sesion.userId, 'cloud', canal.generacion)) {
    return { estado: 'no_enviado', motivo: 'canal_cambiado', llamado: false };
  }
  try {
    const idExterno = await sesion.enviarConId(remoteJid, contenido);
    // Un 200 sin id no dice si salió.
    return idExterno ? { estado: 'aceptado', idExterno } : { estado: 'incierto', motivo: 'sin_respuesta', llamado: true };
  } catch (error) {
    if (error instanceof SinDestinatario) return { estado: 'no_enviado', motivo: 'sin_numero', llamado: false };
    // Sólo un 4xx es un rechazo. Un 5xx, un corte o un plazo vencido pudieron salir igual.
    if (error instanceof ErrorDeGraph && error.estado >= 400 && error.estado < 500) {
      return {
        estado: 'no_enviado',
        motivo: error.tokenInvalido ? 'volver_a_vincular' : motivoDeCodigo(error.codigo),
        llamado: true,
      };
    }
    return { estado: 'incierto', motivo: 'sin_respuesta', llamado: true };
  }
}

/** Los envíos en curso por cuenta: un estado del webhook puede llegar antes que la respuesta de Meta. */
export class EnviosEnCurso {
  private readonly porCuenta = new Map<string, Set<Promise<unknown>>>();

  async seguir<T>(userId: string, tarea: Promise<T>): Promise<T> {
    const deLaCuenta = this.porCuenta.get(userId) ?? new Set<Promise<unknown>>();
    this.porCuenta.set(userId, deLaCuenta.add(tarea));
    try {
      return await tarea;
    } finally {
      deLaCuenta.delete(tarea);
      if (deLaCuenta.size === 0) this.porCuenta.delete(userId);
    }
  }

  async esperar(userId: string): Promise<void> {
    const enCurso = this.porCuenta.get(userId);
    if (enCurso) await Promise.allSettled(Array.from(enCurso));
  }
}
