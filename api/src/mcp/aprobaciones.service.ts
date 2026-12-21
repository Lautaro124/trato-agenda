import { createHash, randomBytes } from 'node:crypto';
import { ForbiddenException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { canonico, recortar, VIGENCIA_CONFIRMACION_MS } from './confirmacion.js';
import { ErrorParaIA } from './herramientas-comunes.js';

/** Aprobaciones esperando al dueño por conexión: frena a una app en un loop. */
export const MAX_PENDIENTES_POR_CONEXION = 20;

export type PedidoDeAprobacion = {
  userId: string;
  conexionId: string;
  herramienta: string;
  args: unknown;
  /** Lo que va a pasar, dicho para el dueño. Se arma sólo si hay que crear la aprobación. */
  mensaje: () => string | Promise<string>;
};

export type RevisionDeEnlace =
  | { estado: 'confirmada' }
  | { estado: 'rechazada' }
  | { estado: 'pendiente'; url: string; expiraAt: Date };

/** Lo que necesitan las herramientas: se reemplaza en los tests. */
export type Aprobaciones = { revisar(pedido: PedidoDeAprobacion): Promise<RevisionDeEnlace> };

export type EstadoAprobacion = 'pendiente' | 'aprobada' | 'rechazada' | 'usada' | 'vencida';

export type DetalleAprobacion = { app: string; mensaje: string; estado: EstadoAprobacion; expiraAt: Date };

/** La aprobación vale sólo para esta herramienta con estos argumentos. */
export function hashDeArgumentos(herramienta: string, args: unknown): string {
  return createHash('sha256').update(JSON.stringify([herramienta, canonico(args)])).digest('base64url');
}

export function estadoDe(
  fila: { aprobadaAt: Date | null; rechazadaAt: Date | null; usadaAt: Date | null; expiraAt: Date },
  ahora: Date = new Date(),
): EstadoAprobacion {
  if (fila.usadaAt) return 'usada';
  if (fila.rechazadaAt) return 'rechazada';
  if (fila.aprobadaAt) return fila.expiraAt > ahora ? 'aprobada' : 'vencida';
  return fila.expiraAt > ahora ? 'pendiente' : 'vencida';
}

/**
 * Confirmación por link para las apps que no pueden mostrar la nativa.
 *
 * 1. La herramienta pide permiso: se crea una aprobación atada a la cuenta, la
 *    conexión, la herramienta y el hash de los argumentos, y se devuelve el link.
 * 2. El dueño la abre en la web con su sesión (sólo el dueño de esa cuenta; un
 *    miembro o cualquier otro recibe 404/403) y la aprueba o la rechaza.
 * 3. La app reintenta con los mismos argumentos: la aprobación se consume una
 *    sola vez, en una escritura condicional, y recién ahí se hace el cambio.
 *
 * Nada de esto mira el nombre de la app: decide el dueño, autenticado en Trato.
 */
@Injectable()
export class AprobacionesService implements Aprobaciones {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async revisar(pedido: PedidoDeAprobacion): Promise<RevisionDeEnlace> {
    const { userId, conexionId, herramienta } = pedido;
    const argsHash = hashDeArgumentos(herramienta, pedido.args);
    const ahora = new Date();
    const deEstos = { userId, conexionId, herramienta, argsHash, usadaAt: null, expiraAt: { gt: ahora } };

    const aprobada = await this.prisma.aprobacionMcp.findFirst({
      where: { ...deEstos, aprobadaAt: { not: null }, rechazadaAt: null },
      orderBy: { createdAt: 'asc' },
    });
    if (aprobada && (await this.consumir(aprobada.id, ahora))) return { estado: 'confirmada' };

    const rechazada = await this.prisma.aprobacionMcp.findFirst({ where: { ...deEstos, rechazadaAt: { not: null } } });
    // Se informa una vez: el próximo intento vuelve a pedir permiso.
    if (rechazada && (await this.consumir(rechazada.id, ahora))) return { estado: 'rechazada' };

    const pendiente = await this.prisma.aprobacionMcp.findFirst({
      where: { ...deEstos, aprobadaAt: null, rechazadaAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (pendiente) return { estado: 'pendiente', url: this.url(pendiente.id), expiraAt: pendiente.expiraAt };

    const enEspera = await this.prisma.aprobacionMcp.count({
      where: { conexionId, aprobadaAt: null, rechazadaAt: null, usadaAt: null, expiraAt: { gt: ahora } },
    });
    if (enEspera >= MAX_PENDIENTES_POR_CONEXION) {
      throw new ErrorParaIA(
        'Hay demasiados cambios esperando la confirmación del usuario. Pedile que confirme o rechace los que ya tiene antes de pedir otros.',
      );
    }
    const creada = await this.prisma.aprobacionMcp.create({
      data: {
        id: randomBytes(24).toString('base64url'),
        userId,
        conexionId,
        herramienta,
        argsHash,
        mensaje: recortar(await pedido.mensaje()),
        expiraAt: new Date(ahora.getTime() + VIGENCIA_CONFIRMACION_MS),
      },
    });
    return { estado: 'pendiente', url: this.url(creada.id), expiraAt: creada.expiraAt };
  }

  // ─── Pantalla de confirmación (sesión de la web) ──────────────────────────

  async detalle(userId: string, esMiembro: boolean, id: string): Promise<DetalleAprobacion> {
    const fila = await this.propia(userId, esMiembro, id);
    return { app: fila.conexion.cliente.nombre, mensaje: fila.mensaje, estado: estadoDe(fila), expiraAt: fila.expiraAt };
  }

  async aprobar(userId: string, esMiembro: boolean, id: string): Promise<DetalleAprobacion> {
    return this.responder(userId, esMiembro, id, { aprobadaAt: new Date() });
  }

  async rechazar(userId: string, esMiembro: boolean, id: string): Promise<DetalleAprobacion> {
    return this.responder(userId, esMiembro, id, { rechazadaAt: new Date() });
  }

  private async responder(
    userId: string,
    esMiembro: boolean,
    id: string,
    data: { aprobadaAt: Date } | { rechazadaAt: Date },
  ): Promise<DetalleAprobacion> {
    await this.propia(userId, esMiembro, id);
    // Condicional: un segundo clic, otra pestaña o una conexión ya cortada no la cambian.
    const { count } = await this.prisma.aprobacionMcp.updateMany({
      where: {
        id,
        userId,
        aprobadaAt: null,
        rechazadaAt: null,
        usadaAt: null,
        expiraAt: { gt: new Date() },
        conexion: { revocadaAt: null },
      },
      data,
    });
    if (count !== 1) throw new GoneException('Este pedido ya no está vigente: pedile a la app que lo vuelva a intentar.');
    return this.detalle(userId, esMiembro, id);
  }

  /** Sólo el dueño de la cuenta; para cualquier otro, la aprobación no existe. */
  private async propia(userId: string, esMiembro: boolean, id: string) {
    if (esMiembro) throw new ForbiddenException('Sólo el dueño de la cuenta puede confirmar los cambios de una app de IA.');
    if (!/^[A-Za-z0-9_-]{32}$/.test(id)) throw new NotFoundException('No existe ese pedido de confirmación.');
    const fila = await this.prisma.aprobacionMcp.findFirst({
      where: { id, userId },
      include: { conexion: { include: { cliente: true } } },
    });
    if (!fila) throw new NotFoundException('No existe ese pedido de confirmación.');
    return fila;
  }

  private async consumir(id: string, ahora: Date): Promise<boolean> {
    const { count } = await this.prisma.aprobacionMcp.updateMany({ where: { id, usadaAt: null }, data: { usadaAt: ahora } });
    return count === 1;
  }

  private url(id: string): string {
    return `${this.config.get('FRONTEND_URL', { infer: true })}/confirmar/${id}`;
  }
}
