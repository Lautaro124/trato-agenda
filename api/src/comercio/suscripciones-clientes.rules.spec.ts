import { describe, expect, it } from 'vitest';
import { estadoSegunMp, leerEmail, mensajeSuscripcionActiva, recurrenciaDe } from './suscripciones-clientes.rules.js';

describe('suscripciones de los clientes', () => {
  it('normaliza el email y rechaza lo que no lo es', () => {
    expect(leerEmail('  Ana.Paz+mp@Ejemplo.com.ar ')).toBe('ana.paz+mp@ejemplo.com.ar');
    for (const malo of ['ana', 'ana@ejemplo', 'a b@ejemplo.com', 'ana@@ejemplo.com', '<ana@ejemplo.com>', '', null, `${'a'.repeat(120)}@e.com`]) {
      expect(leerEmail(malo)).toBeNull();
    }
  });

  it('le pide a Mercado Pago el monto y las condiciones del producto', () => {
    expect(recurrenciaDe(4_500_050, { frecuencia: 'trimestral', cobros: 4, diasPrueba: 10 })).toEqual({
      frequency: 3,
      frequency_type: 'months',
      transaction_amount: 45_000.5,
      currency_id: 'ARS',
      repetitions: 4,
      free_trial: { frequency: 10, frequency_type: 'days' },
    });
    expect(recurrenciaDe(100, { frecuencia: 'semanal', cobros: null, diasPrueba: null })).toEqual({
      frequency: 7,
      frequency_type: 'days',
      transaction_amount: 1,
      currency_id: 'ARS',
    });
  });

  it('con todos los cobros hechos terminó, y un estado desconocido no cambia nada', () => {
    expect(estadoSegunMp('authorized', null, 30)).toBe('activa');
    expect(estadoSegunMp('authorized', 3, 2)).toBe('activa');
    expect(estadoSegunMp('authorized', 3, 3)).toBe('terminada');
    expect(estadoSegunMp('paused', null, 0)).toBe('pausada');
    expect(estadoSegunMp('cancelled', null, 0)).toBe('cancelada');
    expect(estadoSegunMp('toString', null, 0)).toBeNull();
  });

  it('el mensaje al cliente dice cuánto y cada cuánto se le cobra', () => {
    const texto = mensajeSuscripcionActiva({
      nombreCliente: 'Ana Paz', nombreProducto: 'Internet 100 GB', precioCentavos: 4_500_000, moneda: 'ARS', frecuencia: 'mensual', cobros: null, diasPrueba: 7,
    });
    expect(texto).toMatch(/^¡Listo, Ana! .*\$\s45\.000 por mes\. Los primeros 7 días son gratis\./);
  });
});
