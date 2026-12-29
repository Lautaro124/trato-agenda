import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { firmaDeWebhookValida, firmaDeWebhookValidaConAlguna } from './webhook-signature.js';

const SECRET = 'secreto-de-prueba';

function firmar(dataId: string, requestId: string, ts: string, secret = SECRET): string {
  const v1 = createHmac('sha256', secret)
    .update(`id:${dataId};request-id:${requestId};ts:${ts};`)
    .digest('hex');
  return `ts=${ts},v1=${v1}`;
}

describe('firmaDeWebhookValida', () => {
  const base = { secret: SECRET, xRequestId: 'req-1', dataId: 'pre-1' };

  it('acepta la firma que arma Mercado Pago', () => {
    expect(
      firmaDeWebhookValida({ ...base, xSignature: firmar('pre-1', 'req-1', '1757340000') }),
    ).toBe(true);
  });

  it('rechaza una firma de otro preapproval', () => {
    expect(
      firmaDeWebhookValida({ ...base, xSignature: firmar('pre-2', 'req-1', '1757340000') }),
    ).toBe(false);
  });

  it('rechaza cuando falta el secreto, la firma o el id', () => {
    const firma = firmar('pre-1', 'req-1', '1757340000');

    expect(firmaDeWebhookValida({ ...base, secret: '', xSignature: firma })).toBe(false);
    expect(firmaDeWebhookValida({ ...base, xSignature: undefined })).toBe(false);
    expect(firmaDeWebhookValida({ ...base, dataId: undefined, xSignature: firma })).toBe(false);
    expect(firmaDeWebhookValida({ ...base, xSignature: 'ts=1757340000' })).toBe(false);
  });
});

describe('firmaDeWebhookValidaConAlguna', () => {
  const base = { xRequestId: 'req-1', dataId: 'pre-1' };
  const OAUTH = 'secreto-de-la-app-de-comercios';

  it('acepta la firma de la aplicación de suscripciones o la del OAuth', () => {
    const secretos = [SECRET, OAUTH];
    expect(firmaDeWebhookValidaConAlguna({ ...base, secretos, xSignature: firmar('pre-1', 'req-1', '1757340000') })).toBe(
      true,
    );
    expect(
      firmaDeWebhookValidaConAlguna({ ...base, secretos, xSignature: firmar('pre-1', 'req-1', '1757340000', OAUTH) }),
    ).toBe(true);
  });

  it('rechaza la firma de una clave que no está configurada', () => {
    const firma = firmar('pre-1', 'req-1', '1757340000', 'otra-clave');
    expect(firmaDeWebhookValidaConAlguna({ ...base, secretos: [SECRET, OAUTH], xSignature: firma })).toBe(false);
  });

  it('una clave vacía no hace pasar ninguna firma', () => {
    const firma = firmar('pre-1', 'req-1', '1757340000', OAUTH);
    expect(firmaDeWebhookValidaConAlguna({ ...base, secretos: [SECRET, ''], xSignature: firma })).toBe(false);
    expect(firmaDeWebhookValidaConAlguna({ ...base, secretos: [], xSignature: firma })).toBe(false);
  });
});
