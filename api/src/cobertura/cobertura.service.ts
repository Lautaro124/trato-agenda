import { ConflictException, HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { SELECT_ASISTENTES, tieneAsistente } from '../agents/asistentes.rules.js';
import { rubroDe } from '../agents/rubro.rules.js';
import { buscarUbicaciones, provinciaPorIdOrNull, type Ubicacion } from '../envios/geo/catalogo.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ACCIONES_SIN_MARCAR,
  CABA,
  CONFIG_POR_DEFECTO,
  ESTADOS_COBERTURA,
  NIVELES_COBERTURA,
  busquedaDeDireccion,
  esDefinitiva,
  etiquetaDeLugar,
  resolucionCoberturaConError,
  resolverCobertura,
  separarLugarDeDireccion,
  validarCobertura,
  validarZonas,
  type AccionSinMarcar,
  type ConfigCobertura,
  type ConsultaCobertura,
  type EstadoCobertura,
  type LugarRegla,
  type NivelCobertura,
  type ResolucionCobertura,
  type ZonaCoberturaRegla,
} from './cobertura.rules.js';
import { GeorefDirecciones, type DireccionEncontrada } from './geo/georef-direcciones.js';
import { BARRIOS_GEO, dentroDeArgentina, distanciaMetros, type FormaZona, type Punto } from './geo/zonas.js';

export class CoberturaInvalidaError extends Error {}

export type LugarVista = LugarRegla & { etiqueta: string };
export type CoberturaVista = ConfigCobertura & { lugares: LugarVista[]; zonas: ZonaCoberturaRegla[] };
/** Lo que ve el panel de una dirección: el texto y el punto. */
export type DireccionDelPanel = Pick<DireccionEncontrada, 'nomenclatura' | 'punto'>;
export type BarrioMapa = { id: string; nombre: string; comuna: number; anillos: Punto[][] };

/** Lo que el dueño puede buscar por minuto para ubicar una base o una esquina. */
const BUSQUEDAS_POR_MINUTO = 30;


function configDeFila(fila: { sinMarcar: string; proximamenteDesde: string | null } | null): ConfigCobertura {
  if (!fila) return CONFIG_POR_DEFECTO;
  return {
    sinMarcar: (ACCIONES_SIN_MARCAR as readonly string[]).includes(fila.sinMarcar) ? (fila.sinMarcar as AccionSinMarcar) : 'derivar',
    proximamenteDesde: fila.proximamenteDesde,
  };
}

type FilaZona = {
  nombre: string;
  estado: string;
  tipo: string;
  puntos: Prisma.JsonValue;
  centroLon: number | null;
  centroLat: number | null;
  radioMetros: number | null;
  base: string | null;
};

/** Una fila que no se puede leer (un estado viejo, un JSON roto) no entra: nunca se inventa una forma. */
function zonaDeFila(f: FilaZona): ZonaCoberturaRegla | null {
  if (!(ESTADOS_COBERTURA as readonly string[]).includes(f.estado)) return null;
  const estado = f.estado as EstadoCobertura;
  let forma: FormaZona | null = null;
  if (f.tipo === 'radio' && f.centroLon !== null && f.centroLat !== null && f.radioMetros !== null) {
    forma = { tipo: 'radio', centro: [f.centroLon, f.centroLat], radioMetros: f.radioMetros };
  } else if (f.tipo === 'poligono' && Array.isArray(f.puntos)) {
    const puntos = f.puntos.filter(
      (p): p is [number, number] => Array.isArray(p) && p.length === 2 && typeof p[0] === 'number' && typeof p[1] === 'number',
    );
    if (puntos.length >= 3 && puntos.length === f.puntos.length) forma = { tipo: 'poligono', puntos };
  }
  return forma ? { nombre: f.nombre, estado, forma, base: f.base } : null;
}

function filaDeZona(userId: string, z: ZonaCoberturaRegla, orden: number): Prisma.ZonaCoberturaCreateManyInput {
  const comun = { userId, nombre: z.nombre, estado: z.estado, base: z.base, createdAt: new Date(Date.now() + orden) };
  if (z.forma.tipo === 'radio') {
    return {
      ...comun,
      tipo: 'radio',
      puntos: undefined,
      centroLon: z.forma.centro[0],
      centroLat: z.forma.centro[1],
      radioMetros: z.forma.radioMetros,
    };
  }
  return {
    ...comun,
    tipo: 'poligono',
    puntos: z.forma.puntos.map(([lon, lat]) => [lon, lat]) as Prisma.InputJsonValue,
    centroLon: null,
    centroLat: null,
    radioMetros: null,
  };
}

/**
 * Cobertura de una cuenta de servicios: dónde atiende, dónde va a atender y
 * dónde no llega. El panel guarda todo junto (los barrios del mapa, las zonas
 * dibujadas, los radios y los lugares buscados); el asistente la lee en cada
 * consulta, sin caché.
 */
@Injectable()
export class CoberturaService {
  private readonly logger = new Logger(CoberturaService.name);
  /** userId → momentos de sus búsquedas del último minuto. En memoria: la API tiene una sola réplica. */
  private readonly busquedas = new Map<string, number[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly georef: GeorefDirecciones,
  ) {}

  async obtener(userId: string): Promise<CoberturaVista> {
    await this.exigirServicios(userId);
    const [config, lugares, zonas] = await this.leer(userId);
    return { ...config, lugares: lugares.map((l) => ({ ...l, etiqueta: etiquetaDeLugar(l) })), zonas };
  }

  /** Reemplaza la cobertura entera en una transacción: lo que no viene deja de estar marcado. */
  async guardar(userId: string, config: ConfigCobertura, lugares: LugarRegla[], zonas: ZonaCoberturaRegla[]): Promise<CoberturaVista> {
    await this.exigirServicios(userId);
    const validada = validarCobertura(config, lugares);
    if (!validada.ok) throw new CoberturaInvalidaError(validada.problema);
    const validadas = validarZonas(zonas);
    if (!validadas.ok) throw new CoberturaInvalidaError(validadas.problema);
    await this.prisma.$transaction([
      this.prisma.configuracionCobertura.upsert({
        where: { userId },
        create: { userId, ...validada.config },
        update: validada.config,
      }),
      this.prisma.lugarCobertura.deleteMany({ where: { userId } }),
      this.prisma.lugarCobertura.createMany({ data: validada.lugares.map((l) => ({ userId, ...l })) }),
      this.prisma.zonaCobertura.deleteMany({ where: { userId } }),
      // createdAt escalonado: el orden del panel se conserva al releer.
      this.prisma.zonaCobertura.createMany({ data: validadas.zonas.map((z, i) => filaDeZona(userId, z, i)) }),
    ]);
    return this.obtener(userId);
  }

  ubicaciones(texto: string): Ubicacion[] {
    return buscarUbicaciones(texto.slice(0, 80));
  }

  /** Los contornos de los barrios para el mapa del panel. Son datos públicos y no cambian. */
  barrios(): BarrioMapa[] {
    return BARRIOS_GEO.map((b) => ({ id: b.id, nombre: b.nombre, comuna: b.comuna, anillos: b.anillos }));
  }

  /** Ubica la base de un radio o una esquina que escribió el dueño, en la provincia que eligió en el mapa. */
  async direcciones(userId: string, texto: string, provinciaId: string | null): Promise<DireccionDelPanel[]> {
    await this.exigirServicios(userId);
    if (provinciaId && !provinciaPorIdOrNull(provinciaId)) throw new CoberturaInvalidaError('Esa provincia no existe.');
    this.limitarBusquedas(userId);
    const geo = await this.georef.ubicar(texto, { provinciaId }, distanciaMetros);
    const delPanel = ({ nomenclatura, punto }: DireccionEncontrada): DireccionDelPanel => ({ nomenclatura, punto });
    if (geo.estado === 'encontrada') return [delPanel(geo.direccion)];
    if (geo.estado === 'ambigua') return geo.opciones.map(delPanel);
    if (geo.estado === 'error') throw new HttpException('No pudimos buscar la dirección. Probá de nuevo en un rato.', HttpStatus.BAD_GATEWAY);
    return [];
  }

  /** Si el asistente de esta cuenta tiene que ofrecer consultar_cobertura: marcó al menos un lugar o una zona. */
  async activoPara(userId: string): Promise<boolean> {
    const [lugares, zonas] = await Promise.all([
      this.prisma.lugarCobertura.count({ where: { userId }, take: 1 }),
      this.prisma.zonaCobertura.count({ where: { userId }, take: 1 }),
    ]);
    return lugares + zonas > 0;
  }

  /**
   * Nunca tira: si algo falla devuelve `error`, que el asistente deriva sin
   * afirmar nada. Si el cliente dio una dirección, la ubica Georef (en la
   * provincia del lugar que dijo, o en la de la cuenta) y manda donde cae:
   * una zona, el barrio de la Ciudad o la localidad del resto del país.
   */
  async resolver(userId: string, consultaDelCliente: ConsultaCobertura): Promise<ResolucionCobertura> {
    try {
      const [config, lugares, zonas] = await this.leer(userId);
      const consulta = separarLugarDeDireccion(consultaDelCliente);
      const sinPunto = resolverCobertura(config, lugares, consulta, zonas);
      const direccion = consulta.direccion?.trim();
      if (!direccion) return sinPunto;
      const busqueda = busquedaDeDireccion(consulta, sinPunto, lugares, zonas);
      const geo = await this.georef.ubicar(direccion, busqueda, distanciaMetros);
      const dondeBuscamos =
        busqueda.provinciaId === CABA ? 'la Ciudad' : (provinciaPorIdOrNull(busqueda.provinciaId)?.nombre ?? 'el país');
      switch (geo.estado) {
        case 'encontrada':
          if (!dentroDeArgentina(geo.direccion.punto)) return sinPunto;
          return resolverCobertura(config, lugares, consulta, zonas, geo.direccion.punto, geo.direccion);
        case 'ambigua':
          // Si el lugar que dijo ya alcanzaba, no hace falta elegir entre calles iguales.
          if (esDefinitiva(sinPunto)) return sinPunto;
          return {
            ...sinPunto,
            estado: 'ubicacion_incierta',
            faltante: null,
            candidatos: geo.opciones.map((o) => o.nomenclatura).filter(Boolean),
            detalle: `la dirección coincide con más de un lugar de ${dondeBuscamos}`,
            desde: null,
            siguienteAccion: 'confirmar_ubicacion',
          };
        case 'no_encontrada':
          if (esDefinitiva(sinPunto)) return sinPunto;
          return {
            ...sinPunto,
            estado: 'ubicacion_incierta',
            faltante: null,
            candidatos: [],
            detalle: `no encontramos esa dirección en ${dondeBuscamos}; pedile calle y altura con la localidad, o una esquina`,
            desde: null,
            siguienteAccion: 'confirmar_ubicacion',
          };
        case 'error':
          // Si el lugar ya alcanzaba se responde igual; si dependía de la dirección, no se adivina.
          return sinPunto.faltante === 'direccion' ? resolucionCoberturaConError() : sinPunto;
      }
    } catch (error) {
      this.logger.error(`No se pudo resolver la cobertura de la cuenta ${userId}: ${(error as Error).message}`);
      return resolucionCoberturaConError();
    }
  }

  private limitarBusquedas(userId: string): void {
    const ahora = Date.now();
    const recientes = (this.busquedas.get(userId) ?? []).filter((t) => ahora - t < 60_000);
    if (recientes.length >= BUSQUEDAS_POR_MINUTO) {
      throw new HttpException('Hiciste muchas búsquedas seguidas. Esperá un minuto.', HttpStatus.TOO_MANY_REQUESTS);
    }
    recientes.push(ahora);
    this.busquedas.set(userId, recientes);
    if (this.busquedas.size > 5_000) {
      for (const [id, tiempos] of this.busquedas) if (tiempos.every((t) => ahora - t >= 60_000)) this.busquedas.delete(id);
    }
  }

  private async leer(userId: string): Promise<[ConfigCobertura, LugarRegla[], ZonaCoberturaRegla[]]> {
    const [fila, filas, filasZonas] = await Promise.all([
      this.prisma.configuracionCobertura.findUnique({ where: { userId } }),
      this.prisma.lugarCobertura.findMany({ where: { userId }, orderBy: [{ createdAt: 'asc' }, { clave: 'asc' }] }),
      this.prisma.zonaCobertura.findMany({ where: { userId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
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
    const zonas = filasZonas.map(zonaDeFila).filter((z): z is ZonaCoberturaRegla => z !== null);
    return [configDeFila(fila), lugares, zonas];
  }

  private async exigirServicios(userId: string): Promise<void> {
    const agent = await this.prisma.agent.findUnique({ where: { userId }, select: SELECT_ASISTENTES });
    if (!agent || !tieneAsistente(agent, 'ventas') || rubroDe(agent) !== 'servicios') {
      throw new ConflictException('La cobertura es para las cuentas que venden servicios.');
    }
  }
}
