import { Readable } from 'node:stream';
import type { ReadableStream as ReadableStreamWeb } from 'node:stream/web';
import { All, Controller, Logger, Req, Res, type OnModuleDestroy } from '@nestjs/common';
import { createMcpHandler, type AuthInfo, type McpHttpHandler } from '@modelcontextprotocol/server';
import type { Request, Response } from 'express';
import { Limitador } from '../auth/limitador.js';
import { ProductosService } from '../comercio/productos.service.js';
import { construirServidor } from './herramientas.js';
import { OAuthService } from './oauth.service.js';

/** Por conexión: una IA en un loop no debería poder martillar la base. */
const limitePorConexion = new Limitador(120, 60 * 1000);
/** Antes de verificar el token, por IP: frena a quien prueba tokens al azar. */
const limitePorIp = new Limitador(300, 60 * 1000);

type DatosDeAcceso = { userId: string; scopes: string[] };

function cabecerasWeb(req: Request): Headers {
  const cabeceras = new Headers();
  for (const [nombre, valor] of Object.entries(req.headers)) {
    if (valor === undefined) continue;
    cabeceras.set(nombre, Array.isArray(valor) ? valor.join(', ') : valor);
  }
  return cabeceras;
}

/**
 * El servidor MCP (Streamable HTTP, sin estado): ChatGPT y Claude llegan con
 * el token de acceso que emitió `OAuthService`. Nunca acepta la cookie de
 * sesión: sólo `Authorization: Bearer`.
 */
@Controller()
export class McpController implements OnModuleDestroy {
  private readonly logger = new Logger(McpController.name);
  private readonly handler: McpHttpHandler;

  constructor(
    private readonly oauth: OAuthService,
    productos: ProductosService,
  ) {
    this.handler = createMcpHandler(
      ({ authInfo }) => {
        const datos = authInfo?.extra as DatosDeAcceso | undefined;
        // Sin acceso verificado el controlador ya cortó con 401: esto no debería pasar.
        if (!datos) throw new Error('MCP sin acceso verificado');
        return construirServidor({ productos }, datos.userId, datos.scopes);
      },
      {
        // Sólo ids: ni el contenido de los pedidos ni los datos del catálogo van al log.
        onerror: (error) => this.logger.warn(`MCP: ${error.name}`),
        logger: {
          debug: () => {},
          info: () => {},
          warn: () => {},
          // Los mensajes del SDK pueden traer argumentos de las herramientas: sólo se registra que pasó.
          error: () => this.logger.error('MCP: error interno del servidor'),
        } as never,
      },
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.handler.close();
  }

  @All('mcp')
  async mcp(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!limitePorIp.permitir(req.ip ?? 'sin-ip')) {
      res.status(429).json({ error: 'too_many_requests' });
      return;
    }
    const metadatos = `${this.oauth.emisor}/.well-known/oauth-protected-resource/mcp`;
    const encabezado = req.headers.authorization ?? '';
    const token = /^Bearer (\S+)$/i.exec(encabezado)?.[1];
    const acceso = token ? await this.oauth.verificarAcceso(token) : null;
    if (!acceso) {
      const detalle = token ? ', error="invalid_token", error_description="El token no es válido o venció."' : '';
      res
        .status(401)
        .set('WWW-Authenticate', `Bearer resource_metadata="${metadatos}"${detalle}`)
        .json({ error: token ? 'invalid_token' : 'unauthorized' });
      return;
    }
    if (!limitePorConexion.permitir(acceso.conexionId)) {
      res.status(429).json({ error: 'too_many_requests' });
      return;
    }
    if (!(await this.oauth.esCuentaDeVentas(acceso.userId))) {
      res.status(403).json({ error: 'forbidden', error_description: 'La cuenta no tiene asistente de ventas.' });
      return;
    }

    const authInfo: AuthInfo = {
      token: token as string,
      clientId: acceso.clientId,
      scopes: acceso.scopes,
      expiresAt: Math.floor(acceso.expiraAt.getTime() / 1000),
      resource: new URL(this.oauth.urlMcp),
      extra: { userId: acceso.userId, scopes: acceso.scopes } satisfies DatosDeAcceso,
    };
    const peticion = new Request(`${this.oauth.emisor}${req.originalUrl}`, {
      method: req.method,
      headers: cabecerasWeb(req),
    });
    const respuesta = await this.handler.fetch(peticion, {
      authInfo,
      ...(req.method === 'POST' ? { parsedBody: req.body as unknown } : {}),
    });

    res.status(respuesta.status);
    respuesta.headers.forEach((valor, nombre) => res.setHeader(nombre, valor));
    if (!respuesta.body) {
      res.end();
      return;
    }
    const cuerpo = Readable.fromWeb(respuesta.body as ReadableStreamWeb<Uint8Array>);
    // Si la app corta la conexión (SSE), se suelta el stream del handler.
    res.on('close', () => cuerpo.destroy());
    cuerpo.pipe(res);
  }
}
