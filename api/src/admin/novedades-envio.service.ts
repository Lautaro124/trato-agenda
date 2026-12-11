import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { EmailService } from '../email/email.service.js';
import { NovedadesService } from '../novedades/novedades.service.js';
import { renderNovedades } from '../novedades/plantilla.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { encabezadosDeBaja } from './admin-novedades.service.js';
import { normalizarContenido } from './novedades.rules.js';

/** Cada cuánto se revisa si hay una edición mandándose. */
const CADA_MS = 30_000;
/** Mails por vuelta: con la pausa, una vuelta dura menos que el intervalo. */
const POR_VUELTA = 10;
/** Entre mail y mail, para no parecer spam ni saturar el SMTP. */
const PAUSA_MS = 2_000;
const UN_DIA_MS = 24 * 60 * 60_000;

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Manda de a poco las ediciones de novedades encoladas desde el panel. Lleva
 * el estado en EnvioNovedad, así que un reinicio retoma donde quedó y nadie
 * recibe dos veces la misma edición. Respeta NOVEDADES_MAX_POR_DIA (ventana
 * de 24 h) por debajo del límite diario de Gmail.
 *
 * `setInterval` y réplica única, igual que ConciliacionService. Los logs
 * llevan sólo ids y contadores, nunca direcciones.
 */
@Injectable()
export class NovedadesEnvioService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NovedadesEnvioService.name);
  private timer?: NodeJS.Timeout;
  private corriendo = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
    private readonly emails: EmailService,
    private readonly novedades: NovedadesService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.barrer(), CADA_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async barrer(ahora: () => Date = () => new Date(), pausaMs = PAUSA_MS): Promise<void> {
    if (this.corriendo) return;
    this.corriendo = true;
    try {
      await this.vuelta(ahora, pausaMs);
    } catch (error) {
      this.logger.error(`Falló el envío de novedades: ${(error as Error).name}`);
    } finally {
      this.corriendo = false;
    }
  }

  private async vuelta(ahora: () => Date, pausaMs: number): Promise<void> {
    const edicion = await this.prisma.edicionNovedades.findFirst({
      where: { estado: 'enviando' },
      orderBy: { envioIniciadoAt: 'asc' },
      select: { id: true, contenido: true },
    });
    if (!edicion) return;

    const enUltimoDia = await this.prisma.envioNovedad.count({
      where: { estado: 'enviado', enviadoAt: { gte: new Date(ahora().getTime() - UN_DIA_MS) } },
    });
    const cupo = Math.min(POR_VUELTA, this.config.get('NOVEDADES_MAX_POR_DIA', { infer: true }) - enUltimoDia);

    const pendientes =
      cupo > 0
        ? await this.prisma.envioNovedad.findMany({
            where: { edicionId: edicion.id, estado: 'pendiente' },
            orderBy: { createdAt: 'asc' },
            take: cupo,
            select: { id: true, user: { select: { id: true, name: true, email: true, googleId: true, novedadesBajaAt: true } } },
          })
        : [];

    if (pendientes.length > 0) {
      const contenido = normalizarContenido(edicion.contenido, this.config.get('API_PUBLIC_URL', { infer: true }));
      for (const [i, envio] of pendientes.entries()) {
        // Una cancelación desde el panel corta antes del próximo mail.
        const sigue = await this.prisma.edicionNovedades.count({ where: { id: edicion.id, estado: 'enviando' } });
        if (sigue === 0) return;
        if (i > 0 && pausaMs > 0) await esperar(pausaMs);

        const { user } = envio;
        if (!user.email || !user.googleId || user.novedadesBajaAt) {
          await this.prisma.$transaction([
            this.prisma.envioNovedad.update({ where: { id: envio.id }, data: { estado: 'omitido' } }),
            this.prisma.edicionNovedades.update({ where: { id: edicion.id }, data: { total: { decrement: 1 } } }),
          ]);
          continue;
        }

        const urls = this.novedades.urlsDeBaja(user.id);
        let ok = false;
        try {
          const email = renderNovedades(
            contenido,
            { nombre: user.name, urlBaja: urls.pagina },
            { origenesHttp: this.novedades.origenesHttp(), urlLogo: this.novedades.urlLogo() },
          );
          ok = await this.emails.enviar({
            para: user.email,
            asunto: email.asunto,
            texto: email.texto,
            html: email.html,
            encabezados: encabezadosDeBaja(urls.unClic),
          });
        } catch {
          ok = false;
        }
        await this.prisma.$transaction([
          this.prisma.envioNovedad.update({
            where: { id: envio.id },
            data: { estado: ok ? 'enviado' : 'fallido', enviadoAt: ok ? ahora() : null },
          }),
          this.prisma.edicionNovedades.update({
            where: { id: edicion.id },
            data: ok ? { enviados: { increment: 1 } } : { fallidos: { increment: 1 } },
          }),
        ]);
      }
    }

    const quedan = await this.prisma.envioNovedad.count({ where: { edicionId: edicion.id, estado: 'pendiente' } });
    if (quedan === 0) {
      await this.prisma.edicionNovedades.updateMany({
        where: { id: edicion.id, estado: 'enviando' },
        data: { estado: 'enviada', envioTerminadoAt: ahora() },
      });
      this.logger.log(`Edición de novedades ${edicion.id} terminada.`);
    }
  }
}
