import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { SuscripcionesClientesService } from './suscripciones-clientes.service.js';
import { VentasService } from './ventas.service.js';

/** Cada cuánto se revisan los pagos pendientes: la reserva de un link dura 30 minutos. */
const CADA_MS = 5 * 60 * 1000;

/**
 * Barrido periódico de las ventas: concilia con Mercado Pago los pagos de los
 * links, por si algún webhook no llegó; le recuerda al cliente el link cuya
 * reserva está por vencer; revisa las suscripciones de los clientes, y marca como vencidas las reservas pasadas de hora
 * (sólo para mostrarlas bien). `setInterval` y réplica única,
 * igual que RetentionService.
 */
@Injectable()
export class ConciliacionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ConciliacionService.name);
  private timer?: NodeJS.Timeout;
  private corriendo = false;

  constructor(
    private readonly ventas: VentasService,
    private readonly suscripciones: SuscripcionesClientesService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.barrer(), CADA_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async barrer(): Promise<void> {
    if (this.corriendo) return;
    this.corriendo = true;
    try {
      await this.barrerVentas();
      await this.suscripciones
        .conciliar()
        .catch((error: unknown) => this.logger.error(`Falló la conciliación de suscripciones: ${(error as Error).message}`));
    } finally {
      this.corriendo = false;
    }
  }

  private async barrerVentas(): Promise<void> {
    try {
      const cobradas = await this.ventas.conciliar();
      // Después de conciliar: una venta que ya se cobró no recibe el recordatorio.
      const recordados = await this.ventas.recordarPagos();
      const vencidas = await this.ventas.vencerReservas();
      if (cobradas.length > 0 || recordados > 0 || vencidas > 0) {
        this.logger.log(
          `Ventas: ${cobradas.length} pagos conciliados, ${recordados} recordatorios de pago, ${vencidas} reservas vencidas.`,
        );
      }
    } catch (error) {
      this.logger.error(`Falló la conciliación de ventas: ${(error as Error).message}`);
    }
  }
}
