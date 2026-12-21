import { randomBytes } from 'node:crypto';
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { tipoAsistenteDe } from '../agents/agent-catalog.js';
import type { Env } from '../config/env.js';
import type { User } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  armarRedireccion,
  challengeValido,
  DIAS_REFRESCO,
  dominioDe,
  generarToken,
  hashToken,
  HORAS_CLIENTE_SIN_CONEXION,
  MAX_REDIRECT_URIS,
  MINUTOS_ACCESO,
  MINUTOS_CODIGO,
  MINUTOS_SOLICITUD,
  nombreDeCliente,
  parsearScopes,
  PREFIJO_ACCESO,
  PREFIJO_CLIENTE,
  PREFIJO_CODIGO,
  PREFIJO_REFRESCO,
  recursoValido,
  redirectUriValida,
  SCOPES,
  stateValido,
  sumarMinutos,
  verificarPkce,
} from './oauth.rules.js';

/** Error en el formato de RFC 6749 §5.2: lo que la app espera leer. */
export class ErrorOAuth extends Error {
  constructor(
    readonly codigo: string,
    readonly descripcion: string,
    readonly estado = 400,
  ) {
    super(descripcion);
  }
}

/**
 * Un problema del pedido de autorización. Con `redirectUri` la app ya quedó
 * identificada y el error vuelve a ella; sin él (cliente o dirección
 * desconocidos) no hay a quién devolverlo y se muestra en la web.
 */
export class ErrorAutorizacion extends Error {
  constructor(
    readonly codigo: string,
    readonly descripcion: string,
    readonly redirectUri?: string,
    readonly state?: string,
  ) {
    super(descripcion);
  }
}

export type RespuestaTokens = {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  scope: string;
};

export type AccesoVerificado = {
  conexionId: string;
  userId: string;
  clientId: string;
  /** El `client_name` que registró la app (lo pone ella: sirve para elegir cómo confirmar, no para autorizar). */
  nombreCliente: string;
  scopes: string[];
  expiraAt: Date;
};

export type DetalleSolicitud = { app: string; dominio: string; scopes: string[] };

export type ConexionPublica = {
  id: string;
  app: string;
  dominio: string | null;
  creadaAt: Date;
  ultimoUsoAt: Date | null;
};

const CADA_MS_LIMPIEZA = 60 * 60 * 1000;
/** No hace falta escribir el último uso en cada request. */
const MS_ENTRE_MARCAS_DE_USO = 5 * 60 * 1000;

/**
 * Servidor de autorización OAuth 2.1 para el MCP: registra apps, emite y
 * canjea códigos (PKCE S256), rota refrescos y verifica tokens de acceso.
 * Sólo el dueño de una cuenta de ventas puede aprobar una conexión.
 */
@Injectable()
export class OAuthService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OAuthService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.limpiar(), CADA_MS_LIMPIEZA);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** El emisor de los tokens: la URL pública de la API. */
  get emisor(): string {
    return this.config.get('API_PUBLIC_URL', { infer: true });
  }

  get urlMcp(): string {
    return `${this.emisor}/mcp`;
  }

  // ─── Registro dinámico (RFC 7591) ──────────────────────────────────────────

  async registrarCliente(cuerpo: Record<string, unknown>): Promise<Record<string, unknown>> {
    const uris = cuerpo.redirect_uris;
    if (!Array.isArray(uris) || uris.length === 0 || uris.length > MAX_REDIRECT_URIS || !uris.every(redirectUriValida)) {
      throw new ErrorOAuth('invalid_redirect_uri', 'Las direcciones de vuelta tienen que ser https (o http a localhost).');
    }
    const metodo = cuerpo.token_endpoint_auth_method;
    if (metodo !== undefined && metodo !== 'none') {
      throw new ErrorOAuth('invalid_client_metadata', 'Sólo se aceptan clientes públicos con PKCE.');
    }
    const grants = cuerpo.grant_types ?? ['authorization_code', 'refresh_token'];
    if (!Array.isArray(grants) || !grants.every((g) => g === 'authorization_code' || g === 'refresh_token')) {
      throw new ErrorOAuth('invalid_client_metadata', 'Tipo de grant no soportado.');
    }
    const tipos = cuerpo.response_types ?? ['code'];
    if (!Array.isArray(tipos) || !tipos.every((t) => t === 'code')) {
      throw new ErrorOAuth('invalid_client_metadata', 'Sólo se acepta response_type=code.');
    }

    const cliente = await this.prisma.clienteOAuth.create({
      data: {
        clientId: generarToken(PREFIJO_CLIENTE),
        nombre: nombreDeCliente(cuerpo.client_name),
        redirectUris: [...new Set(uris as string[])],
      },
    });
    return {
      client_id: cliente.clientId,
      client_id_issued_at: Math.floor(cliente.createdAt.getTime() / 1000),
      client_name: cliente.nombre,
      redirect_uris: cliente.redirectUris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: SCOPES.join(' '),
    };
  }

  // ─── Autorización ─────────────────────────────────────────────────────────

  /** Valida el pedido y lo deja esperando la aprobación del dueño. Devuelve el id. */
  async iniciarAutorizacion(q: Record<string, unknown>): Promise<string> {
    const cliente =
      typeof q.client_id === 'string' ? await this.prisma.clienteOAuth.findUnique({ where: { clientId: q.client_id } }) : null;
    if (!cliente) throw new ErrorAutorizacion('invalid_client', 'La app que pidió conectarse no está registrada.');

    // Sin redirect_uri explícito sólo vale si la app registró una única dirección.
    const redirectUri =
      q.redirect_uri === undefined && cliente.redirectUris.length === 1 ? cliente.redirectUris[0] : q.redirect_uri;
    if (typeof redirectUri !== 'string' || !cliente.redirectUris.includes(redirectUri)) {
      throw new ErrorAutorizacion('invalid_request', 'La dirección de vuelta no coincide con la que registró la app.');
    }

    const state = stateValido(q.state) ? (q.state as string | undefined) : undefined;
    const fallar = (codigo: string, descripcion: string): never => {
      throw new ErrorAutorizacion(codigo, descripcion, redirectUri, state);
    };
    if (!stateValido(q.state)) fallar('invalid_request', 'state demasiado largo.');
    if (q.response_type !== 'code') fallar('unsupported_response_type', 'Sólo se acepta response_type=code.');
    if (q.code_challenge_method !== 'S256' || !challengeValido(q.code_challenge)) {
      fallar('invalid_request', 'Falta PKCE con S256.');
    }
    const scopes = parsearScopes(q.scope);
    if (!scopes) fallar('invalid_scope', 'Permiso desconocido.');
    if (!recursoValido(q.resource, this.urlMcp)) fallar('invalid_target', 'El recurso pedido no es este servidor.');

    const solicitud = await this.prisma.solicitudOAuth.create({
      data: {
        // El id viaja en el link de aprobación: aleatorio de verdad, no un cuid adivinable.
        id: randomBytes(24).toString('base64url'),
        clienteId: cliente.id,
        redirectUri,
        codeChallenge: q.code_challenge as string,
        estado: state ?? null,
        scopes: scopes as string[],
        recurso: this.urlMcp,
        expiraAt: sumarMinutos(new Date(), MINUTOS_SOLICITUD),
      },
    });
    return solicitud.id;
  }

  /** Lo que muestra la pantalla de aprobación. */
  async detalleSolicitud(id: string): Promise<DetalleSolicitud> {
    const solicitud = await this.solicitudPendiente(id);
    return { app: solicitud.cliente.nombre, dominio: dominioDe(solicitud.redirectUri), scopes: solicitud.scopes };
  }

  /** El dueño aprueba: se emite el código y se devuelve la dirección de vuelta a la app. */
  async aprobar(user: User, esMiembro: boolean, id: string): Promise<string> {
    await this.exigirDuenoDeVentas(user, esMiembro);
    const solicitud = await this.solicitudPendiente(id);
    const codigo = generarToken(PREFIJO_CODIGO);
    const ahora = new Date();
    // Condicional: dos clics (o dos pestañas) no emiten dos códigos.
    const { count } = await this.prisma.solicitudOAuth.updateMany({
      where: { id, aprobadaAt: null, usadaAt: null, expiraAt: { gt: ahora } },
      data: { userId: user.id, codigoHash: hashToken(codigo), aprobadaAt: ahora, expiraAt: sumarMinutos(ahora, MINUTOS_CODIGO) },
    });
    if (count !== 1) throw new ErrorOAuth('invalid_request', 'Esta solicitud ya no está vigente.', 410);
    return armarRedireccion(solicitud.redirectUri, { code: codigo, state: solicitud.estado ?? undefined, iss: this.emisor });
  }

  async rechazar(id: string): Promise<string> {
    const solicitud = await this.solicitudPendiente(id);
    await this.prisma.solicitudOAuth.updateMany({ where: { id, usadaAt: null }, data: { usadaAt: new Date() } });
    return armarRedireccion(solicitud.redirectUri, {
      error: 'access_denied',
      error_description: 'El dueño de la cuenta no autorizó la conexión.',
      state: solicitud.estado ?? undefined,
      iss: this.emisor,
    });
  }

  // ─── Token ────────────────────────────────────────────────────────────────

  async token(cuerpo: Record<string, unknown>): Promise<RespuestaTokens> {
    if (cuerpo.grant_type === 'authorization_code') return this.canjearCodigo(cuerpo);
    if (cuerpo.grant_type === 'refresh_token') return this.refrescar(cuerpo);
    throw new ErrorOAuth('unsupported_grant_type', 'Tipo de grant no soportado.');
  }

  private async canjearCodigo(cuerpo: Record<string, unknown>): Promise<RespuestaTokens> {
    if (typeof cuerpo.code !== 'string') throw new ErrorOAuth('invalid_request', 'Falta el código.');
    const solicitud = await this.prisma.solicitudOAuth.findUnique({
      where: { codigoHash: hashToken(cuerpo.code) },
      include: { cliente: true },
    });
    const invalido = new ErrorOAuth('invalid_grant', 'El código no es válido o ya venció.');
    if (!solicitud?.userId || solicitud.usadaAt || solicitud.expiraAt <= new Date()) throw invalido;
    if (solicitud.cliente.clientId !== cuerpo.client_id) throw invalido;
    if (cuerpo.redirect_uri !== undefined && cuerpo.redirect_uri !== solicitud.redirectUri) throw invalido;
    if (!verificarPkce(cuerpo.code_verifier, solicitud.codeChallenge)) throw invalido;
    if (!recursoValido(cuerpo.resource, solicitud.recurso)) {
      throw new ErrorOAuth('invalid_target', 'El recurso pedido no es este servidor.');
    }

    const userId = solicitud.userId;
    return this.prisma.$transaction(async (tx) => {
      // Un código vale una sola vez, aunque lleguen dos canjes a la par.
      const { count } = await tx.solicitudOAuth.updateMany({
        where: { id: solicitud.id, usadaAt: null },
        data: { usadaAt: new Date() },
      });
      if (count !== 1) throw invalido;
      const conexion = await tx.conexionIA.create({
        data: { userId, clienteId: solicitud.clienteId, scopes: solicitud.scopes, recurso: solicitud.recurso },
      });
      return this.emitirTokens(tx, conexion.id, conexion.scopes);
    });
  }

  private async refrescar(cuerpo: Record<string, unknown>): Promise<RespuestaTokens> {
    if (typeof cuerpo.refresh_token !== 'string') throw new ErrorOAuth('invalid_request', 'Falta el refresh_token.');
    const token = await this.prisma.tokenConexionIA.findUnique({
      where: { tokenHash: hashToken(cuerpo.refresh_token) },
      include: { conexion: { include: { cliente: true } } },
    });
    const invalido = new ErrorOAuth('invalid_grant', 'El token de refresco no es válido.');
    if (token?.tipo !== 'refresco' || token.conexion.cliente.clientId !== cuerpo.client_id) throw invalido;
    if (token.conexion.revocadaAt || token.expiraAt <= new Date()) throw invalido;
    if (token.usadoAt) {
      // Reusar un refresco ya rotado es la señal de que se filtró: se corta la conexión entera.
      await this.revocarConexion(token.conexionId);
      this.logger.warn(`Reuso de un token de refresco: conexión ${token.conexionId} revocada.`);
      throw invalido;
    }
    if (!recursoValido(cuerpo.resource, token.conexion.recurso)) {
      throw new ErrorOAuth('invalid_target', 'El recurso pedido no es este servidor.');
    }

    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.tokenConexionIA.updateMany({
        where: { id: token.id, usadoAt: null },
        data: { usadoAt: new Date() },
      });
      if (count !== 1) throw invalido;
      return this.emitirTokens(tx, token.conexionId, token.conexion.scopes);
    });
  }

  private async emitirTokens(
    tx: Pick<PrismaService, 'tokenConexionIA'>,
    conexionId: string,
    scopes: string[],
  ): Promise<RespuestaTokens> {
    const ahora = new Date();
    const acceso = generarToken(PREFIJO_ACCESO);
    const refresco = generarToken(PREFIJO_REFRESCO);
    await tx.tokenConexionIA.createMany({
      data: [
        { conexionId, tipo: 'acceso', tokenHash: hashToken(acceso), expiraAt: sumarMinutos(ahora, MINUTOS_ACCESO) },
        {
          conexionId,
          tipo: 'refresco',
          tokenHash: hashToken(refresco),
          expiraAt: sumarMinutos(ahora, DIAS_REFRESCO * 24 * 60),
        },
      ],
    });
    return {
      access_token: acceso,
      token_type: 'Bearer',
      expires_in: MINUTOS_ACCESO * 60,
      refresh_token: refresco,
      scope: scopes.join(' '),
    };
  }

  // ─── Recurso: verificación de tokens ──────────────────────────────────────

  async verificarAcceso(token: string): Promise<AccesoVerificado | null> {
    if (!token.startsWith(`${PREFIJO_ACCESO}_`)) return null;
    const fila = await this.prisma.tokenConexionIA.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { conexion: { include: { cliente: true } } },
    });
    const ahora = new Date();
    if (fila?.tipo !== 'acceso' || fila.usadoAt || fila.expiraAt <= ahora) return null;
    const { conexion } = fila;
    if (conexion.revocadaAt || conexion.recurso !== this.urlMcp) return null;

    if (!conexion.ultimoUsoAt || ahora.getTime() - conexion.ultimoUsoAt.getTime() > MS_ENTRE_MARCAS_DE_USO) {
      await this.prisma.conexionIA.update({ where: { id: conexion.id }, data: { ultimoUsoAt: ahora } });
    }
    return {
      conexionId: conexion.id,
      userId: conexion.userId,
      clientId: conexion.cliente.clientId,
      nombreCliente: conexion.cliente.nombre,
      scopes: conexion.scopes,
      expiraAt: fila.expiraAt,
    };
  }

  /** ¿La cuenta sigue siendo de ventas? Si cambió, la conexión no sirve aunque el token sea válido. */
  async esCuentaDeVentas(userId: string): Promise<boolean> {
    const agent = await this.prisma.agent.findUnique({ where: { userId }, select: { tipoAsistente: true } });
    return agent !== null && tipoAsistenteDe(agent) === 'ventas';
  }

  // ─── Conexiones del dueño ─────────────────────────────────────────────────

  async listarConexiones(userId: string): Promise<ConexionPublica[]> {
    const conexiones = await this.prisma.conexionIA.findMany({
      where: { userId, revocadaAt: null },
      include: { cliente: true },
      orderBy: { createdAt: 'desc' },
    });
    return conexiones.map((c) => ({
      id: c.id,
      app: c.cliente.nombre,
      dominio: c.cliente.redirectUris[0] ? dominioDe(c.cliente.redirectUris[0]) : null,
      creadaAt: c.createdAt,
      ultimoUsoAt: c.ultimoUsoAt,
    }));
  }

  /** false si no es de este usuario o ya estaba cortada. */
  async desconectar(userId: string, id: string): Promise<boolean> {
    const conexion = await this.prisma.conexionIA.findFirst({ where: { id, userId, revocadaAt: null } });
    if (!conexion) return false;
    await this.revocarConexion(id);
    return true;
  }

  private async revocarConexion(id: string): Promise<void> {
    const ahora = new Date();
    await this.prisma.$transaction([
      this.prisma.conexionIA.update({ where: { id }, data: { revocadaAt: ahora } }),
      this.prisma.tokenConexionIA.updateMany({ where: { conexionId: id, usadoAt: null }, data: { usadoAt: ahora } }),
    ]);
  }

  // ─── Internos ─────────────────────────────────────────────────────────────

  private async solicitudPendiente(id: string) {
    const solicitud = await this.prisma.solicitudOAuth.findUnique({ where: { id }, include: { cliente: true } });
    if (!solicitud || solicitud.aprobadaAt || solicitud.usadaAt || solicitud.expiraAt <= new Date()) {
      throw new ErrorOAuth('invalid_request', 'Esta solicitud ya venció. Volvé a tocar Conectar en tu app de IA.', 410);
    }
    return solicitud;
  }

  private async exigirDuenoDeVentas(user: User, esMiembro: boolean): Promise<void> {
    if (esMiembro) {
      throw new ErrorOAuth('access_denied', 'Sólo el dueño de la cuenta puede conectar apps de IA.', 403);
    }
    if (!(await this.esCuentaDeVentas(user.id))) {
      throw new ErrorOAuth('access_denied', 'Las apps de IA se conectan sólo en cuentas con asistente de ventas.', 403);
    }
  }

  /** Borra lo vencido. Idempotente; corre cada hora. */
  async limpiar(): Promise<void> {
    try {
      const ahora = new Date();
      const haceUnDia = new Date(ahora.getTime() - 24 * 60 * 60 * 1000);
      await this.prisma.solicitudOAuth.deleteMany({ where: { expiraAt: { lt: sumarMinutos(ahora, -60) } } });
      await this.prisma.aprobacionMcp.deleteMany({ where: { expiraAt: { lt: sumarMinutos(ahora, -60) } } });
      await this.prisma.tokenConexionIA.deleteMany({ where: { expiraAt: { lt: haceUnDia } } });
      await this.prisma.tokenConexionIA.deleteMany({ where: { usadoAt: { lt: haceUnDia } } });
      await this.prisma.conexionIA.deleteMany({ where: { revocadaAt: { lt: sumarMinutos(ahora, -30 * 24 * 60) } } });
      await this.prisma.clienteOAuth.deleteMany({
        where: {
          createdAt: { lt: sumarMinutos(ahora, -HORAS_CLIENTE_SIN_CONEXION * 60) },
          conexiones: { none: {} },
          solicitudes: { none: {} },
        },
      });
    } catch (error) {
      this.logger.error(`Falló la limpieza de OAuth: ${(error as Error).name}`);
    }
  }
}
