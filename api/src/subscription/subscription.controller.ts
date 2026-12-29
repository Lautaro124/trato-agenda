import {
  BadGatewayException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { Env } from '../config/env.js';
import type { User } from '../generated/prisma/client.js';
import { MercadoPagoError } from './mercadopago.client.js';
import { NotificacionesSuscripcionesService } from './notificaciones-suscripciones.service.js';
import { SubscriptionService } from './subscription.service.js';
import {
  CheckoutDto,
  MercadoPagoWebhookDto,
  type PrecioPublico,
  type SuscripcionPublica,
} from './subscription.types.js';
import { firmaDeWebhookValidaConAlguna } from './webhook-signature.js';
import { LECTURA_COMUN, Seccion } from '../equipo/permisos.js';

/** Tipos de notificación de Mercado Pago que nos mueven el estado. */
const TIPOS_DE_INTERES = ['subscription_preapproval', 'preapproval'];
/** Un cobro de una suscripción: sólo interesa si es de un cliente de un comercio. */
const TIPO_COBRO = 'subscription_authorized_payment';

/** Mercado Pago manda la cuenta como número; cualquier otra cosa se ignora. */
function cuentaDe(crudo: unknown): string | null {
  return /^\d{1,20}$/.test(String(crudo)) ? String(crudo) : null;
}

@Controller('suscripcion')
export class SubscriptionController {
  private readonly logger = new Logger(SubscriptionController.name);

  constructor(
    private readonly subscriptionService: SubscriptionService,
    private readonly config: ConfigService<Env, true>,
    private readonly notificaciones: NotificacionesSuscripcionesService,
  ) {}

  @Seccion(LECTURA_COMUN)
  @Get()
  @UseGuards(JwtAuthGuard)
  async estado(@CurrentUser() user: User): Promise<SuscripcionPublica> {
    return this.subscriptionService.estadoPublico(user.id);
  }

  /** Público: la landing muestra el mismo precio que /plan, sacado de SUSCRIPCION_PRECIO_ARS. */
  @Get('precio')
  precio(): PrecioPublico {
    return this.subscriptionService.precioPublico();
  }

  @Post('checkout')
  @UseGuards(JwtAuthGuard)
  async checkout(@CurrentUser() user: User, @Body() dto: CheckoutDto): Promise<{ initPoint: string }> {
    try {
      return await this.subscriptionService.crearCheckout(user, dto.email?.trim().toLowerCase());
    } catch (error) {
      if (error instanceof MercadoPagoError) {
        throw new BadGatewayException(error.message);
      }
      throw error;
    }
  }

  @Post('cancelar')
  @UseGuards(JwtAuthGuard)
  async cancelar(@CurrentUser() user: User): Promise<SuscripcionPublica> {
    try {
      return await this.subscriptionService.cancelar(user.id);
    } catch (error) {
      if (error instanceof MercadoPagoError) {
        throw new BadGatewayException(error.message);
      }
      throw error;
    }
  }

  /**
   * Notificaciones de Mercado Pago. Es la única ruta sin guard del módulo, así
   * que se verifica la firma antes de tocar nada, y ni siquiera entonces se
   * confía en el cuerpo: el estado se vuelve a pedir por API.
   *
   * Acá llegan también las suscripciones que los clientes le pagan a cada
   * comercio: Mercado Pago tiene una sola URL por aplicación.
   *
   * Siempre responde 200 — un 5xx haría que Mercado Pago reintente en loop.
   */
  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  async webhook(
    @Body() dto: MercadoPagoWebhookDto,
    @Query() query: Record<string, string>,
    @Headers('x-signature') xSignature?: string,
    @Headers('x-request-id') xRequestId?: string,
  ): Promise<{ recibido: boolean }> {
    const dataId = dto.data?.id ?? query['data.id'] ?? query.id;
    const tipo = dto.type ?? query.type ?? query.topic;

    const firmaOk = firmaDeWebhookValidaConAlguna({
      secretos: [
        this.config.get('MERCADOPAGO_WEBHOOK_SECRET', { infer: true }),
        this.config.get('MERCADOPAGO_OAUTH_WEBHOOK_SECRET', { infer: true }),
      ],
      xSignature,
      xRequestId,
      dataId,
    });
    if (!firmaOk) {
      this.logger.warn('Webhook de Mercado Pago con firma inválida: se ignora.');
      return { recibido: false };
    }

    if (!dataId || !tipo || (tipo !== TIPO_COBRO && !TIPOS_DE_INTERES.includes(tipo))) {
      return { recibido: true };
    }

    try {
      const deUnCliente = await this.notificaciones.deUnCliente({
        tipo: tipo === TIPO_COBRO ? 'cobro' : 'preapproval',
        id: dataId,
        mpUserId: cuentaDe(dto.user_id ?? query.user_id),
      });
      if (!deUnCliente && tipo !== TIPO_COBRO) await this.subscriptionService.sincronizarDesdeMp(dataId);
    } catch (error) {
      // Nunca propagamos: Mercado Pago reintenta y ya tenemos el id logueado.
      this.logger.error(`Fallo sincronizando el preapproval ${dataId}`, error as Error);
    }

    return { recibido: true };
  }
}
