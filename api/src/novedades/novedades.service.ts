import { BadRequestException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Limitador } from '../auth/limitador.js';
import type { Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { firmarBaja, verificarBaja } from './baja-token.js';

const QUINCE_MINUTOS_MS = 15 * 60_000;
/** De sobra para una persona; frena a quien pruebe tokens en masa. */
const MAX_PEDIDOS_POR_IP = 30;

export type UrlsDeBaja = {
  /** La página de la web, para el link del pie. */
  pagina: string;
  /** El endpoint de la API, para `List-Unsubscribe` (baja en un clic, RFC 8058). */
  unClic: string;
};

/**
 * Baja (y vuelta) de los emails de novedades del producto, con el token
 * firmado del link del pie: no hace falta tener la sesión abierta.
 *
 * La respuesta es la misma exista o no la cuenta (pudo haberse borrado):
 * con un token válido, la operación da siempre ok y es idempotente.
 */
@Injectable()
export class NovedadesService {
  private readonly porIp = new Limitador(MAX_PEDIDOS_POR_IP, QUINCE_MINUTOS_MS);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  private secreto(): string {
    return this.config.get('JWT_SECRET', { infer: true });
  }

  urlsDeBaja(userId: string): UrlsDeBaja {
    const t = encodeURIComponent(firmarBaja(userId, this.secreto()));
    return {
      pagina: `${this.config.get('FRONTEND_URL', { infer: true })}/novedades/baja?t=${t}`,
      unClic: `${this.config.get('API_PUBLIC_URL', { infer: true })}/novedades/baja?t=${t}`,
    };
  }

  /**
   * Orígenes propios que la plantilla acepta aunque sean http: sólo fuera de
   * producción, donde la API y la web corren sin TLS (local y e2e). En
   * producción (develop y production de Railway) toda URL tiene que ser https.
   */
  /** El logo de la plantilla, desde la web de este entorno: develop no depende de lo publicado en producción. */
  urlLogo(): string {
    return `${new URL(this.config.get('FRONTEND_URL', { infer: true })).origin}/email/logo-trato.png`;
  }

  origenesHttp(): string[] {
    if (this.config.get('NODE_ENV', { infer: true }) === 'production') return [];
    return [this.config.get('API_PUBLIC_URL', { infer: true }), this.config.get('FRONTEND_URL', { infer: true })].map(
      (u) => new URL(u).origin,
    );
  }

  private validar(token: unknown, ip: string): string {
    if (!this.porIp.permitir(ip)) {
      throw new HttpException('Demasiados intentos: probá en unos minutos.', HttpStatus.TOO_MANY_REQUESTS);
    }
    const userId = verificarBaja(token, this.secreto());
    if (!userId) throw new BadRequestException('El link de baja no es válido.');
    return userId;
  }

  /** Conserva la fecha de la primera baja si ya estaba dada. */
  async darDeBaja(token: unknown, ip: string): Promise<void> {
    const id = this.validar(token, ip);
    await this.prisma.user.updateMany({ where: { id, novedadesBajaAt: null }, data: { novedadesBajaAt: new Date() } });
  }

  async volverASuscribir(token: unknown, ip: string): Promise<void> {
    const id = this.validar(token, ip);
    await this.prisma.user.updateMany({ where: { id }, data: { novedadesBajaAt: null } });
  }

  async imagen(id: string): Promise<Buffer> {
    if (!/^[a-z0-9]{1,40}$/i.test(id)) throw new NotFoundException();
    const imagen = await this.prisma.imagenNovedad.findUnique({ where: { id }, select: { datos: true } });
    if (!imagen) throw new NotFoundException();
    return Buffer.from(imagen.datos);
  }
}
