/**
 * Catálogo contra Postgres real (con pgvector y pg_trgm): el full-text, los
 * trigramas, la búsqueda vectorial y el upsert de la importación son SQL que
 * un Prisma de mentira no prueba. Ver test/base-de-prueba.ts.
 */
import { UnprocessableEntityException, BadRequestException, ConflictException } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { User } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { crearPrismaDePrueba, crearUsuarioDePrueba, hayBaseDePrueba } from '../../test/base-de-prueba.js';
import { BusquedaService } from './busqueda.service.js';
import { normalizarTexto } from './catalogo.rules.js';
import { DIMENSIONES_EMBEDDING, type EmbeddingsClient } from './embeddings.client.js';
import { IndexadorService } from './indexador.service.js';
import { ProductosService } from './productos.service.js';

/**
 * Embeddings de mentira pero con geometría: bolsa de palabras en 1536
 * dimensiones, con un sinónimo para probar lo que sólo encuentra el vector
 * ("infusión" no aparece en ningún texto, pero "cae" cerca de "mate").
 */
const SINONIMOS: Record<string, string> = { infusion: 'mate' };

function vectorDe(texto: string): number[] {
  const vector = Array.from({ length: DIMENSIONES_EMBEDDING }, () => 0);
  for (const cruda of normalizarTexto(texto).split(/[^a-z0-9ñ]+/)) {
    if (cruda.length < 3) continue;
    const palabra = SINONIMOS[cruda] ?? cruda;
    let hash = 0;
    for (const letra of palabra) hash = (hash * 31 + letra.charCodeAt(0)) % DIMENSIONES_EMBEDDING;
    vector[hash] += 1;
  }
  return vector;
}

const embeddingsFalsos = {
  configurado: true,
  pedidos: 0,
  async embeber(textos: string[]) {
    this.pedidos++;
    return textos.map(vectorDe);
  },
  async embeberConsulta(consulta: string) {
    this.pedidos++;
    return vectorDe(consulta);
  },
};

describe.skipIf(!hayBaseDePrueba)('catálogo (Postgres real)', () => {
  let prisma: PrismaService;
  let productos: ProductosService;
  let busqueda: BusquedaService;
  let indexador: IndexadorService;
  let dueno: User;
  let otroDueno: User;

  beforeAll(async () => {
    prisma = crearPrismaDePrueba();
    await prisma.$connect();
    const embeddings = embeddingsFalsos as unknown as EmbeddingsClient;
    indexador = new IndexadorService(prisma, embeddings);
    productos = new ProductosService(prisma, indexador);
    busqueda = new BusquedaService(prisma, embeddings);
    dueno = await crearUsuarioDePrueba(prisma);
    otroDueno = await crearUsuarioDePrueba(prisma);

    await productos.importar(
      dueno.id,
      [
        { codigo: 'REM-01-M', nombre: 'Remera básica – Talle M', categoria: 'Remeras', descripcion: 'Algodón peinado', precio: '15.000', stock: '4' },
        { codigo: 'REM-01-L', nombre: 'Remera básica – Talle L', categoria: 'Remeras', descripcion: 'Algodón peinado', precio: '15.000', stock: '0' },
        { codigo: 'MATE-01', nombre: 'Mate de calabaza', categoria: 'Mates', descripcion: 'Curado, con virola de alpaca', precio: '8.000' },
        { codigo: 'BOMB-01', nombre: 'Bombilla de acero', categoria: 'Mates', precio: '3.500', disponible: 'no' },
        { codigo: 'BUZO-01', nombre: 'Buzo canguro', categoria: 'Abrigo', descripcion: 'Frisa', precio: '32.000', stock: '2' },
      ],
      true,
    );
    // Un producto igual de otro comercio: nunca puede aparecer en las búsquedas del primero.
    await productos.importar(otroDueno.id, [{ codigo: 'REM-01', nombre: 'Remera de otro comercio', precio: '1' }], true);
    await indexador.esperar();
    await indexador.pasada();
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [dueno.id, otroDueno.id] } } });
    await prisma.$disconnect();
  });

  describe('ABM e importación', () => {
    it('lista con paginado, filtro de categoría y búsqueda sin tildes', async () => {
      const todos = await productos.listar(dueno.id, {});
      expect(todos.total).toBe(5);
      expect(todos.productos.map((producto) => producto.codigo)).toEqual(['BOMB-01', 'BUZO-01', 'MATE-01', 'REM-01-L', 'REM-01-M']);

      const mates = await productos.listar(dueno.id, { categoria: 'mates' });
      expect(mates.productos.map((producto) => producto.codigo)).toEqual(['BOMB-01', 'MATE-01']);

      const algodon = await productos.listar(dueno.id, { q: 'ALGODON' });
      expect(algodon.productos.map((producto) => producto.codigo)).toEqual(['REM-01-L', 'REM-01-M']);
    });

    it('filtra por estado de stock, ordena y resume el catálogo', async () => {
      // REM-01-L tiene 0 y BOMB-01 es a demanda sin stock; con mínimo 2, el buzo (2) queda bajo.
      const [buzo] = (await productos.listar(dueno.id, { q: 'buzo' })).productos;
      await productos.actualizarStock(dueno.id, buzo.id, { stockMinimo: 2 });

      const sin = await productos.listar(dueno.id, { estado: 'sin' });
      expect(sin.productos.map((producto) => producto.codigo)).toEqual(['BOMB-01', 'REM-01-L']);
      const bajo = await productos.listar(dueno.id, { estado: 'bajo' });
      expect(bajo.productos.map((producto) => producto.codigo)).toEqual(['BUZO-01']);
      expect(await productos.resumen(dueno.id)).toEqual({ total: 5, suscripciones: 0, stockBajo: 1, sinStock: 2 });

      const porPrecio = await productos.listar(dueno.id, { orden: 'precio' });
      expect(porPrecio.productos.map((producto) => producto.codigo)).toEqual(['BOMB-01', 'MATE-01', 'REM-01-L', 'REM-01-M', 'BUZO-01']);
      const porStock = await productos.listar(dueno.id, { orden: 'stock' });
      expect(porStock.productos.map((producto) => producto.codigo)).toEqual(['REM-01-L', 'BUZO-01', 'REM-01-M', 'BOMB-01', 'MATE-01']);

      await productos.actualizarStock(dueno.id, buzo.id, { stockMinimo: null });
    });

    it('agrupa categorías con su cantidad', async () => {
      expect(await productos.categorias(dueno.id)).toEqual([
        { nombre: 'Abrigo', cantidad: 1 },
        { nombre: 'Mates', cantidad: 2 },
        { nombre: 'Remeras', cantidad: 2 },
      ]);
    });

    it('la vista previa no escribe y cuenta nuevos y actualizados', async () => {
      const resumen = await productos.importar(
        dueno.id,
        [
          { codigo: 'MATE-01', nombre: 'Mate de calabaza', precio: '9.000' },
          { codigo: 'TERMO-01', nombre: 'Termo', precio: '40.000' },
          { codigo: 'MAL', nombre: 'x', precio: '1' },
        ],
        false,
      );
      expect(resumen).toMatchObject({ nuevos: 1, actualizados: 1, totalErrores: 1, confirmado: false });
      expect((await productos.listar(dueno.id, { q: 'termo' })).total).toBe(0);
    });

    it('re-importar actualiza por código el precio y el stock', async () => {
      await productos.importar(
        dueno.id,
        [{ codigo: 'REM-01-M', nombre: 'Remera básica – Talle M', categoria: 'Remeras', precio: '16.000', stock: '4' }],
        true,
      );
      const [remera] = (await productos.listar(dueno.id, { q: 'talle m' })).productos;
      expect(remera).toMatchObject({ codigo: 'REM-01-M', precioCentavos: 1_600_000, stock: 4 });

      // Se vuelve a dejar como estaba para el resto de los specs.
      await productos.importar(
        dueno.id,
        [{ codigo: 'REM-01-M', nombre: 'Remera básica – Talle M', categoria: 'Remeras', descripcion: 'Algodón peinado', precio: '15.000', stock: '4' }],
        true,
      );
      await indexador.esperar();
      await indexador.pasada();
    });

    it('no deja dar de alta dos productos con el mismo código, pero reactiva uno borrado', async () => {
      const dto = { codigo: 'TAZA-01', nombre: 'Taza', precioCentavos: 500_000, stock: 3 };
      const creado = await productos.crear(dueno.id, dto);
      expect(creado).toMatchObject({ codigo: 'TAZA-01', precioCentavos: 500_000, stock: 3 });
      await expect(productos.crear(dueno.id, dto)).rejects.toBeInstanceOf(ConflictException);

      await productos.eliminar(dueno.id, creado.id);
      expect((await productos.listar(dueno.id, { q: 'taza' })).total).toBe(0);
      const reactivado = await productos.crear(dueno.id, { ...dto, nombre: 'Taza grande' });
      expect(reactivado.id).toBe(creado.id);
      expect(reactivado.nombre).toBe('Taza grande');
      await productos.eliminar(dueno.id, creado.id);
    });

    it('guarda la moneda, y al cambiarla borra un descuento de monto fijo en vez de reinterpretarlo', async () => {
      const dto = { codigo: 'CAM-USD', nombre: 'Cámara', precioCentavos: 100_000, stock: 2 };
      const creado = await productos.crear(dueno.id, { ...dto, descuento: { tipo: 'monto', valor: 10_000 } });
      expect(creado).toMatchObject({ moneda: 'ARS', descuento: { tipo: 'monto', etiqueta: '$ 100 off' } });

      // Sin mandar el descuento: el form viejo no lo pisa, pero el monto en pesos no vale en dólares.
      const enDolares = await productos.actualizar(dueno.id, creado.id, { ...dto, moneda: 'USD' });
      expect(enDolares).toMatchObject({ moneda: 'USD', descuento: null });

      const conPorcentaje = await productos.actualizar(dueno.id, creado.id, {
        ...dto,
        moneda: 'USD',
        descuento: { tipo: 'porcentaje', valor: 10 },
      });
      const otraVez = await productos.actualizar(dueno.id, creado.id, { ...dto, moneda: 'ARS' });
      expect(conPorcentaje.descuento).toMatchObject({ tipo: 'porcentaje' });
      expect(otraVez).toMatchObject({ moneda: 'ARS', descuento: { tipo: 'porcentaje' } });

      await productos.eliminar(dueno.id, creado.id);
    });

    describe('suscripciones', () => {
      const dto = { codigo: 'PILA-SUS', nombre: 'Clases de pilates', precioCentavos: 4_500_000 };
      const suscripcion = { frecuencia: 'mensual', cobros: null, diasPrueba: 7 };
      const conectarMp = (userId: string) =>
        prisma.cuentaMercadoPago.create({
          data: { userId, mpUserId: '1', accessToken: 'cifrado', refreshToken: 'cifrado', expiraAt: new Date('2100-01-01') },
        });

      // Las suscripciones son sólo de las cuentas de servicios (rubro.rules.ts).
      const agente = { descripcion: '.', tipoUso: 'otro', systemPrompt: '.', allowedActions: [], horaDesde: '00:00', horaHasta: '23:59', tipoAsistente: 'ventas' };
      beforeAll(async () => {
        await conectarMp(dueno.id);
        await prisma.agent.createMany({ data: [dueno.id, otroDueno.id].map((userId) => ({ ...agente, userId, rubro: 'servicios' })) });
      });
      afterAll(async () => {
        await prisma.cuentaMercadoPago.deleteMany({ where: { userId: dueno.id } });
        await prisma.agent.deleteMany({ where: { userId: { in: [dueno.id, otroDueno.id] } } });
      });

      it('una tienda de productos no crea ni convierte suscripciones, aunque tenga Mercado Pago', async () => {
        await prisma.agent.update({ where: { userId: dueno.id }, data: { rubro: 'productos' } });
        try {
          await expect(productos.crear(dueno.id, { ...dto, codigo: 'TIENDA-SUS', suscripcion })).rejects.toBeInstanceOf(BadRequestException);
          const creado = await productos.crear(dueno.id, { ...dto, codigo: 'TIENDA-SUS', stock: 1 });
          await expect(productos.actualizar(dueno.id, creado.id, { ...dto, codigo: 'TIENDA-SUS', suscripcion })).rejects.toBeInstanceOf(BadRequestException);
          await prisma.producto.delete({ where: { id: creado.id } });
        } finally {
          await prisma.agent.update({ where: { userId: dueno.id }, data: { rubro: 'servicios' } });
        }
      });

      it('sin Mercado Pago conectado no se crea ni se convierte; la que ya existía se sigue editando', async () => {
        // La cuenta de otro comercio no alcanza: `dueno` la tiene conectada.
        await expect(productos.crear(otroDueno.id, { ...dto, suscripcion })).rejects.toBeInstanceOf(UnprocessableEntityException);
        expect(await prisma.producto.count({ where: { userId: otroDueno.id, codigo: dto.codigo } })).toBe(0);

        const creado = await productos.crear(otroDueno.id, { ...dto, stock: 3 });
        try {
          await expect(productos.actualizar(otroDueno.id, creado.id, { ...dto, suscripcion })).rejects.toBeInstanceOf(UnprocessableEntityException);
          expect(await productos.obtener(otroDueno.id, creado.id)).toMatchObject({ suscripcion: null, stock: 3 });

          await conectarMp(otroDueno.id);
          await productos.actualizar(otroDueno.id, creado.id, { ...dto, suscripcion });
          await prisma.cuentaMercadoPago.deleteMany({ where: { userId: otroDueno.id } });
          expect(await productos.actualizar(otroDueno.id, creado.id, { ...dto, nombre: 'Pilates', suscripcion })).toMatchObject({ nombre: 'Pilates', suscripcion });
        } finally {
          await prisma.cuentaMercadoPago.deleteMany({ where: { userId: otroDueno.id } });
          await prisma.producto.delete({ where: { id: creado.id } });
        }
      });

      it('un producto pasa a suscripción sin arrastrar stock, cuotas ni descuento, y vuelve a pago único', async () => {
        const creado = await productos.crear(dueno.id, {
          ...dto,
          stock: 3,
          stockMinimo: 5,
          descuento: { tipo: 'porcentaje', valor: 10 },
          cuotas: { modo: 'recargo', recargoPorcentaje: 0, planes: [3] },
        });
        expect(creado.suscripcion).toBeNull();
        const promo = await prisma.descuento.create({ data: { userId: dueno.id, tipo: 'porcentaje', valor: 20 } });
        try {
          const comoSuscripcion = await productos.actualizar(dueno.id, creado.id, { ...dto, suscripcion });
          // La promo de todo el catálogo tampoco le toca.
          expect(comoSuscripcion).toMatchObject({
            suscripcion, stock: null, stockMinimo: null, cuotas: null, descuento: null, descuentoAplicado: null, precioFinalCentavos: 4_500_000,
          });

          // Un cliente que no la manda no la toca, y se sigue validando con ella.
          expect(await productos.actualizar(dueno.id, creado.id, { ...dto, nombre: 'Pilates' })).toMatchObject({ nombre: 'Pilates', suscripcion });
          await expect(productos.actualizar(dueno.id, creado.id, { ...dto, stock: 2 })).rejects.toBeInstanceOf(BadRequestException);
          await expect(productos.actualizar(dueno.id, creado.id, { ...dto, moneda: 'USD' })).rejects.toBeInstanceOf(BadRequestException);
          await expect(productos.actualizarStock(dueno.id, creado.id, { stock: 2 })).rejects.toBeInstanceOf(BadRequestException);

          expect(await productos.actualizar(dueno.id, creado.id, { ...dto, stock: 2, suscripcion: null })).toMatchObject({ suscripcion: null, stock: 2 });
        } finally {
          await prisma.descuento.delete({ where: { id: promo.id } });
          await productos.eliminar(dueno.id, creado.id);
        }
      });

      it('se filtra y se cuenta aparte, no entra en "sin stock", el asistente la encuentra sin promos y la planilla no la pisa', async () => {
        const creado = await productos.crear(dueno.id, { ...dto, disponible: false, suscripcion });
        const promo = await prisma.descuento.create({ data: { userId: dueno.id, tipo: 'porcentaje', valor: 20 } });
        await indexador.esperar();
        await indexador.pasada();
        try {
          const codigos = async (query: Parameters<typeof productos.listar>[1]) =>
            (await productos.listar(dueno.id, query)).productos.map((producto) => producto.codigo);
          expect(await codigos({ tipo: 'suscripcion' })).toEqual(['PILA-SUS']);
          expect(await codigos({ tipo: 'unico' })).not.toContain('PILA-SUS');
          expect(await codigos({ estado: 'sin' })).not.toContain('PILA-SUS');
          expect(await productos.resumen(dueno.id)).toMatchObject({ suscripciones: 1, sinStock: 2 });

          for (const consulta of ['PILA-SUS', 'clases de pilates', 'pilatez']) {
            const encontrada = (await busqueda.buscar(dueno.id, consulta)).find((producto) => producto.codigo === 'PILA-SUS');
            expect(encontrada).toMatchObject({ suscripcion, precioFinalCentavos: 4_500_000, descuento: null, cuotas: null, hayStock: false });
          }

          const resumen = await productos.importar(dueno.id, [{ codigo: 'PILA-SUS', nombre: 'Pilates', precio: '10', stock: '4' }], true);
          expect(resumen).toMatchObject({ nuevos: 0, actualizados: 0, totalErrores: 1 });
          expect(await productos.obtener(dueno.id, creado.id)).toMatchObject({ suscripcion, stock: null, precioCentavos: 4_500_000 });
        } finally {
          await prisma.descuento.delete({ where: { id: promo.id } });
          await productos.eliminar(dueno.id, creado.id);
        }
        // Dada de baja, la planilla la trae de vuelta como un producto común.
        await productos.importar(dueno.id, [{ codigo: 'PILA-SUS', nombre: 'Pilates', precio: '10', stock: '4' }], true);
        expect(await productos.obtener(dueno.id, creado.id)).toMatchObject({ suscripcion: null, stock: 4 });
        await productos.eliminar(dueno.id, creado.id);
      });
    });

    it('guarda las cuotas validadas contra el precio, la importación no las pisa y null las borra', async () => {
      const dto = { codigo: 'SIL-CUO', nombre: 'Silla', precioCentavos: 100_000, stock: 2 };
      const cuotas = { modo: 'precios', planes: [{ cuotas: 6, totalCentavos: 120_000 }] };
      const creado = await productos.crear(dueno.id, { ...dto, cuotas });
      expect(creado.cuotas).toEqual(cuotas);

      await expect(
        productos.actualizar(dueno.id, creado.id, { ...dto, cuotas: { modo: 'precios', planes: [{ cuotas: 6, totalCentavos: 90_000 }] } }),
      ).rejects.toThrow('no puede ser menor que el precio');
      await expect(productos.actualizar(dueno.id, creado.id, { ...dto, moneda: 'USD', cuotas })).rejects.toThrow('dólares');

      // Sin el campo (la importación) quedan como estaban.
      expect((await productos.actualizar(dueno.id, creado.id, dto)).cuotas).toEqual(cuotas);
      // Si el precio sube por encima del plan, el plan deja de ofrecerse.
      expect((await productos.actualizar(dueno.id, creado.id, { ...dto, precioCentavos: 130_000 })).cuotas).toBeNull();
      expect((await productos.actualizar(dueno.id, creado.id, { ...dto, cuotas: null })).cuotas).toBeNull();

      await productos.eliminar(dueno.id, creado.id);
    });

    it('a demanda guarda el plazo de entrega, la importación no lo pisa y con stock se borra', async () => {
      const dto = { codigo: 'MESA-DEM', nombre: 'Mesa a medida', precioCentavos: 500_000, stock: null };
      const creado = await productos.crear(dueno.id, { ...dto, plazoEntregaDias: 15 });
      expect(creado.plazoEntregaDias).toBe(15);
      // Sin el campo queda como estaba.
      expect((await productos.actualizar(dueno.id, creado.id, dto)).plazoEntregaDias).toBe(15);
      // Pasar a stock (desde el formulario o la edición rápida) lo borra.
      expect((await productos.actualizar(dueno.id, creado.id, { ...dto, stock: 3, plazoEntregaDias: 15 })).plazoEntregaDias).toBeNull();
      await productos.actualizar(dueno.id, creado.id, { ...dto, plazoEntregaDias: 10 });
      expect((await productos.actualizarStock(dueno.id, creado.id, { stock: 2 })).plazoEntregaDias).toBeNull();

      await productos.eliminar(dueno.id, creado.id);
    });

    it('edita precio y stock sólo si es del dueño', async () => {
      const [remera] = (await productos.listar(dueno.id, { q: 'talle m' })).productos;
      await expect(productos.actualizarStock(otroDueno.id, remera.id, { stock: 99 })).rejects.toThrow();
      const editado = await productos.actualizarStock(dueno.id, remera.id, { stock: 5 });
      expect(editado.stock).toBe(5);
      await productos.actualizarStock(dueno.id, remera.id, { stock: 4 });
    });

    it('el export de Mercado Libre reconoce lo que ya está por número de publicación u origen, sin duplicar', async () => {
      const vendedor = await crearUsuarioDePrueba(prisma);
      const deMl = (codigo: string, extra: Record<string, string> = {}) => ({
        codigo,
        nombre: `Sillón ${codigo}`,
        precio: '651794.04',
        stock: '30',
        moneda: '$',
        ...extra,
      });
      await productos.crear(vendedor.id, {
        codigo: 'MLA1000000001',
        nombre: 'Sillón por código',
        descripcion: 'Chenille antidesgarro',
        categoria: 'Sillones',
        precioCentavos: 100,
      });
      // Importado por enlace con el código ya usado: quedó "-2" y lo identifica su origen.
      const porEnlace = await productos.crear(vendedor.id, { codigo: 'MLA1000000002-2', nombre: 'Sillón por enlace', precioCentavos: 100 });
      await prisma.producto.update({ where: { id: porEnlace.id }, data: { origenId: 'ml:MLA1000000002' } });

      const filas = [{}, deMl('MLA1000000001'), deMl('MLA1000000002'), deMl('MLA1000000004')];
      const vista = await productos.importar(vendedor.id, filas, false);
      expect(vista).toMatchObject({ nuevos: 1, actualizados: 2, totalErrores: 0 });

      await productos.importar(vendedor.id, filas, true);
      // Volver a subir el mismo archivo no crea nada.
      expect(await productos.importar(vendedor.id, filas, false)).toMatchObject({ nuevos: 0, actualizados: 3 });

      const guardados = await prisma.producto.findMany({ where: { userId: vendedor.id, activo: true }, orderBy: { codigo: 'asc' } });
      expect(guardados.map((producto) => producto.codigo)).toEqual(['MLA1000000001', 'MLA1000000002-2', 'MLA1000000004']);
      // Lo que el export no trae queda como estaba.
      expect(guardados[0]).toMatchObject({ nombre: 'Sillón MLA1000000001', descripcion: 'Chenille antidesgarro', categoria: 'Sillones' });
    });
  });

  describe('indexador', () => {
    it('deja todos los productos activos con su embedding al día', async () => {
      const { productos: lista } = await productos.listar(dueno.id, {});
      expect(lista.every((producto) => producto.indexado)).toBe(true);
    });

    it('un producto editado vuelve a quedar pendiente hasta la próxima pasada', async () => {
      const [buzo] = (await productos.listar(dueno.id, { q: 'buzo' })).productos;
      await productos.actualizar(dueno.id, buzo.id, {
        codigo: 'BUZO-01',
        nombre: 'Buzo canguro con capucha',
        categoria: 'Abrigo',
        descripcion: 'Frisa',
        precioCentavos: 3_200_000,
        stock: 2,
      });
      await indexador.esperar();
      await indexador.pasada();
      expect((await productos.obtener(dueno.id, buzo.id)).indexado).toBe(true);
    });
  });

  describe('búsqueda híbrida', () => {
    const nombres = async (consulta: string, categoria?: string) =>
      (await busqueda.buscar(dueno.id, consulta, { categoria })).map((producto) => producto.nombre);

    it('encuentra por código exacto primero', async () => {
      expect((await nombres('tenés el MATE-01?'))[0]).toBe('Mate de calabaza');
    });

    it('encuentra plurales por stemming', async () => {
      expect(await nombres('remeras')).toContain('Remera básica – Talle M');
    });

    it('tolera errores de tipeo', async () => {
      expect(await nombres('tenes bombiya de acro')).toContain('Bombilla de acero');
    });

    it('encuentra por significado lo que no aparece en ningún texto, marcado como parecido', async () => {
      const [primero] = await busqueda.buscar(dueno.id, 'infusion');
      expect(primero.nombre).toBe('Mate de calabaza');
      expect(primero.soloParecido).toBe(true);
      // Lo que coincide por texto no lleva la marca.
      const [porCodigo] = await busqueda.buscar(dueno.id, 'MATE-01');
      expect(porCodigo.soloParecido).toBeUndefined();
    });

    it('filtra por categoría', async () => {
      const mates = await nombres('calabaza bombilla remera buzo', 'Mates');
      expect([...mates].sort()).toEqual(['Bombilla de acero', 'Mate de calabaza']);
      expect(await nombres('bombilla', 'remeras')).toEqual([]);
    });

    it('nunca devuelve productos de otro comercio ni dados de baja', async () => {
      const resultados = await busqueda.buscar(dueno.id, 'remera de otro comercio');
      expect(resultados.map((producto) => producto.nombre)).not.toContain('Remera de otro comercio');
      expect(await nombres('taza')).not.toContain('Taza grande');
    });

    it('describe el stock de cada producto, descontando reservas', async () => {
      const [talleM] = await busqueda.buscar(dueno.id, 'REM-01-M');
      expect(talleM).toMatchObject({ codigo: 'REM-01-M', precioCentavos: 1_500_000, hayStock: true, stock: 'disponible' });
      const [talleL] = await busqueda.buscar(dueno.id, 'REM-01-L');
      expect(talleL).toMatchObject({ hayStock: false, stock: 'sin stock' });

      const [conReservas] = await busqueda.buscar(dueno.id, 'REM-01-M', {
        reservadas: new Map([[talleM.productoId, 2]]),
      });
      expect(conReservas.stock).toBe('quedan 2 unidades');
    });

    it('lo que sólo se parece por cómo se escribe no coincide si otro tiene la palabra tal cual', async () => {
      // "colador" y "rallador" comparten la mitad de los trigramas: 0.5, el umbral de los errores de tipeo.
      const cocina = await crearUsuarioDePrueba(prisma);
      await productos.importar(
        cocina.id,
        [
          { codigo: 'COL-01', nombre: 'Colador de malla fina', precio: '6.900' },
          { codigo: 'COL-02', nombre: 'Colador con mango de madera', precio: '8.900' },
          { codigo: 'RAL-01', nombre: 'Rallador de cuatro caras', precio: '11.200' },
        ],
        true,
      );
      const resultados = await busqueda.buscar(cocina.id, 'busco un colador');
      const coinciden = resultados.filter((producto) => !producto.soloParecido).map((producto) => producto.nombre);
      expect([...coinciden].sort()).toEqual(['Colador con mango de madera', 'Colador de malla fina']);
      expect(resultados.find((producto) => producto.nombre === 'Rallador de cuatro caras')?.soloParecido ?? true).toBe(true);

      // Sin nada escrito tal cual, el error de tipeo sigue encontrando el producto.
      const [conTipeo] = await busqueda.buscar(cocina.id, 'ralador');
      expect(conTipeo).toMatchObject({ nombre: 'Rallador de cuatro caras' });
      expect(conTipeo.soloParecido).toBeUndefined();
    });

    it('con varias palabras, lo que comparte sólo una es parecido', async () => {
      // "sartén negra": el full-text busca con OR, y la taza y el batidor también tienen "negra"/"negro".
      const cocina = await crearUsuarioDePrueba(prisma);
      await productos.importar(
        cocina.id,
        [
          { codigo: 'BZ02', nombre: 'Sartén negra', descripcion: 'Sartén de borde bajo con mango metálico.', precio: '32.500' },
          { codigo: 'BZ09', nombre: 'Batidor de alambre', descripcion: 'Batidor manual con mango negro.', precio: '6.700' },
          { codigo: 'BZ21', nombre: 'Taza de aluminio negra', precio: '8.500' },
          { codigo: 'BZ03', nombre: 'Olla con tapa de vidrio', precio: '54.900' },
        ],
        true,
      );
      const resultados = await busqueda.buscar(cocina.id, 'sartén negra');
      expect(resultados.filter((producto) => !producto.soloParecido).map((producto) => producto.nombre)).toEqual(['Sartén negra']);

      // Si cada uno tiene una de las palabras, son todos lo que pidió.
      const dos = await busqueda.buscar(cocina.id, 'olla sartén');
      expect(
        dos
          .filter((producto) => !producto.soloParecido)
          .map((producto) => producto.nombre)
          .sort(),
      ).toEqual(['Olla con tapa de vidrio', 'Sartén negra']);
    });

    it('una consulta vacía no busca nada', async () => {
      expect(await busqueda.buscar(dueno.id, '  ¿? ')).toEqual([]);
    });
  });

  describe('descuentos', () => {
    it('el del formulario se guarda con el producto, la importación no lo pisa y null lo borra', async () => {
      const dto = {
        codigo: 'TAZA-DTO',
        nombre: 'Taza con descuento',
        precioCentavos: 1_000_000,
        descuento: { tipo: 'porcentaje' as const, valor: 20, desde: null, hasta: '2099-12-31' },
      };
      const creado = await productos.crear(dueno.id, dto);
      expect(creado.descuento).toMatchObject({ alcance: 'producto', tipo: 'porcentaje', valor: 20, activo: true, hasta: '2099-12-31' });
      expect(creado).toMatchObject({ precioCentavos: 1_000_000, precioFinalCentavos: 800_000 });

      await productos.importar(dueno.id, [{ codigo: 'TAZA-DTO', nombre: 'Taza con descuento', precio: '12.000' }], true);
      const reimportado = await productos.obtener(dueno.id, creado.id);
      expect(reimportado).toMatchObject({ precioCentavos: 1_200_000, precioFinalCentavos: 960_000 });

      const sinDescuento = await productos.actualizar(dueno.id, creado.id, { ...dto, descuento: null });
      expect(sinDescuento.descuento).toBeNull();
      expect(await prisma.descuento.count({ where: { productoId: creado.id } })).toBe(0);
      await productos.eliminar(dueno.id, creado.id);
    });

    it('la búsqueda aplica la promo de la categoría y no la de otro comercio', async () => {
      const promos = await prisma.descuento.createManyAndReturn({
        data: [
          { userId: dueno.id, categoria: 'mates', nombre: 'Semana del mate', tipo: 'porcentaje', valor: 10 },
          { userId: otroDueno.id, nombre: 'De otro', tipo: 'porcentaje', valor: 50 },
        ],
      });
      try {
        const [mate] = await busqueda.buscar(dueno.id, 'MATE-01');
        expect(mate).toMatchObject({ precioCentavos: 800_000, precioFinalCentavos: 720_000 });
        expect(mate.descuento).toMatchObject({ etiqueta: '10% off', nombre: 'Semana del mate', alcance: 'categoria' });

        const [buzo] = await busqueda.buscar(dueno.id, 'BUZO-01');
        expect(buzo).toMatchObject({ precioFinalCentavos: buzo.precioCentavos, descuento: null });
      } finally {
        await prisma.descuento.deleteMany({ where: { id: { in: promos.map((promo) => promo.id) } } });
      }
    });
  });
});
