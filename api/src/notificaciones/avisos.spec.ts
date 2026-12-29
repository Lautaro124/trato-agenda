import { describe, expect, it } from 'vitest';
import {
  avisoCharlaPasada,
  avisoConfigurarPlantillas,
  avisoConsultaDerivada,
  avisoPedidoManual,
  avisoStock,
  avisoVentaPagada,
  LARGO_MAX_CONSULTA,
  textoParaWhatsapp,
} from './avisos.js';

const VENTA = {
  id: 'venta-1',
  nombreCliente: 'Juan',
  telefonoCliente: '5491122334455',
  totalCentavos: 1_600_000,
  medioPago: 'mercadopago',
  reservaVenceAt: new Date('2026-09-26T17:42:00-03:00'),
  sinStockAlPagar: false,
  dePrueba: false,
  items: [{ nombreProducto: 'Mate', cantidad: 2, subtotalCentavos: 1_600_000 }],
};

describe('avisos', () => {
  it('venta pagada: quién, qué y a dónde ir', () => {
    expect(avisoVentaPagada(VENTA)).toEqual({
      tipo: 'venta_pagada',
      titulo: 'Venta pagada: $ 16.000',
      cuerpo: 'Juan (+5491122334455) pagó 2 × Mate ($ 16.000) por Mercado Pago. Coordiná la entrega por WhatsApp.',
      enlace: '/ventas?venta=venta-1',
      cuerpoEmail: 'Un cliente pagó 2 × Mate ($ 16.000) por Mercado Pago. Coordiná la entrega por WhatsApp.',
    });
  });

  it('por email van las ventas reales, sin el nombre ni el teléfono del cliente', () => {
    for (const armar of [avisoVentaPagada, avisoPedidoManual]) {
      const { cuerpoEmail } = armar(VENTA);
      expect(cuerpoEmail).toContain('2 × Mate');
      expect(cuerpoEmail).not.toContain('Juan');
      expect(cuerpoEmail).not.toContain('5491122334455');
      expect(armar({ ...VENTA, dePrueba: true }).cuerpoEmail).toBeUndefined();
    }
  });

  it('marca las de prueba y alerta cuando se pagó sin stock', () => {
    const aviso = avisoVentaPagada({ ...VENTA, dePrueba: true, sinStockAlPagar: true });
    expect(aviso.titulo).toBe('[Prueba] Venta pagada: $ 16.000');
    expect(aviso.cuerpo).toContain('Devolvé el pago o reponé');
  });

  it('pedido a cobrar: hasta cuándo queda reservado, en 24 horas', () => {
    expect(avisoPedidoManual({ ...VENTA, telefonoCliente: null }).cuerpo).toBe(
      'Juan pidió 2 × Mate ($ 16.000). Queda reservado hasta el sábado 26/9 a las 17:42. Cobrale por WhatsApp y marcalo pagado en Ventas.',
    );
  });

  it('un cliente que espera va por email sin sus datos ni lo que escribió', () => {
    const cliente = { conversationId: 'c-1', nombreCliente: 'Juan', telefonoCliente: '5491122334455' };
    const avisos = [
      avisoConsultaDerivada({ ...cliente, resumen: 'soy alérgico', dePrueba: false }),
      avisoCharlaPasada({ ...cliente, pregunta: '¿Algo más?', respuesta: 'soy alérgico' }),
    ];
    for (const { cuerpoEmail } of avisos) {
      expect(cuerpoEmail).toBeTruthy();
      expect(cuerpoEmail).not.toMatch(/Juan|5491122334455|alérgico/);
    }
    expect(avisoConsultaDerivada({ ...cliente, resumen: 'x', dePrueba: true }).cuerpoEmail).toBeUndefined();
  });

  it('stock bajo y agotado comparten la clave del producto', () => {
    const bajo = avisoStock({ productoId: 'p-1', nombreProducto: 'Remera Talle M', stock: 2 });
    const agotado = avisoStock({ productoId: 'p-1', nombreProducto: 'Remera Talle M', stock: 0 });
    expect(bajo).toMatchObject({ tipo: 'stock_bajo', titulo: 'Stock bajo: Remera Talle M', clave: 'stock:p-1' });
    expect(agotado).toMatchObject({ tipo: 'stock_agotado', titulo: 'Sin stock: Remera Talle M', clave: 'stock:p-1' });
  });

  it('una consulta derivada recorta lo que escribió el cliente', () => {
    const aviso = avisoConsultaDerivada({
      conversationId: 'c-1',
      nombreCliente: null,
      telefonoCliente: null,
      resumen: 'x'.repeat(1000),
      dePrueba: false,
    });
    expect(aviso.cuerpo).toContain(`"${'x'.repeat(LARGO_MAX_CONSULTA)}"`);
    expect(aviso.cuerpo).not.toContain('x'.repeat(LARGO_MAX_CONSULTA + 1));
  });

  it('el aviso de configurar plantillas lleva a Mensajes para retomar y no se repite sin leer', () => {
    const aviso = avisoConfigurarPlantillas();
    expect(aviso).toMatchObject({ tipo: 'configurar_plantillas', enlace: '/plantillas', clave: 'configurar-plantillas' });
    expect(aviso.cuerpo).toContain('Mensajes para retomar');
  });

  it('por WhatsApp va el título y el cuerpo', () => {
    expect(textoParaWhatsapp({ titulo: 'T', cuerpo: 'C' })).toBe('T\nC');
  });
});
