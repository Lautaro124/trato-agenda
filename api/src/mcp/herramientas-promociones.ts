import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { formatearMonto, LARGOS, PRECIO_MAX_PESOS } from '../comercio/catalogo.rules.js';
import { MAX_CUOTAS, MIN_CUOTAS, RECARGO_MAX_PORCENTAJE, type CuotasProducto } from '../comercio/condiciones-pago.rules.js';
import { CuotasPromocionDto, type CuotasPromocionPublica } from '../comercio/cuotas-promociones.types.js';
import {
  etiquetaDescuento,
  LLEVA_MAX,
  PORCENTAJE_MAX,
  problemaDeDescuento,
  TIPOS_DESCUENTO,
  TIPOS_PROMOCION,
  type TipoPromocion,
} from '../comercio/descuentos.rules.js';
import { LARGO_NOMBRE_PROMOCION, PromocionDto, type DescuentoPublico } from '../comercio/descuentos.types.js';
import { MAX_PRODUCTOS_A_LA_VEZ, AplicarAProductosDto } from '../comercio/promociones.types.js';
import type { DependenciasHerramientas } from './herramientas.js';
import { aCentavos, capturar, citar, conPermiso, dtoValido, error, ok, type Permiso } from './herramientas-comunes.js';

/** Lo que ve la IA de un descuento o una promo: un monto fijo vuelve en unidades de la moneda. */
export function descuentoParaIA(d: DescuentoPublico) {
  return {
    id: d.id,
    nombre: d.nombre || null,
    alcance: d.alcance,
    categoria: d.categoria,
    tipo: d.tipo,
    valor: d.tipo === 'monto' ? d.valor / 100 : d.valor,
    lleva: d.lleva,
    activo: d.activo,
    desde: d.desde,
    hasta: d.hasta,
    etiqueta: d.etiqueta,
  };
}

export function cuotasParaIA(cuotas: CuotasProducto | null) {
  if (!cuotas) return null;
  if (cuotas.modo === 'recargo') return { modo: 'recargo', recargo_porcentaje: cuotas.recargoPorcentaje, planes: cuotas.planes };
  if (cuotas.modo === 'precios') {
    return { modo: 'precios', planes: cuotas.planes.map((p) => ({ cuotas: p.cuotas, total: p.totalCentavos / 100 })) };
  }
  return { modo: 'por_plan', planes: cuotas.planes.map((p) => ({ cuotas: p.cuotas, recargo_porcentaje: p.recargoPorcentaje })) };
}

function planCuotasParaIA(p: CuotasPromocionPublica) {
  return { id: p.id, categoria: p.categoria, recargo_porcentaje: p.recargoPorcentaje, planes: p.planes, activo: p.activo };
}

const id = z.string().min(1).max(64);
const dia = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Usá AAAA-MM-DD.')
  .nullable()
  .optional();

const valorDescuento = z
  .number()
  .finite()
  .positive()
  .max(PRECIO_MAX_PESOS)
  .describe(
    `porcentaje: de 1 a ${PORCENTAJE_MAX} (entero). monto: lo que se descuenta por unidad, en unidades de la moneda (no centavos). ` +
      'lleva_paga: las unidades que se pagan (Y en "llevá X, pagá Y").',
  );

const camposPromocion = {
  nombre: z.string().min(2).max(LARGO_NOMBRE_PROMOCION).describe('Cómo se la nombra al cliente, por ejemplo "Semana del mate".'),
  tipo: z.enum(TIPOS_PROMOCION).describe('porcentaje, monto (en pesos) o lleva_paga ("llevá X, pagá Y").'),
  valor: valorDescuento,
  lleva: z.number().int().min(2).max(LLEVA_MAX).nullable().optional().describe('Sólo en lleva_paga: las unidades que se llevan (X).'),
  categoria: z.string().max(LARGOS.categoria).nullable().optional().describe('null o ausente = todo el catálogo.'),
  desde: dia.describe('Primer día de vigencia (AAAA-MM-DD, zona del negocio). null = desde ya.'),
  hasta: dia.describe('Último día de vigencia, inclusive. null = no vence.'),
  activo: z.boolean().optional().describe('false la deja cargada pero pausada.'),
};

const esquemaPromocion = z.object(camposPromocion);
type PromocionEntrada = z.infer<typeof esquemaPromocion>;

const camposPlanCuotas = {
  categoria: z.string().max(LARGOS.categoria).nullable().optional().describe('null o ausente = todo el catálogo.'),
  recargo_porcentaje: z.number().int().min(0).max(RECARGO_MAX_PORCENTAJE).describe('0 = sin interés.'),
  planes: z
    .array(z.number().int().min(MIN_CUOTAS).max(MAX_CUOTAS))
    .min(1)
    .max(MAX_CUOTAS - MIN_CUOTAS + 1)
    .describe('En cuántas cuotas, por ejemplo [3, 6, 12].'),
  activo: z.boolean().optional(),
};
const esquemaPlanCuotas = z.object(camposPlanCuotas);
type PlanCuotasEntrada = z.infer<typeof esquemaPlanCuotas>;

const descuentoDeProducto = z.object({
  tipo: z.enum(TIPOS_DESCUENTO),
  valor: valorDescuento.describe(
    `porcentaje: de 1 a ${PORCENTAJE_MAX} (entero). monto: lo que se descuenta por unidad, en la moneda de cada producto (no centavos).`,
  ),
  activo: z.boolean().optional(),
  desde: dia,
  hasta: dia,
});
type DescuentoDeProductoEntrada = z.infer<typeof descuentoDeProducto>;

const cuotasDeProducto = z.discriminatedUnion('modo', [
  z.object({
    modo: z.literal('recargo'),
    recargo_porcentaje: z.number().int().min(0).max(RECARGO_MAX_PORCENTAJE).describe('0 = sin interés.'),
    planes: z.array(z.number().int().min(MIN_CUOTAS).max(MAX_CUOTAS)).min(1).max(MAX_CUOTAS - MIN_CUOTAS + 1),
  }),
  z.object({
    modo: z.literal('precios'),
    planes: z
      .array(
        z.object({
          cuotas: z.number().int().min(MIN_CUOTAS).max(MAX_CUOTAS),
          total: z.number().finite().min(0).max(PRECIO_MAX_PESOS).describe('Total a pagar en esas cuotas, en pesos.'),
        }),
      )
      .min(1)
      .max(MAX_CUOTAS - MIN_CUOTAS + 1),
  }),
]);
type CuotasDeProductoEntrada = z.infer<typeof cuotasDeProducto>;

/** El valor como lo guarda la API: un monto va en centavos; porcentaje y "pagá Y" quedan igual. */
function valorGuardado(tipo: string, valor: number): number {
  return tipo === 'monto' ? aCentavos(valor) : valor;
}

function alcance(categoria: string | null | undefined): string {
  return categoria ? `la categoría ${citar(categoria)}` : 'todo el catálogo';
}

function vigencia(desde: string | null | undefined, hasta: string | null | undefined): string {
  if (desde && hasta) return `, del ${desde} al ${hasta}`;
  if (desde) return `, desde el ${desde}`;
  if (hasta) return `, hasta el ${hasta}`;
  return ', sin vencimiento';
}

/** "“Semana del mate”: 20% off en la categoría “Mates”, del 2026-12-21 al 2026-12-28". */
function describirPromocion(dto: PromocionDto): string {
  const pausada = dto.activo === false ? ' (pausada)' : '';
  return `${citar(dto.nombre)}: ${etiquetaDescuento(dto)} en ${alcance(dto.categoria)}${vigencia(dto.desde, dto.hasta)}${pausada}`;
}

function describirPlan(dto: Pick<CuotasPromocionPublica, 'recargoPorcentaje' | 'planes'> & { categoria?: string | null; activo?: boolean }): string {
  const interes = dto.recargoPorcentaje === 0 ? 'sin interés' : `con ${dto.recargoPorcentaje}% de recargo`;
  const pausado = dto.activo === false ? ' (pausado)' : '';
  return `${[...dto.planes].sort((a, b) => a - b).join(', ')} cuotas ${interes} en ${alcance(dto.categoria)}${pausado}`;
}

function aPromocionDto(entrada: PromocionEntrada): Record<string, unknown> {
  return {
    nombre: entrada.nombre,
    tipo: entrada.tipo,
    valor: valorGuardado(entrada.tipo, entrada.valor),
    lleva: entrada.tipo === 'lleva_paga' ? (entrada.lleva ?? null) : null,
    categoria: entrada.categoria ?? null,
    desde: entrada.desde ?? null,
    hasta: entrada.hasta ?? null,
    ...(entrada.activo !== undefined ? { activo: entrada.activo } : {}),
  };
}

/** Una edición parcial sobre la promo guardada; si cambia el tipo, el valor tiene que venir. */
function promocionEditada(base: DescuentoPublico, cambios: Partial<PromocionEntrada>): Record<string, unknown> | string {
  const tipo: TipoPromocion = cambios.tipo ?? base.tipo;
  if (cambios.tipo !== undefined && cambios.tipo !== base.tipo && cambios.valor === undefined) {
    return 'Si cambiás el tipo de la promoción, mandá también el valor.';
  }
  return {
    nombre: cambios.nombre ?? base.nombre,
    tipo,
    valor: cambios.valor !== undefined ? valorGuardado(tipo, cambios.valor) : base.valor,
    lleva: tipo === 'lleva_paga' ? (cambios.lleva !== undefined ? cambios.lleva : base.lleva) : null,
    categoria: cambios.categoria !== undefined ? cambios.categoria : base.categoria,
    desde: cambios.desde !== undefined ? cambios.desde : base.desde,
    hasta: cambios.hasta !== undefined ? cambios.hasta : base.hasta,
    activo: cambios.activo ?? base.activo,
  };
}

function aPlanDto(entrada: PlanCuotasEntrada): Record<string, unknown> {
  return {
    categoria: entrada.categoria ?? null,
    recargoPorcentaje: entrada.recargo_porcentaje,
    planes: entrada.planes,
    ...(entrada.activo !== undefined ? { activo: entrada.activo } : {}),
  };
}

function aDescuentoProducto(entrada: DescuentoDeProductoEntrada): Record<string, unknown> {
  return {
    tipo: entrada.tipo,
    valor: valorGuardado(entrada.tipo, entrada.valor),
    ...(entrada.activo !== undefined ? { activo: entrada.activo } : {}),
    desde: entrada.desde ?? null,
    hasta: entrada.hasta ?? null,
  };
}

function aCuotasProducto(entrada: CuotasDeProductoEntrada): Record<string, unknown> {
  if (entrada.modo === 'recargo') return { modo: 'recargo', recargoPorcentaje: entrada.recargo_porcentaje, planes: entrada.planes };
  return { modo: 'precios', planes: entrada.planes.map((p) => ({ cuotas: p.cuotas, totalCentavos: aCentavos(p.total) })) };
}

function describirDescuentoProducto(entrada: DescuentoDeProductoEntrada): string {
  const cuanto = entrada.tipo === 'porcentaje' ? `${entrada.valor}% off` : `${entrada.valor} off (en la moneda de cada producto)`;
  return `${cuanto}${vigencia(entrada.desde, entrada.hasta)}${entrada.activo === false ? ' (pausado)' : ''}`;
}

function describirCuotasProducto(entrada: CuotasDeProductoEntrada): string {
  if (entrada.modo === 'recargo') {
    const interes = entrada.recargo_porcentaje === 0 ? 'sin interés' : `con ${entrada.recargo_porcentaje}% de recargo`;
    return `${[...entrada.planes].sort((a, b) => a - b).join(', ')} cuotas ${interes}`;
  }
  return entrada.planes.map((p) => `${p.cuotas} cuotas por ${formatearMonto(aCentavos(p.total))} en total`).join(', ');
}

/** Promociones de catálogo y de categoría, planes de cuotas, descuentos y cuotas propios y descuento en efectivo. */
export function registrarPromociones(
  servidor: McpServer,
  deps: DependenciasHerramientas,
  userId: string,
  permiso: (ctx: Permiso['ctx']) => Permiso,
): void {
  const { descuentos, cuotas, promociones, condiciones, productos } = deps;

  async function promocionPropia(promocionId: string): Promise<DescuentoPublico | null> {
    return (await descuentos.listar(userId)).find((d) => d.id === promocionId) ?? null;
  }

  async function planPropio(planId: string): Promise<CuotasPromocionPublica | null> {
    return (await cuotas.listar(userId)).find((p) => p.id === planId) ?? null;
  }

  servidor.registerTool(
    'ver_promociones',
    {
      title: 'Ver promociones, descuentos y cuotas',
      description:
        'Todo lo que baja o financia precios: promociones de catálogo y de categoría, planes de cuotas, descuento en ' +
        'efectivo, productos con descuento o cuotas propios (hasta 100) y zonas con envío gratis (se configuran en Envíos, en la web).',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      capturar(async () => {
        const resumen = await promociones.resumen(userId);
        return ok({
          promociones: resumen.promociones.map(descuentoParaIA),
          planes_de_cuotas: resumen.cuotas.map(planCuotasParaIA),
          descuento_efectivo_porcentaje: resumen.efectivoPorcentaje,
          productos_con_condiciones_propias: resumen.productos.map((p) => ({
            id: p.id,
            nombre: p.nombre,
            moneda: p.moneda,
            precio: p.precioCentavos / 100,
            descuento: p.descuento,
            cuotas: p.cuotas,
          })),
          productos_no_listados: resumen.productosRestantes,
          envio_gratis: resumen.enviosGratis.map((z) => ({
            zona: z.nombre,
            desde: z.gratisDesdeCentavos / 100,
            moneda: z.moneda,
            activa: z.activa,
          })),
        });
      }),
  );

  servidor.registerTool(
    'crear_promocion',
    {
      title: 'Crear una promoción',
      description:
        'Una promo de todo el catálogo o de una categoría: porcentaje, monto fijo en pesos (no aplica a productos en dólares) ' +
        'o "llevá X, pagá Y". No se suman: a cada producto le toca el mejor descuento. Le pide confirmación al usuario antes.',
      inputSchema: esquemaPromocion,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (entrada, ctx) =>
      capturar(async () => {
        const dto = await dtoValido(PromocionDto, aPromocionDto(entrada));
        if (typeof dto === 'string') return error(dto);
        const problema = problemaDeDescuento(dto, true);
        if (problema) return error(problema);
        return conPermiso(
          permiso(ctx),
          'crear_promocion',
          entrada,
          () => `¿Crear la promoción ${describirPromocion(dto)}?`,
          async () => ok(descuentoParaIA(await descuentos.crear(userId, dto))),
        );
      }),
  );

  servidor.registerTool(
    'editar_promocion',
    {
      title: 'Editar una promoción',
      description:
        'Cambia sólo los campos que se manden de una promo (los ids salen de ver_promociones). Si cambia el tipo, mandá el valor. ' +
        'Le pide confirmación al usuario antes.',
      inputSchema: esquemaPromocion.partial().extend({ id }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada, ctx) =>
      capturar(async () => {
        const { id: promocionId, ...cambios } = entrada;
        const actual = await promocionPropia(promocionId);
        if (!actual) return error('No existe esa promoción.');
        const datos = promocionEditada(actual, cambios);
        if (typeof datos === 'string') return error(datos);
        const dto = await dtoValido(PromocionDto, datos);
        if (typeof dto === 'string') return error(dto);
        const problema = problemaDeDescuento(dto, true);
        if (problema) return error(problema);
        return conPermiso(
          permiso(ctx),
          'editar_promocion',
          entrada,
          () => `¿Cambiar la promoción ${citar(actual.nombre)}? Queda así: ${describirPromocion(dto)}.`,
          async () => ok(descuentoParaIA(await descuentos.actualizar(userId, promocionId, dto))),
        );
      }),
  );

  servidor.registerTool(
    'activar_promocion',
    {
      title: 'Pausar o reactivar una promoción',
      description: 'activo false la pausa sin borrarla; true la vuelve a aplicar. Le pide confirmación al usuario antes.',
      inputSchema: z.object({ id, activo: z.boolean() }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (entrada, ctx) =>
      capturar(async () => {
        const actual = await promocionPropia(entrada.id);
        if (!actual) return error('No existe esa promoción.');
        return conPermiso(
          permiso(ctx),
          'activar_promocion',
          entrada,
          () => `¿${entrada.activo ? 'Reactivar' : 'Pausar'} la promoción ${citar(actual.nombre)} (${actual.etiqueta})?`,
          async () => ok(descuentoParaIA(await descuentos.activar(userId, entrada.id, entrada.activo))),
        );
      }),
  );

  servidor.registerTool(
    'eliminar_promocion',
    {
      title: 'Borrar una promoción',
      description: 'Borra una promo de catálogo o de categoría. Para pausarla sin perderla, usá activar_promocion. Pide confirmación.',
      inputSchema: z.object({ id }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada, ctx) =>
      capturar(async () => {
        const actual = await promocionPropia(entrada.id);
        if (!actual) return error('No existe esa promoción.');
        return conPermiso(
          permiso(ctx),
          'eliminar_promocion',
          entrada,
          () => `¿Borrar la promoción ${citar(actual.nombre)} (${actual.etiqueta})? No se puede deshacer.`,
          async () => {
            await descuentos.eliminar(userId, entrada.id);
            return ok({ eliminada: true, id: entrada.id, nombre: actual.nombre });
          },
        );
      }),
  );

  servidor.registerTool(
    'crear_plan_cuotas',
    {
      title: 'Crear un plan de cuotas',
      description:
        'Cuotas para todo el catálogo o una categoría (sólo productos en pesos), con o sin recargo. Pide confirmación al usuario.',
      inputSchema: esquemaPlanCuotas,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (entrada, ctx) =>
      capturar(async () => {
        const dto = await dtoValido(CuotasPromocionDto, aPlanDto(entrada));
        if (typeof dto === 'string') return error(dto);
        return conPermiso(
          permiso(ctx),
          'crear_plan_cuotas',
          entrada,
          () => `¿Crear el plan de ${describirPlan(dto)}?`,
          async () => ok(planCuotasParaIA(await cuotas.crear(userId, dto))),
        );
      }),
  );

  servidor.registerTool(
    'editar_plan_cuotas',
    {
      title: 'Editar un plan de cuotas',
      description: 'Cambia sólo los campos que se manden (los ids salen de ver_promociones). Pide confirmación al usuario.',
      inputSchema: esquemaPlanCuotas.partial().extend({ id }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada, ctx) =>
      capturar(async () => {
        const { id: planId, ...cambios } = entrada;
        const actual = await planPropio(planId);
        if (!actual) return error('No existe ese plan de cuotas.');
        const dto = await dtoValido(CuotasPromocionDto, {
          categoria: cambios.categoria !== undefined ? cambios.categoria : actual.categoria,
          recargoPorcentaje: cambios.recargo_porcentaje ?? actual.recargoPorcentaje,
          planes: cambios.planes ?? actual.planes,
          activo: cambios.activo ?? actual.activo,
        });
        if (typeof dto === 'string') return error(dto);
        return conPermiso(
          permiso(ctx),
          'editar_plan_cuotas',
          entrada,
          () => `¿Cambiar el plan de cuotas? Queda así: ${describirPlan(dto)}.`,
          async () => ok(planCuotasParaIA(await cuotas.actualizar(userId, planId, dto))),
        );
      }),
  );

  servidor.registerTool(
    'activar_plan_cuotas',
    {
      title: 'Pausar o reactivar un plan de cuotas',
      description: 'activo false lo pausa sin borrarlo; true lo vuelve a ofrecer. Pide confirmación al usuario.',
      inputSchema: z.object({ id, activo: z.boolean() }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (entrada, ctx) =>
      capturar(async () => {
        const actual = await planPropio(entrada.id);
        if (!actual) return error('No existe ese plan de cuotas.');
        const plan = { ...actual, activo: true };
        return conPermiso(
          permiso(ctx),
          'activar_plan_cuotas',
          entrada,
          () => `¿${entrada.activo ? 'Reactivar' : 'Pausar'} el plan de ${describirPlan(plan)}?`,
          async () => ok(planCuotasParaIA(await cuotas.activar(userId, entrada.id, entrada.activo))),
        );
      }),
  );

  servidor.registerTool(
    'eliminar_plan_cuotas',
    {
      title: 'Borrar un plan de cuotas',
      description: 'Borra un plan de cuotas. Para pausarlo sin perderlo, usá activar_plan_cuotas. Pide confirmación al usuario.',
      inputSchema: z.object({ id }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada, ctx) =>
      capturar(async () => {
        const actual = await planPropio(entrada.id);
        if (!actual) return error('No existe ese plan de cuotas.');
        const plan = { ...actual, activo: true };
        return conPermiso(
          permiso(ctx),
          'eliminar_plan_cuotas',
          entrada,
          () => `¿Borrar el plan de ${describirPlan(plan)}? No se puede deshacer.`,
          async () => {
            await cuotas.eliminar(userId, entrada.id);
            return ok({ eliminado: true, id: entrada.id });
          },
        );
      }),
  );

  servidor.registerTool(
    'aplicar_a_productos',
    {
      title: 'Descuento o cuotas propios de productos',
      description:
        `Pone el mismo descuento propio y/o las mismas cuotas propias a 1 a ${MAX_PRODUCTOS_A_LA_VEZ} productos. ` +
        'null los quita; sin el campo, no se tocan. Todo o nada: si uno falla, no cambia ninguno. Pide confirmación al usuario.',
      inputSchema: z.object({
        producto_ids: z.array(id).min(1).max(MAX_PRODUCTOS_A_LA_VEZ),
        descuento: descuentoDeProducto.nullable().optional(),
        cuotas: cuotasDeProducto.nullable().optional().describe('Sólo productos en pesos. modo recargo o precios (total por plan).'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada, ctx) =>
      capturar(async () => {
        if (entrada.descuento === undefined && entrada.cuotas === undefined) return error('Mandá un descuento, cuotas o las dos.');
        const ids = [...new Set(entrada.producto_ids)];
        const dto = await dtoValido(AplicarAProductosDto, {
          productoIds: ids,
          ...(entrada.descuento !== undefined ? { descuento: entrada.descuento && aDescuentoProducto(entrada.descuento) } : {}),
          ...(entrada.cuotas !== undefined ? { cuotas: entrada.cuotas && aCuotasProducto(entrada.cuotas) } : {}),
        });
        if (typeof dto === 'string') return error(dto);
        if (dto.descuento) {
          const problema = problemaDeDescuento(dto.descuento);
          if (problema) return error(problema);
        }
        // Los nombres para el mensaje; también corta antes si algún producto no es de la cuenta.
        const muestra = await Promise.all(ids.slice(0, 5).map((productoId) => productos.obtener(userId, productoId)));
        return conPermiso(
          permiso(ctx),
          'aplicar_a_productos',
          entrada,
          () => {
            const cambios: string[] = [];
            if (entrada.descuento === null) cambios.push('quitar el descuento propio');
            else if (entrada.descuento) cambios.push(`descuento ${describirDescuentoProducto(entrada.descuento)}`);
            if (entrada.cuotas === null) cambios.push('quitar las cuotas propias (quedan en un pago)');
            else if (entrada.cuotas) cambios.push(`cuotas: ${describirCuotasProducto(entrada.cuotas)}`);
            const nombres = muestra.map((p) => citar(p.nombre, 40)).join(', ');
            const resto = ids.length > muestra.length ? ` y ${ids.length - muestra.length} más` : '';
            return `¿Aplicar a ${nombres}${resto}: ${cambios.join('; ')}?`;
          },
          async () => ok(await promociones.aplicarAProductos(userId, dto)),
        );
      }),
  );

  servidor.registerTool(
    'descuento_efectivo',
    {
      title: 'Descuento por pagar en efectivo',
      description:
        `El porcentaje que se descuenta si el cliente paga en efectivo (1 a ${PORCENTAJE_MAX}); null lo quita. Pide confirmación al usuario.`,
      inputSchema: z.object({ porcentaje: z.number().int().min(1).max(PORCENTAJE_MAX).nullable() }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada, ctx) =>
      capturar(async () => {
        const actual = (await condiciones.obtener(userId)).descuentoEfectivoPorcentaje;
        const antes = actual === null ? 'sin descuento' : `${actual}%`;
        return conPermiso(
          permiso(ctx),
          'descuento_efectivo',
          entrada,
          () =>
            entrada.porcentaje === null
              ? `¿Quitar el descuento por pagar en efectivo (hoy ${antes})?`
              : `¿Poner ${entrada.porcentaje}% de descuento por pagar en efectivo (hoy ${antes})?`,
          async () => {
            const guardadas = await condiciones.guardar(userId, { descuentoEfectivoPorcentaje: entrada.porcentaje });
            return ok({ descuento_efectivo_porcentaje: guardadas.descuentoEfectivoPorcentaje });
          },
        );
      }),
  );
}
