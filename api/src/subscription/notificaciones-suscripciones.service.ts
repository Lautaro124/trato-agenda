import { Injectable } from '@nestjs/common';

/** Una notificación de Mercado Pago sobre una suscripción, con la firma ya verificada. */
export type NotificacionSuscripcion = {
  tipo: 'preapproval' | 'cobro';
  id: string;
  /** La cuenta que cobra, según Mercado Pago: sólo sirve para elegir con qué token preguntar. */
  mpUserId: string | null;
};

/** Devuelve true si la suscripción era de un cliente de un comercio. */
export type ReceptorDeClientes = (notificacion: NotificacionSuscripcion) => Promise<boolean>;

/**
 * Mercado Pago avisa todas las suscripciones a una sola URL por aplicación: las
 * que los comercios le pagan a Trato y las que los clientes les pagan a los
 * comercios. Quien atiende las segundas (comercio/) se registra acá, porque el
 * módulo comercio ya depende de éste.
 */
@Injectable()
export class NotificacionesSuscripcionesService {
  private receptor: ReceptorDeClientes | null = null;

  usarReceptor(receptor: ReceptorDeClientes): void {
    this.receptor = receptor;
  }

  async deUnCliente(notificacion: NotificacionSuscripcion): Promise<boolean> {
    return this.receptor ? this.receptor(notificacion) : false;
  }
}
