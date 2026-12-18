import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { CurrentMiembro, CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { Limitador } from '../auth/limitador.js';
import type { Env } from '../config/env.js';
import type { MiembroDeSesion } from '../equipo/permisos.js';
import type { User } from '../generated/prisma/client.js';
import { ErrorAutorizacion, ErrorOAuth, OAuthService, type DetalleSolicitud } from './oauth.service.js';
import { armarRedireccion, SCOPES } from './oauth.rules.js';

/** Registrar apps no necesita cuenta: se limita por IP para que no llenen la tabla. */
const limiteRegistro = new Limitador(20, 60 * 60 * 1000);
const limiteToken = new Limitador(60, 60 * 1000);
const limiteAutorizacion = new Limitador(30, 60 * 1000);

function responderError(res: Response, error: unknown): void {
  if (error instanceof ErrorOAuth) {
    res.status(error.estado).json({ error: error.codigo, error_description: error.descripcion });
    return;
  }
  throw error;
}

function cuerpoDe(body: unknown): Record<string, unknown> {
  return typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

/**
 * Servidor de autorización del MCP (OAuth 2.1, RFC 8414, 7591, 7636, 8707,
 * 9728). Las rutas para la app de IA no usan la cookie de sesión; las de la
 * pantalla de aprobación sí, y sólo las aprueba el dueño.
 */
@Controller()
export class OAuthController {
  constructor(
    private readonly oauth: OAuthService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** RFC 9728: el MCP dice qué servidor de autorización usar. */
  @Get(['.well-known/oauth-protected-resource', '.well-known/oauth-protected-resource/mcp'])
  recursoProtegido(): Record<string, unknown> {
    return {
      resource: this.oauth.urlMcp,
      authorization_servers: [this.oauth.emisor],
      scopes_supported: [...SCOPES],
      bearer_methods_supported: ['header'],
      resource_name: 'Trato',
    };
  }

  /** RFC 8414. */
  @Get(['.well-known/oauth-authorization-server', '.well-known/oauth-authorization-server/mcp'])
  metadatos(): Record<string, unknown> {
    const emisor = this.oauth.emisor;
    return {
      issuer: emisor,
      authorization_endpoint: `${emisor}/oauth/authorize`,
      token_endpoint: `${emisor}/oauth/token`,
      registration_endpoint: `${emisor}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: [...SCOPES],
      authorization_response_iss_parameter_supported: true,
      client_id_metadata_document_supported: false,
      service_documentation: `${this.config.get('FRONTEND_URL', { infer: true })}/ayuda`,
    };
  }

  @Post('oauth/register')
  @HttpCode(201)
  async registrar(@Req() req: Request, @Res() res: Response, @Body() body: unknown): Promise<void> {
    if (!limiteRegistro.permitir(req.ip ?? 'sin-ip')) {
      res.status(429).json({ error: 'too_many_requests', error_description: 'Demasiados registros. Probá más tarde.' });
      return;
    }
    try {
      res.status(201).set('Cache-Control', 'no-store').json(await this.oauth.registrarCliente(cuerpoDe(body)));
    } catch (error) {
      responderError(res, error);
    }
  }

  /**
   * La app manda al dueño acá. Si el pedido es válido, sigue en la web, donde
   * el dueño (con su sesión) aprueba o rechaza.
   */
  @Get('oauth/authorize')
  async autorizar(@Req() req: Request, @Res() res: Response, @Query() query: Record<string, unknown>): Promise<void> {
    const web = this.config.get('FRONTEND_URL', { infer: true });
    if (!limiteAutorizacion.permitir(req.ip ?? 'sin-ip')) {
      res.redirect(302, armarRedireccion(`${web}/conectar`, { error: 'limite' }));
      return;
    }
    try {
      const id = await this.oauth.iniciarAutorizacion(query);
      res.redirect(302, armarRedireccion(`${web}/conectar`, { solicitud: id }));
    } catch (error) {
      if (!(error instanceof ErrorAutorizacion)) throw error;
      if (error.redirectUri) {
        res.redirect(
          302,
          armarRedireccion(error.redirectUri, {
            error: error.codigo,
            error_description: error.descripcion,
            state: error.state,
            iss: this.oauth.emisor,
          }),
        );
        return;
      }
      res.redirect(302, armarRedireccion(`${web}/conectar`, { error: 'app' }));
    }
  }

  @Post('oauth/token')
  async token(@Req() req: Request, @Res() res: Response, @Body() body: unknown): Promise<void> {
    if (!limiteToken.permitir(req.ip ?? 'sin-ip')) {
      res.status(429).json({ error: 'too_many_requests', error_description: 'Demasiados pedidos. Probá más tarde.' });
      return;
    }
    res.set('Cache-Control', 'no-store').set('Pragma', 'no-cache');
    try {
      res.status(200).json(await this.oauth.token(cuerpoDe(body)));
    } catch (error) {
      responderError(res, error);
    }
  }

  // ─── Pantalla de aprobación (sesión de la web) ────────────────────────────

  @Get('oauth/solicitudes/:id')
  @UseGuards(JwtAuthGuard)
  async solicitud(@Param('id') id: string, @Res() res: Response): Promise<void> {
    try {
      const detalle: DetalleSolicitud = await this.oauth.detalleSolicitud(id);
      res.json(detalle);
    } catch (error) {
      responderError(res, error);
    }
  }

  @Post('oauth/solicitudes/:id/aprobar')
  @UseGuards(JwtAuthGuard)
  async aprobar(
    @CurrentUser() user: User,
    @CurrentMiembro() miembro: MiembroDeSesion | null,
    @Param('id') id: string,
    @Res() res: Response,
  ): Promise<void> {
    try {
      res.json({ redirect: await this.oauth.aprobar(user, miembro !== null, id) });
    } catch (error) {
      responderError(res, error);
    }
  }

  @Post('oauth/solicitudes/:id/rechazar')
  @UseGuards(JwtAuthGuard)
  async rechazar(@Param('id') id: string, @Res() res: Response): Promise<void> {
    try {
      res.json({ redirect: await this.oauth.rechazar(id) });
    } catch (error) {
      responderError(res, error);
    }
  }
}
