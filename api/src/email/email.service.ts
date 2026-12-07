import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';
import type { Env } from '../config/env.js';

export type Email = {
  para: string;
  asunto: string;
  texto: string;
  /** HTML propio (las novedades). Sin él, se arma uno simple desde `texto`. */
  html?: string;
  /** Encabezados extra, como `List-Unsubscribe`. */
  encabezados?: Record<string, string>;
};

const TIMEOUT_MS = 10_000;

/** Escapa lo mínimo para meter texto plano dentro del HTML del email. */
function aHtml(texto: string): string {
  const escapado = texto.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return `<div style="font-family:sans-serif;font-size:15px;line-height:1.6">${escapado.replaceAll('\n', '<br>')}</div>`;
}

/**
 * Emails transaccionales de la cuenta (LAU-109) por SMTP (Gmail de Google
 * Workspace): el canal para verificar el email de recuperación y para mandar
 * códigos de acceso sin depender de la sesión de WhatsApp.
 *
 * Sin `SMTP_USER`/`SMTP_PASS` en producción no manda nada y `disponible()` da
 * false (la web no ofrece sumar un email). Fuera de producción, sin
 * credenciales, guarda el último email por destinatario en memoria para los
 * E2E y el login dev.
 *
 * Siempre cifrado: TLS directo en el 465 y STARTTLS obligatorio en cualquier
 * otro puerto. Nunca loguea direcciones, asuntos, cuerpos ni la respuesta del
 * servidor (puede repetir el destinatario): sólo el código del error.
 */
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly ultimosDev = new Map<string, Email>();
  private transporte: Transporter | null = null;

  constructor(private readonly config: ConfigService<Env, true>) {}

  private enProduccion(): boolean {
    return this.config.get('NODE_ENV', { infer: true }) === 'production';
  }

  private configurado(): boolean {
    return Boolean(this.config.get('SMTP_USER', { infer: true }) && this.config.get('SMTP_PASS', { infer: true }));
  }

  private obtenerTransporte(): Transporter {
    if (!this.transporte) {
      const port = this.config.get('SMTP_PORT', { infer: true });
      this.transporte = nodemailer.createTransport({
        host: this.config.get('SMTP_HOST', { infer: true }),
        port,
        secure: port === 465,
        requireTLS: port !== 465,
        auth: {
          user: this.config.get('SMTP_USER', { infer: true }),
          pass: this.config.get('SMTP_PASS', { infer: true }),
        },
        connectionTimeout: TIMEOUT_MS,
        greetingTimeout: TIMEOUT_MS,
        socketTimeout: TIMEOUT_MS,
        logger: false,
        debug: false,
      });
    }
    return this.transporte;
  }

  /** Si hay por dónde mandar emails. */
  disponible(): boolean {
    return this.configurado() || !this.enProduccion();
  }

  /** true si el servidor lo aceptó (o quedó guardado en dev). Nunca lanza. */
  async enviar(email: Email): Promise<boolean> {
    if (!this.configurado()) {
      if (this.enProduccion()) return false;
      this.ultimosDev.set(email.para.toLowerCase(), email);
      return true;
    }
    const replyTo = this.config.get('EMAIL_REPLY_TO', { infer: true });
    try {
      const info = await this.obtenerTransporte().sendMail({
        from: this.config.get('EMAIL_FROM', { infer: true }),
        to: email.para,
        ...(replyTo ? { replyTo } : {}),
        subject: email.asunto,
        text: email.texto,
        html: email.html ?? aHtml(email.texto),
        ...(email.encabezados ? { headers: email.encabezados } : {}),
      });
      if ((info.rejected ?? []).length > 0) {
        this.logger.warn('El servidor SMTP rechazó al destinatario de un envío.');
        return false;
      }
      return true;
    } catch (error) {
      const codigo = (error as { code?: unknown }).code;
      this.logger.warn(
        `No se pudo mandar un email: ${typeof codigo === 'string' ? codigo : (error as Error).name}`,
      );
      return false;
    }
  }

  /** Nunca en producción: lo expone DevAuthController, que ahí ni se registra. */
  ultimoDev(para: string): Email | null {
    if (this.enProduccion()) return null;
    return this.ultimosDev.get(para.toLowerCase()) ?? null;
  }
}
