import { describe, expect, it } from 'vitest';
import { ACCIONES_VENTAS_IDS } from '../../agents/agent-catalog.js';
import type { Agent } from '../../generated/prisma/client.js';
import { bloqueLocal, bloquePedidos, reglasDeAlcanceVentas, reglasDeVenta } from './reglas-ventas.js';
import { herramientasDeVentas } from './ventas-tools.js';

/**
 * Una cuenta de servicios (rubro.rules.ts) usa el mismo asistente de ventas,
 * pero las reglas que se agregan en código no le hablan de stock, envíos,
 * retiro en el local ni descuentos, y no tiene esas herramientas.
 */
const SERVICIOS = { nombreTitular: 'Estudio Pilates', nombreBot: 'Nina', rubro: 'servicios', haceEnvios: true } as unknown as Agent;
const TIENDA = { ...SERVICIOS, nombreTitular: 'Mates del Sur', rubro: 'productos' } as unknown as Agent;
const LOCAL = {
  tieneLocal: true,
  direccion: 'Av. Corrientes 1234',
  horarios: [],
  retiroEnLocal: true,
};

const SIN_PALABRAS_DE_TIENDA = [/stock/i, /env[ií]o/i, /retir/i, /descuento/i, /cuotas/i, /promoci/i];

function sinPalabrasDeTienda(texto: string, permitidas: RegExp[] = []): void {
  for (const palabra of SIN_PALABRAS_DE_TIENDA.filter((p) => !permitidas.some((q) => q.source === p.source))) {
    expect(texto, `no debería decir ${palabra}`).not.toMatch(palabra);
  }
}

describe('reglas de un asistente de servicios', () => {
  it('las reglas de venta hablan de servicios, sin stock, envíos ni retiro', () => {
    const reglas = reglasDeVenta(SERVICIOS, true, null, true);
    expect(reglas).toContain('contratar los servicios de Estudio Pilates');
    expect(reglas).toContain('"¿Querés algo más antes de que te pase el link de pago?"');
    expect(reglas).toContain('crear_pedido');
    // Sólo para decir que no los hay.
    expect(reglas).toContain('No tenemos descuentos, promociones ni cuotas');
    expect(reglas).toContain('Un servicio no tiene stock ni se envía');
    const sinNegaciones = reglas
      .replace(/- Informá los precios[^\n]*\n/, '')
      .replace(/- Un servicio no tiene stock[^\n]*\n/, '');
    sinPalabrasDeTienda(sinNegaciones);
  });

  it('el alcance no le habla de vender productos ni de stock', () => {
    for (const esPropietario of [false, true]) {
      const alcance = reglasDeAlcanceVentas(SERVICIOS, esPropietario, true);
      expect(alcance).toContain('existís sólo para ayudar a contratar los servicios de Estudio Pilates');
      expect(alcance).not.toContain('consultar_stock');
      sinPalabrasDeTienda(alcance);
    }
  });

  it('el bloque del local no ofrece retiro', () => {
    sinPalabrasDeTienda(bloqueLocal({ ...SERVICIOS, local: LOCAL } as Agent));
    sinPalabrasDeTienda(bloqueLocal({ ...SERVICIOS, local: { ...LOCAL, tieneLocal: false } } as Agent));
    sinPalabrasDeTienda(bloqueLocal(SERVICIOS));
    expect(bloqueLocal({ ...TIENDA, local: LOCAL } as Agent)).toContain('Se pueden retirar las compras');
  });

  it('cobra en un pago, sin cuotas ni descuento en efectivo', () => {
    const condiciones = { descuentoEfectivoPorcentaje: 10, cobroManual: null } as never;
    const pedidos = bloquePedidos(SERVICIOS, false, [], new Date(), condiciones);
    expect(pedidos).toContain('un solo pago, sin cuotas ni descuento por pagar en efectivo');
    expect(pedidos).not.toContain('10%');
    expect(pedidos).not.toContain('ver_formas_de_pago');
    expect(pedidos).not.toContain('la entrega');
  });

  it('no tiene las herramientas de descuentos, formas de pago, envíos ni stock', () => {
    const contexto = { agent: SERVICIOS, enviosActivo: true };
    const nombres = herramientasDeVentas([...ACCIONES_VENTAS_IDS], true, contexto).map(({ name }) => name);
    for (const fuera of ['ver_descuentos', 'ver_formas_de_pago', 'consultar_envio', 'consultar_stock']) {
      expect(nombres).not.toContain(fuera);
    }
    expect(nombres).toEqual(expect.arrayContaining(['buscar_productos', 'ver_catalogo', 'crear_pedido', 'listar_ventas']));

    const deTienda = herramientasDeVentas([...ACCIONES_VENTAS_IDS], true, { agent: TIENDA, enviosActivo: true }).map(({ name }) => name);
    expect(deTienda).toEqual(expect.arrayContaining(['ver_descuentos', 'ver_formas_de_pago', 'consultar_envio', 'consultar_stock']));
  });

  it('una tienda de productos sigue con sus reglas de siempre', () => {
    const reglas = reglasDeVenta(TIENDA, true);
    expect(reglas).toContain('si hay stock');
    expect(reglasDeAlcanceVentas(TIENDA, true)).toContain('consultar_stock');
  });
});
