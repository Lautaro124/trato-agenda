import type { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../config/env.js';

const { sendMail, createTransport } = vi.hoisted(() => {
  const sendMail = vi.fn();
  return { sendMail, createTransport: vi.fn(() => ({ sendMail })) };
});
vi.mock('nodemailer', () => ({ default: { createTransport } }));

const { EmailService } = await import('./email.service.js');

const CREDENCIALES = { SMTP_USER: 'titular@tratoagenda.com', SMTP_PASS: 'abcdabcdabcdabcd' };

function crear(valores: Partial<Env>) {
  const config = {
    get: (clave: keyof Env) =>
      ({
        NODE_ENV: 'production',
        SMTP_HOST: 'smtp.gmail.com',
        SMTP_PORT: 465,
        SMTP_USER: '',
        SMTP_PASS: '',
        EMAIL_FROM: 'Trato <no-reply@tratoagenda.com>',
        EMAIL_REPLY_TO: '',
        ...valores,
      })[clave as 'NODE_ENV'],
  } as unknown as ConfigService<Env, true>;
  return new EmailService(config);
}

const EMAIL = { para: 'Titular@Ejemplo.com', asunto: 'Asunto', texto: 'Tu código es 123456 <b>' };

describe('EmailService', () => {
  beforeEach(() => {
    sendMail.mockReset();
    createTransport.mockClear();
  });

  it('en producción sin credenciales SMTP no está disponible y no manda nada', async () => {
    const service = crear({});

    expect(service.disponible()).toBe(false);
    await expect(service.enviar(EMAIL)).resolves.toBe(false);
    expect(createTransport).not.toHaveBeenCalled();
    expect(service.ultimoDev(EMAIL.para)).toBeNull();
  });

  it('fuera de producción sin credenciales lo guarda para los E2E', async () => {
    const service = crear({ NODE_ENV: 'development' });

    expect(service.disponible()).toBe(true);
    await expect(service.enviar(EMAIL)).resolves.toBe(true);
    expect(service.ultimoDev('titular@ejemplo.com')).toMatchObject({ texto: EMAIL.texto });
    expect(createTransport).not.toHaveBeenCalled();
  });

  it('con credenciales lo manda por SMTP cifrado, con remitente, Reply-To y HTML escapado', async () => {
    sendMail.mockResolvedValue({ rejected: [] });
    const service = crear({ ...CREDENCIALES, EMAIL_REPLY_TO: 'titular@tratoagenda.com' });

    expect(service.disponible()).toBe(true);
    await expect(service.enviar(EMAIL)).resolves.toBe(true);
    await service.enviar(EMAIL);

    expect(createTransport).toHaveBeenCalledTimes(1);
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: { user: CREDENCIALES.SMTP_USER, pass: CREDENCIALES.SMTP_PASS },
        logger: false,
      }),
    );
    const mensaje = sendMail.mock.calls[0]?.[0] as Record<string, string>;
    expect(mensaje.from).toBe('Trato <no-reply@tratoagenda.com>');
    expect(mensaje.to).toBe(EMAIL.para);
    expect(mensaje.replyTo).toBe('titular@tratoagenda.com');
    expect(mensaje.html).toContain('&lt;b&gt;');
  });

  it('fuera del 465 exige STARTTLS y sin Reply-To no lo manda', async () => {
    sendMail.mockResolvedValue({ rejected: [] });
    await crear({ ...CREDENCIALES, SMTP_PORT: 587 }).enviar(EMAIL);

    expect(createTransport).toHaveBeenCalledWith(expect.objectContaining({ secure: false, requireTLS: true }));
    expect(sendMail.mock.calls[0]?.[0]).not.toHaveProperty('replyTo');
  });

  it('un rechazo o un error del servidor da false y no lanza', async () => {
    sendMail.mockResolvedValueOnce({ rejected: [EMAIL.para] });
    await expect(crear(CREDENCIALES).enviar(EMAIL)).resolves.toBe(false);

    sendMail.mockRejectedValueOnce(Object.assign(new Error('Invalid login'), { code: 'EAUTH' }));
    await expect(crear(CREDENCIALES).enviar(EMAIL)).resolves.toBe(false);
  });
});
