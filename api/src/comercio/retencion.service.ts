import { Injectable, Logger } from '@nestjs/common';
import type { IntentoRetencion } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  CATALOGO_MOTIVOS,
  conTopes,
  DIAS_INTENTO_ABIERTO,
  escalonesPara,
  esMotivoRetencion,
  leerConfigRetencion,
  motivoSinOferta,
  MOTIVOS_RETENCION,
  normalizarConfigRetencion,
  precioRebajado,
  type ConfigRetencion,
  type MotivoRetencion,
} from './retencion.rules.js';
import { SuscripcionesClientesService, SuscripcionRechazadaError } from './suscripciones-clientes.service.js';

const MS_POR_DIA = 24 * 60 * 60 * 1000;

export class ConfigRetencionInvalidaError extends Error {}

/** Lo que el código le deja ofrecer al asistente. */
export type ResultadoOferta =
  | { tipo: 'no_es_suya' }
  | { tipo: 'sin_oferta'; razon: string }
  | { tipo: 'sin_mas'; porcentaje: number | null; cobros: number | null }
  | {
      tipo: 'oferta';
      escalon: number;
      ultimo: boolean;
      porcentaje: number;
      cobros: number;
      precioListaCentavos: number;
      precioRebajadoCentavos: number;
      moneda: string;
      motivo: MotivoRetencion;
    };

export type ResultadoAceptar =
  | { tipo: 'sin_oferta' }
  | { tipo: 'fallo' }
  | { tipo: 'aplicada'; porcentaje: number; cobros: number; precioListaCentavos: number; precioRebajadoCentavos: number; moneda: string };

export type ResumenRetencion = {
  pedidos: number;
  retenidos: number;
  conRebaja: number;
  sinRebaja: number;
  bajas: number;
  descuentoPromedio: number | null;
  /** Lo que se sigue cobrando por cobro de los que aceptaron una rebaja, ya rebajado. */
  ingresoRetenidoCentavos: number;
  porMotivo: Array<{ motivo: string; nombre: string; pedidos: number; retenidos: number; descuentoPromedio: number | null }>;
  porEscalon: { escalon1: number; escalon2: number; escalon3: number; sinRebaja: number; baja: number };
  despues: { terminadas: number; siguen: number; volvieronABaja: number };
};

/**
 * La retención de suscripciones: la configuración del dueño, las ofertas que
 * el asistente puede hacer en el chat (siempre de a un escalón y con los
 * topes de la cuenta) y el rendimiento. El cambio de precio en Mercado Pago y
 * la vuelta al de lista los hace SuscripcionesClientesService.
 */
@Injectable()
export class RetencionService {
  private readonly logger = new Logger(RetencionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly suscripciones: SuscripcionesClientesService,
  ) {}

  async leer(userId: string): Promise<ConfigRetencion> {
    return leerConfigRetencion(await this.prisma.retencionConfig.findUnique({ where: { userId } }));
  }

  async guardar(userId: string, entrada: unknown): Promise<ConfigRetencion> {
    const leida = normalizarConfigRetencion(entrada);
    if (!leida.ok) throw new ConfigRetencionInvalidaError(leida.error);
    const { motivos, ...resto } = leida.config;
    await this.prisma.retencionConfig.upsert({
      where: { userId },
      create: { userId, ...resto, motivos },
      update: { ...resto, motivos },
    });
    return leida.config;
  }

  /** Si el asistente tiene que negociar antes de dar de baja. */
  async activa(userId: string): Promise<boolean> {
    const fila = await this.prisma.retencionConfig.findUnique({ where: { userId }, select: { activa: true } });
    return fila?.activa === true;
  }

  /**
   * El siguiente escalón para este cliente: el primero si recién pide la baja,
   * el que sigue si ya rechazó uno. Queda guardado qué se le ofreció, así que
   * aceptar sólo puede aplicar eso.
   */
  async ofrecer(
    input: { userId: string; conversationId: string; suscripcionId: string; motivo: string },
    ahora: Date = new Date(),
  ): Promise<ResultadoOferta> {
    const suscripcion = await this.prisma.suscripcionCliente.findFirst({
      where: { id: input.suscripcionId, conversationId: input.conversationId, userId: input.userId },
    });
    if (!suscripcion) return { tipo: 'no_es_suya' };
    const motivo: MotivoRetencion = esMotivoRetencion(input.motivo) ? input.motivo : 'otro';

    // Un pedido viejo sin respuesta: el cliente se quedó sin aceptar nada.
    await this.prisma.intentoRetencion.updateMany({
      where: { suscripcionClienteId: suscripcion.id, estado: 'abierto', createdAt: { lt: new Date(ahora.getTime() - DIAS_INTENTO_ABIERTO * MS_POR_DIA) } },
      data: { estado: 'sin_rebaja', cerradoAt: ahora },
    });

    const [config, cobrosHechos, ultimaAceptada, abierto] = await Promise.all([
      this.leer(input.userId),
      this.prisma.venta.count({ where: { suscripcionClienteId: suscripcion.id } }),
      this.prisma.intentoRetencion.findFirst({
        where: { suscripcionClienteId: suscripcion.id, estado: 'aceptado' },
        orderBy: { aceptadoAt: 'desc' },
      }),
      this.prisma.intentoRetencion.findFirst({ where: { suscripcionClienteId: suscripcion.id, estado: 'abierto' } }),
    ]);
    const razon = motivoSinOferta(
      config,
      {
        estado: suscripcion.estado,
        cobrosHechos,
        ultimaAceptadaAt: ultimaAceptada?.aceptadoAt ?? null,
        rebajaVigente: ultimaAceptada !== null && ultimaAceptada.restauradoAt === null,
      },
      ahora,
    );
    if (razon) return { tipo: 'sin_oferta', razon };

    // Una vez empezada, la negociación sigue con los escalones del primer motivo.
    const motivoDeLaCharla = abierto && esMotivoRetencion(abierto.motivo) ? abierto.motivo : motivo;
    const escalones = escalonesPara(config, motivoDeLaCharla);
    const siguiente = (abierto?.escalon ?? 0) + 1;
    if (siguiente > escalones.length) {
      return escalones.length === 0
        ? { tipo: 'sin_oferta', razon: 'sin_escalones' }
        : { tipo: 'sin_mas', porcentaje: abierto?.porcentaje ?? null, cobros: abierto?.cobros ?? null };
    }
    const { porcentaje, cobros } = conTopes(escalones[siguiente - 1], config);
    const datos = { motivo: motivoDeLaCharla, escalon: siguiente, porcentaje, cobros, precioListaCentavos: suscripcion.precioCentavos };
    if (abierto) {
      await this.prisma.intentoRetencion.update({ where: { id: abierto.id }, data: datos });
    } else {
      await this.prisma.intentoRetencion.create({
        data: { ...datos, userId: input.userId, suscripcionClienteId: suscripcion.id, dePrueba: suscripcion.dePrueba },
      });
    }
    return {
      tipo: 'oferta',
      escalon: siguiente,
      ultimo: siguiente === escalones.length,
      porcentaje,
      cobros,
      precioListaCentavos: suscripcion.precioCentavos,
      precioRebajadoCentavos: precioRebajado(suscripcion.precioCentavos, porcentaje),
      moneda: suscripcion.moneda,
      motivo: motivoDeLaCharla,
    };
  }

  /** Aplica en Mercado Pago lo último que se le ofreció, una sola vez. */
  async aceptar(input: { userId: string; conversationId: string; suscripcionId: string }, ahora: Date = new Date()): Promise<ResultadoAceptar> {
    const suscripcion = await this.prisma.suscripcionCliente.findFirst({
      where: { id: input.suscripcionId, conversationId: input.conversationId, userId: input.userId },
    });
    if (!suscripcion) return { tipo: 'sin_oferta' };
    const intento = await this.prisma.intentoRetencion.findFirst({ where: { suscripcionClienteId: suscripcion.id, estado: 'abierto' } });
    if (!intento || intento.escalon === 0 || intento.porcentaje === null || intento.cobros === null) return { tipo: 'sin_oferta' };

    // Dos mensajes a la vez no la aplican dos veces.
    const { count } = await this.prisma.intentoRetencion.updateMany({ where: { id: intento.id, estado: 'abierto' }, data: { estado: 'aplicando' } });
    if (count === 0) return { tipo: 'sin_oferta' };

    const rebajado = precioRebajado(suscripcion.precioCentavos, intento.porcentaje);
    try {
      await this.suscripciones.cambiarMonto(suscripcion, rebajado);
    } catch (error) {
      await this.prisma.intentoRetencion.updateMany({ where: { id: intento.id, estado: 'aplicando' }, data: { estado: 'abierto' } });
      if (error instanceof SuscripcionRechazadaError) return { tipo: 'fallo' };
      throw error;
    }
    const cobrosAlAceptar = await this.prisma.venta.count({ where: { suscripcionClienteId: suscripcion.id } });
    await this.prisma.intentoRetencion.update({
      where: { id: intento.id },
      data: { estado: 'aceptado', precioRebajadoCentavos: rebajado, cobrosAlAceptar, aceptadoAt: ahora, cerradoAt: ahora },
    });
    this.logger.log(`Retención aceptada en la suscripción de cliente ${suscripcion.id}: escalón ${intento.escalon}.`);
    return {
      tipo: 'aplicada',
      porcentaje: intento.porcentaje,
      cobros: intento.cobros,
      precioListaCentavos: suscripcion.precioCentavos,
      precioRebajadoCentavos: rebajado,
      moneda: suscripcion.moneda,
    };
  }

  /** El rendimiento de los pedidos de baja del período, sin los del banco de pruebas. */
  async resumen(userId: string, dias: number, ahora: Date = new Date()): Promise<ResumenRetencion> {
    const desde = new Date(ahora.getTime() - dias * MS_POR_DIA);
    const intentos = await this.prisma.intentoRetencion.findMany({
      where: { userId, dePrueba: false, createdAt: { gte: desde } },
      select: {
        motivo: true,
        escalon: true,
        estado: true,
        porcentaje: true,
        precioRebajadoCentavos: true,
        createdAt: true,
        restauradoAt: true,
        bajaDespuesAt: true,
      },
    });
    return resumirIntentos(intentos, ahora);
  }
}

type IntentoResumido = Pick<
  IntentoRetencion,
  'motivo' | 'escalon' | 'estado' | 'porcentaje' | 'precioRebajadoCentavos' | 'createdAt' | 'restauradoAt' | 'bajaDespuesAt'
>;

const promedio = (valores: number[]): number | null =>
  valores.length === 0 ? null : Math.round(valores.reduce((suma, valor) => suma + valor, 0) / valores.length);

/**
 * Cómo terminó cada pedido. Uno abierto hace más de DIAS_INTENTO_ABIERTO días
 * es un cliente que se quedó sin aceptar ninguna rebaja; uno más nuevo todavía
 * está en curso y no cuenta como resultado.
 */
export function resumirIntentos(intentos: IntentoResumido[], ahora: Date): ResumenRetencion {
  const limite = ahora.getTime() - DIAS_INTENTO_ABIERTO * MS_POR_DIA;
  const final = (intento: IntentoResumido): 'aceptado' | 'sin_rebaja' | 'baja' | 'en_curso' => {
    if (intento.estado === 'aceptado' || intento.estado === 'baja' || intento.estado === 'sin_rebaja') return intento.estado;
    return intento.createdAt.getTime() < limite ? 'sin_rebaja' : 'en_curso';
  };
  const conFinal = intentos.map((intento) => ({ ...intento, final: final(intento) }));
  const aceptados = conFinal.filter((intento) => intento.final === 'aceptado');
  const sinRebaja = conFinal.filter((intento) => intento.final === 'sin_rebaja').length;
  const bajas = conFinal.filter((intento) => intento.final === 'baja').length;
  const porcentajes = (lista: typeof conFinal) => lista.flatMap((intento) => (intento.porcentaje === null ? [] : [intento.porcentaje]));

  const motivos = [...MOTIVOS_RETENCION, 'sin_motivo'] as const;
  const porMotivo = motivos
    .map((motivo) => {
      const delMotivo = conFinal.filter((intento) => intento.motivo === motivo);
      const aceptadosDelMotivo = delMotivo.filter((intento) => intento.final === 'aceptado');
      return {
        motivo,
        nombre: motivo === 'sin_motivo' ? 'Se dio de baja sin ofertas' : CATALOGO_MOTIVOS[motivo].nombre,
        pedidos: delMotivo.length,
        retenidos: delMotivo.filter((intento) => intento.final === 'aceptado' || intento.final === 'sin_rebaja').length,
        descuentoPromedio: promedio(porcentajes(aceptadosDelMotivo)),
      };
    })
    .filter((fila) => fila.pedidos > 0);

  const terminadas = aceptados.filter((intento) => intento.restauradoAt !== null);
  return {
    pedidos: conFinal.length,
    retenidos: aceptados.length + sinRebaja,
    conRebaja: aceptados.length,
    sinRebaja,
    bajas,
    descuentoPromedio: promedio(porcentajes(aceptados)),
    ingresoRetenidoCentavos: aceptados
      .filter((intento) => intento.bajaDespuesAt === null)
      .reduce((suma, intento) => suma + (intento.precioRebajadoCentavos ?? 0), 0),
    porMotivo,
    porEscalon: {
      escalon1: aceptados.filter((intento) => intento.escalon === 1).length,
      escalon2: aceptados.filter((intento) => intento.escalon === 2).length,
      escalon3: aceptados.filter((intento) => intento.escalon === 3).length,
      sinRebaja,
      baja: bajas,
    },
    despues: {
      terminadas: terminadas.length,
      siguen: terminadas.filter((intento) => intento.bajaDespuesAt === null).length,
      volvieronABaja: aceptados.filter((intento) => intento.bajaDespuesAt !== null).length,
    },
  };
}
