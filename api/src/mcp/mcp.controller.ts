import { Readable } from 'node:stream';
import type { ReadableStream as ReadableStreamWeb } from 'node:stream/web';
import { All, Controller, Logger, Req, Res, type OnModuleDestroy } from '@nestjs/common';
import { createMcpHandler, type AuthInfo, type McpHttpHandler } from '@modelcontextprotocol/server';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { AgentsService } from '../agents/agents.service.js';
import { AsistentesService } from '../agents/asistentes.service.js';
import { Limitador } from '../auth/limitador.js';
import { CondicionesPagoService } from '../comercio/condiciones-pago.service.js';
import { CuotasPromocionesService } from '../comercio/cuotas-promociones.service.js';
import { DescuentosService } from '../comercio/descuentos.service.js';
import { MAX_BYTES_SUBIDA } from '../comercio/imagenes.rules.js';
import { ImagenesService } from '../comercio/imagenes.service.js';
import { ProductosService } from '../comercio/productos.service.js';
import { PromocionesService } from '../comercio/promociones.service.js';
import { AnunciosService } from '../comercio/anuncios.service.js';
import { PreguntasService } from '../comercio/preguntas.service.js';
import { RecomendacionesService } from '../comercio/recomendaciones.service.js';
import { EnviosService } from '../envios/envios.service.js';
import { SoporteService } from '../soporte/soporte.service.js';
import type { Env } from '../config/env.js';
import { DescargaError, descargar, type CodigoDescarga } from '../importacion/fetch-seguro.js';
import { hostsDePrueba } from '../importacion/hosts-de-prueba.js';
import { construirServidor, type AccesoMcp, type DependenciasHerramientas } from './herramientas.js';
import { ErrorParaIA } from './herramientas-comunes.js';
import { OAuthService } from './oauth.service.js';

/** Por conexión: una IA en un loop no debería poder martillar la base. */
const limitePorConexion = new Limitador(120, 60 * 1000);
/** Antes de verificar el token, por IP: frena a quien prueba tokens al azar. */
const limitePorIp = new Limitador(300, 60 * 1000);

type DatosDeAcceso = AccesoMcp;

const TIPOS_FOTO = ['image/jpeg', 'image/png', 'image/webp'];
const TIMEOUT_FOTO_MS = 10_000;

/** Por qué no se pudo bajar una foto, dicho para la IA (nunca el contenido de la respuesta del sitio). */
const MOTIVOS_DESCARGA: Record<CodigoDescarga, string> = {
  url_invalida: 'El link de la foto no es válido: tiene que ser https y apuntar a un sitio público.',
  host_no_permitido: 'No se pueden bajar fotos de ese sitio (no es una dirección pública).',
  acceso_denegado: 'El sitio no dejó bajar la foto.',
  no_encontrada: 'La foto no está en ese link.',
  error_del_sitio: 'El sitio de la foto respondió con un error.',
  tipo_no_soportado: 'Ese link no es una foto JPEG, PNG o WebP.',
  demasiado_grande: 'La foto pesa más de 2 MB.',
  tiempo_agotado: 'El sitio de la foto tardó demasiado.',
  sin_conexion: 'No se pudo conectar con el sitio de la foto.',
};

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
    config: ConfigService<Env, true>,
    productos: ProductosService,
    imagenes: ImagenesService,
    descuentos: DescuentosService,
    cuotas: CuotasPromocionesService,
    promociones: PromocionesService,
    condiciones: CondicionesPagoService,
    envios: EnviosService,
    preguntas: PreguntasService,
    recomendaciones: RecomendacionesService,
    anuncios: AnunciosService,
    soporte: SoporteService,
    asistentes: AsistentesService,
    agentes: AgentsService,
  ) {
    const hosts = hostsDePrueba(config.get('IMPORTACION_HOSTS_DE_PRUEBA', { infer: true }) ?? '');
    const deps: DependenciasHerramientas = {
      productos,
      imagenes,
      descuentos,
      cuotas,
      promociones,
      condiciones,
      envios,
      preguntas,
      recomendaciones,
      anuncios,
      soporte,
      asistentes,
      agentes,
      descargarFoto: async (url) => {
        try {
          const descarga = await descargar(url, { maxBytes: MAX_BYTES_SUBIDA, tipos: TIPOS_FOTO, timeoutMs: TIMEOUT_FOTO_MS, hostsDePrueba: hosts });
          return descarga.cuerpo;
        } catch (error) {
          if (error instanceof DescargaError) throw new ErrorParaIA(MOTIVOS_DESCARGA[error.codigo]);
          throw error;
        }
      },
    };
    this.handler = createMcpHandler(
      ({ authInfo }) => {
        const datos = authInfo?.extra as DatosDeAcceso | undefined;
        // Sin acceso verificado el controlador ya cortó con 401: esto no debería pasar.
        if (!datos) throw new Error('MCP sin acceso verificado');
        return construirServidor(deps, datos);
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
    const asistentes = await this.oauth.asistentesConectables(acceso.userId);
    if (!asistentes) {
      res.status(403).json({ error: 'forbidden', error_description: 'La cuenta no tiene el asistente de Ventas ni el de Soporte.' });
      return;
    }

    const authInfo: AuthInfo = {
      token: token as string,
      clientId: acceso.clientId,
      scopes: acceso.scopes,
      expiresAt: Math.floor(acceso.expiraAt.getTime() / 1000),
      resource: new URL(this.oauth.urlMcp),
      extra: {
        userId: acceso.userId,
        conexionId: acceso.conexionId,
        scopes: acceso.scopes,
        asistentes,
      } satisfies DatosDeAcceso,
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
