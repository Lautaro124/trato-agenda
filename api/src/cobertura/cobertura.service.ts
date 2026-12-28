import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { SELECT_ASISTENTES, tieneAsistente } from '../agents/asistentes.rules.js';
import { rubroDe } from '../agents/rubro.rules.js';
import { buscarUbicaciones, type Ubicacion } from '../envios/geo/catalogo.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ACCIONES_SIN_MARCAR,
  CONFIG_POR_DEFECTO,
  ESTADOS_COBERTURA,
  NIVELES_COBERTURA,
  etiquetaDeLugar,
  resolucionCoberturaConError,
  resolverCobertura,
  validarCobertura,
  type AccionSinMarcar,
  type ConfigCobertura,
  type ConsultaCobertura,
  type EstadoCobertura,
  type LugarRegla,
  type NivelCobertura,
  type ResolucionCobertura,
} from './cobertura.rules.js';

export class CoberturaInvalidaError extends Error {}

export type LugarVista = LugarRegla & { etiqueta: string };
export type CoberturaVista = ConfigCobertura & { lugares: LugarVista[] };

function configDeFila(fila: { sinMarcar: string; proximamenteDesde: string | null } | null): ConfigCobertura {
  if (!fila) return CONFIG_POR_DEFECTO;
  return {
    sinMarcar: (ACCIONES_SIN_MARCAR as readonly string[]).includes(fila.sinMarcar) ? (fila.sinMarcar as AccionSinMarcar) : 'derivar',
    proximamenteDesde: fila.proximamenteDesde,
  };
}

/**
 * Cobertura de una cuenta de servicios: dónde atiende, dónde va a atender y
 * dónde no llega. El panel guarda todo junto (los barrios del mapa y los
 * lugares buscados); el asistente la lee en cada consulta, sin caché.
 */
@Injectable()
export class CoberturaService {
  private readonly logger = new Logger(CoberturaService.name);

  constructor(private readonly prisma: PrismaService) {}

  async obtener(userId: string): Promise<CoberturaVista> {
    await this.exigirServicios(userId);
    const [config, lugares] = await this.leer(userId);
    return { ...config, lugares: lugares.map((l) => ({ ...l, etiqueta: etiquetaDeLugar(l) })) };
  }

  /** Reemplaza la cobertura entera en una transacción: lo que no viene deja de estar marcado. */
  async guardar(userId: string, config: ConfigCobertura, lugares: LugarRegla[]): Promise<CoberturaVista> {
    await this.exigirServicios(userId);
    const validada = validarCobertura(config, lugares);
    if (!validada.ok) throw new CoberturaInvalidaError(validada.problema);
    await this.prisma.$transaction([
      this.prisma.configuracionCobertura.upsert({
        where: { userId },
        create: { userId, ...validada.config },
        update: validada.config,
      }),
      this.prisma.lugarCobertura.deleteMany({ where: { userId } }),
      this.prisma.lugarCobertura.createMany({ data: validada.lugares.map((l) => ({ userId, ...l })) }),
    ]);
    return this.obtener(userId);
  }

  ubicaciones(texto: string): Ubicacion[] {
    return buscarUbicaciones(texto.slice(0, 80));
  }

  /** Si el asistente de esta cuenta tiene que ofrecer consultar_cobertura: marcó al menos un lugar. */
  async activoPara(userId: string): Promise<boolean> {
    return (await this.prisma.lugarCobertura.count({ where: { userId }, take: 1 })) > 0;
  }

  /** Nunca tira: si algo falla devuelve `error`, que el asistente deriva sin afirmar nada. */
  async resolver(userId: string, consulta: ConsultaCobertura): Promise<ResolucionCobertura> {
    try {
      const [config, lugares] = await this.leer(userId);
      return resolverCobertura(config, lugares, consulta);
    } catch (error) {
      this.logger.error(`No se pudo resolver la cobertura de la cuenta ${userId}: ${(error as Error).message}`);
      return resolucionCoberturaConError();
    }
  }

  private async leer(userId: string): Promise<[ConfigCobertura, LugarRegla[]]> {
    const [fila, filas] = await Promise.all([
      this.prisma.configuracionCobertura.findUnique({ where: { userId } }),
      this.prisma.lugarCobertura.findMany({ where: { userId }, orderBy: [{ createdAt: 'asc' }, { clave: 'asc' }] }),
    ]);
    const lugares = filas
      .filter(
        (f) =>
          (ESTADOS_COBERTURA as readonly string[]).includes(f.estado) && (NIVELES_COBERTURA as readonly string[]).includes(f.nivel),
      )
      .map((f) => ({
        nivel: f.nivel as NivelCobertura,
        provinciaId: f.provinciaId,
        localidadId: f.localidadId,
        cp: f.cp,
        estado: f.estado as EstadoCobertura,
      }));
    return [configDeFila(fila), lugares];
  }

  private async exigirServicios(userId: string): Promise<void> {
    const agent = await this.prisma.agent.findUnique({ where: { userId }, select: SELECT_ASISTENTES });
    if (!agent || !tieneAsistente(agent, 'ventas') || rubroDe(agent) !== 'servicios') {
      throw new ConflictException('La cobertura es para las cuentas que venden servicios.');
    }
  }
}
