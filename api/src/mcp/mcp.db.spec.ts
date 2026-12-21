/**
 * El recorrido completo de una app de IA contra Postgres real: registro,
 * aprobación del dueño, canje del código con PKCE, herramientas del MCP y
 * rotación de tokens. Ver test/base-de-prueba.ts.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { CLIENT_CAPABILITIES_META_KEY, CLIENT_INFO_META_KEY, createMcpHandler, PROTOCOL_VERSION_META_KEY } from '@modelcontextprotocol/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearPrismaDePrueba, crearUsuarioDePrueba, hayBaseDePrueba } from '../../test/base-de-prueba.js';
import { CondicionesPagoService } from '../comercio/condiciones-pago.service.js';
import { CuotasPromocionesService } from '../comercio/cuotas-promociones.service.js';
import { DescuentosService } from '../comercio/descuentos.service.js';
import type { EmbeddingsClient } from '../comercio/embeddings.client.js';
import { ImagenesService } from '../comercio/imagenes.service.js';
import { PromocionesService } from '../comercio/promociones.service.js';
import { IndexadorService } from '../comercio/indexador.service.js';
import { ProductosService } from '../comercio/productos.service.js';
import type { Env } from '../config/env.js';
import type { User } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AprobacionesService } from './aprobaciones.service.js';
import { CLAVE_CONFIRMACION, Confirmaciones } from './confirmacion.js';
import { construirServidor, type DependenciasHerramientas } from './herramientas.js';
import { ErrorAutorizacion, ErrorOAuth, OAuthService } from './oauth.service.js';

const API = 'https://api.trato.test';
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const AGENTE = { descripcion: '.', tipoUso: 'otro', systemPrompt: '.', allowedActions: [], horaDesde: '00:00', horaHasta: '23:59' };

const embeddingsApagados = { configurado: false } as unknown as EmbeddingsClient;

function pkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

describe.skipIf(!hayBaseDePrueba)('MCP y OAuth (Postgres real)', () => {
  let prisma: PrismaService;
  let oauth: OAuthService;
  let productos: ProductosService;
  let dueno: User;
  let deAgenda: User;
  let clientId: string;
  let config: ConfigService<Env, true>;

  beforeAll(async () => {
    prisma = crearPrismaDePrueba();
    await prisma.$connect();
    config = {
      get: (clave: string) => ({ API_PUBLIC_URL: API, FRONTEND_URL: 'https://web.trato.test' })[clave] ?? '',
    } as unknown as ConfigService<Env, true>;
    oauth = new OAuthService(prisma, config);
    productos = new ProductosService(prisma, new IndexadorService(prisma, embeddingsApagados));
    dueno = await crearUsuarioDePrueba(prisma);
    deAgenda = await crearUsuarioDePrueba(prisma);
    await prisma.agent.create({ data: { ...AGENTE, userId: dueno.id, tipoAsistente: 'ventas' } });
    await prisma.agent.create({ data: { ...AGENTE, userId: deAgenda.id, tipoAsistente: 'agenda' } });
    const registro = await oauth.registrarCliente({ client_name: 'Claude', redirect_uris: [REDIRECT] });
    clientId = registro.client_id as string;
  });

  afterAll(async () => {
    await prisma.clienteOAuth.deleteMany({ where: { clientId } });
    await prisma.user.deleteMany({ where: { id: { in: [dueno.id, deAgenda.id] } } });
    await prisma.$disconnect();
  });

  async function autorizar(challenge: string): Promise<string> {
    return oauth.iniciarAutorizacion({
      client_id: clientId,
      redirect_uri: REDIRECT,
      response_type: 'code',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: 'xyz',
      resource: `${API}/mcp`,
    });
  }

  async function conectar(): Promise<{ access_token: string; refresh_token: string }> {
    const { verifier, challenge } = pkce();
    const solicitud = await autorizar(challenge);
    const vuelta = new URL(await oauth.aprobar(dueno, false, solicitud));
    return oauth.token({
      grant_type: 'authorization_code',
      code: vuelta.searchParams.get('code'),
      code_verifier: verifier,
      client_id: clientId,
      redirect_uri: REDIRECT,
      resource: `${API}/mcp`,
    });
  }

  it('rechaza registros con direcciones inseguras o con secreto', async () => {
    await expect(oauth.registrarCliente({ redirect_uris: ['http://evil.example/cb'] })).rejects.toBeInstanceOf(ErrorOAuth);
    await expect(
      oauth.registrarCliente({ redirect_uris: [REDIRECT], token_endpoint_auth_method: 'client_secret_basic' }),
    ).rejects.toBeInstanceOf(ErrorOAuth);
  });

  it('una dirección de vuelta no registrada no recibe el error (no hay a quién devolverlo)', async () => {
    const error = await oauth
      .iniciarAutorizacion({ client_id: clientId, redirect_uri: 'https://evil.example/cb', response_type: 'code' })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorAutorizacion);
    expect((error as ErrorAutorizacion).redirectUri).toBeUndefined();
  });

  it('sin PKCE el error vuelve a la app con su state', async () => {
    const error = await oauth
      .iniciarAutorizacion({ client_id: clientId, redirect_uri: REDIRECT, response_type: 'code', state: 'abc' })
      .catch((e: unknown) => e);
    expect((error as ErrorAutorizacion).redirectUri).toBe(REDIRECT);
    expect((error as ErrorAutorizacion).state).toBe('abc');
  });

  it('sólo el dueño de una cuenta de ventas aprueba', async () => {
    const { challenge } = pkce();
    const solicitud = await autorizar(challenge);
    await expect(oauth.aprobar(deAgenda, false, solicitud)).rejects.toMatchObject({ estado: 403 });
    await expect(oauth.aprobar(dueno, true, solicitud)).rejects.toMatchObject({ estado: 403 });
    expect(await oauth.detalleSolicitud(solicitud)).toEqual({ app: 'Claude', dominio: 'claude.ai', scopes: ['catalogo'] });
  });

  it('aprobar devuelve el código con state e iss, y vale una sola vez', async () => {
    const { verifier, challenge } = pkce();
    const solicitud = await autorizar(challenge);
    const vuelta = new URL(await oauth.aprobar(dueno, false, solicitud));
    expect(vuelta.searchParams.get('state')).toBe('xyz');
    expect(vuelta.searchParams.get('iss')).toBe(API);
    await expect(oauth.aprobar(dueno, false, solicitud)).rejects.toBeInstanceOf(ErrorOAuth);

    const canje = { grant_type: 'authorization_code', code: vuelta.searchParams.get('code'), client_id: clientId, redirect_uri: REDIRECT };
    await expect(oauth.token({ ...canje, code_verifier: pkce().verifier })).rejects.toMatchObject({ codigo: 'invalid_grant' });
    const tokens = await oauth.token({ ...canje, code_verifier: verifier });
    expect(tokens.token_type).toBe('Bearer');
    await expect(oauth.token({ ...canje, code_verifier: verifier })).rejects.toMatchObject({ codigo: 'invalid_grant' });
  });

  it('el token de acceso abre las herramientas del catálogo de esa cuenta', async () => {
    const tokens = await conectar();
    const acceso = await oauth.verificarAcceso(tokens.access_token);
    expect(acceso?.userId).toBe(dueno.id);
    expect(await oauth.verificarAcceso('trato_at_inventado')).toBeNull();

    const deps: DependenciasHerramientas = {
      productos,
      imagenes: new ImagenesService(prisma),
      descuentos: new DescuentosService(prisma),
      cuotas: new CuotasPromocionesService(prisma),
      promociones: new PromocionesService(prisma),
      condiciones: new CondicionesPagoService(prisma),
      confirmaciones: new Confirmaciones('ab'.repeat(32)),
      aprobaciones: new AprobacionesService(prisma, config),
      descargarFoto: () => Promise.reject(new Error('sin red en los tests')),
    };
    const handler = createMcpHandler(() => construirServidor(deps, acceso!));
    type Respuesta = {
      result?: { tools?: Array<{ name: string }>; content?: Array<{ text: string }>; isError?: boolean; requestState?: string };
    };
    // Una app con el protocolo 2026-07-28 que sabe pedir confirmación; `llamar` además la acepta, como el usuario.
    const enviar = async (cuerpo: { method: string; params: Record<string, unknown> } & Record<string, unknown>) => {
      const respuesta = await handler.fetch(
        new Request(`${API}/mcp`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            'mcp-protocol-version': '2026-07-28',
            'mcp-method': cuerpo.method,
            ...(typeof cuerpo.params.name === 'string' ? { 'mcp-name': cuerpo.params.name } : {}),
          },
          body: JSON.stringify({
            ...cuerpo,
            params: {
              ...cuerpo.params,
              _meta: {
                [PROTOCOL_VERSION_META_KEY]: '2026-07-28',
                [CLIENT_INFO_META_KEY]: { name: 'prueba', version: '1.0.0' },
                [CLIENT_CAPABILITIES_META_KEY]: { elicitation: {} },
              },
            },
          }),
        }),
      );
      const texto = await respuesta.text();
      const json = texto.startsWith('{') ? texto : (/^data: (.*)$/m.exec(texto)?.[1] ?? '{}');
      return JSON.parse(json) as Respuesta;
    };
    const llamar = async (cuerpo: { method: string; params: Record<string, unknown> } & Record<string, unknown>) => {
      const primera = await enviar(cuerpo);
      if (!primera.result?.requestState) return primera;
      return enviar({
        ...cuerpo,
        params: {
          ...cuerpo.params,
          inputResponses: { [CLAVE_CONFIRMACION]: { action: 'accept', content: { confirmar: true } } },
          requestState: primera.result.requestState,
        },
      });
    };

    const lista = await llamar({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
    expect(lista.result?.tools?.map((t) => t.name)).toEqual(
      expect.arrayContaining(['listar_productos', 'crear_producto', 'editar_producto', 'eliminar_producto']),
    );

    const creado = await llamar({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'crear_producto', arguments: { codigo: 'MCP-1', nombre: 'Taza de cerámica', precio: 4500.5, stock: 3 } },
    });
    const producto = JSON.parse(creado.result!.content![0].text) as { id: string; precio: number; stock: number };
    expect(producto).toMatchObject({ precio: 4500.5, stock: 3 });

    const editado = await llamar({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'editar_producto', arguments: { id: producto.id, stock: null, plazo_entrega_dias: 7 } },
    });
    expect(JSON.parse(editado.result!.content![0].text)).toMatchObject({ nombre: 'Taza de cerámica', a_demanda: true, plazo_entrega_dias: 7 });

    const repetido = await llamar({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'crear_producto', arguments: { codigo: 'MCP-1', nombre: 'Otra', precio: 1 } },
    });
    expect(repetido.result?.isError).toBe(true);
    expect(repetido.result?.content?.[0].text).toContain('MCP-1');

    // Otra cuenta no ve ni toca este producto.
    await expect(productos.obtener(deAgenda.id, producto.id)).rejects.toThrow();

    const borrado = await llamar({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'eliminar_producto', arguments: { id: producto.id } },
    });
    expect(JSON.parse(borrado.result!.content![0].text)).toMatchObject({ eliminado: true });

    const promo = await llamar({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: { name: 'crear_promocion', arguments: { nombre: 'Semana del mate', tipo: 'monto', valor: 500 } },
    });
    const creada = JSON.parse(promo.result!.content![0].text) as { id: string; valor: number; etiqueta: string };
    expect(creada).toMatchObject({ valor: 500, etiqueta: '$ 500 off' });
    const resumen = await llamar({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'ver_promociones', arguments: {} } });
    expect(JSON.parse(resumen.result!.content![0].text).promociones).toEqual([expect.objectContaining({ id: creada.id })]);
    // Otra cuenta no la ve.
    expect(await new DescuentosService(prisma).listar(deAgenda.id)).toEqual([]);
  });

  it('la confirmación por link: sólo el dueño la aprueba, una vez, y para esos argumentos', async () => {
    const tokens = await conectar();
    const acceso = (await oauth.verificarAcceso(tokens.access_token))!;
    const aprobaciones = new AprobacionesService(prisma, config);
    const producto = await productos.crear(dueno.id, { codigo: 'LINK-1', nombre: 'Mate de calabaza', precioCentavos: 1000, stock: 2 } as never);
    const pedido = {
      userId: dueno.id,
      conexionId: acceso.conexionId,
      herramienta: 'eliminar_producto',
      args: { id: producto.id },
      mensaje: () => '¿Dar de baja “Mate de calabaza”?',
    };

    const primera = await aprobaciones.revisar(pedido);
    expect(primera.estado).toBe('pendiente');
    const url = (primera as { url: string }).url;
    expect(url).toMatch(/^https:\/\/web\.trato\.test\/confirmar\/[A-Za-z0-9_-]{32}$/);
    const id = url.split('/').pop()!;
    // Pedirla de nuevo devuelve el mismo link, no otro.
    expect(await aprobaciones.revisar(pedido)).toMatchObject({ estado: 'pendiente', url });

    // Otra cuenta y los miembros no la ven ni la aprueban.
    await expect(aprobaciones.detalle(deAgenda.id, false, id)).rejects.toMatchObject({ status: 404 });
    await expect(aprobaciones.aprobar(dueno.id, true, id)).rejects.toMatchObject({ status: 403 });
    expect(await aprobaciones.detalle(dueno.id, false, id)).toMatchObject({ app: 'Claude', estado: 'pendiente' });

    expect(await aprobaciones.aprobar(dueno.id, false, id)).toMatchObject({ estado: 'aprobada' });
    await expect(aprobaciones.rechazar(dueno.id, false, id)).rejects.toMatchObject({ status: 410 });

    // Otros argumentos no la usan; los mismos, una sola vez.
    expect((await aprobaciones.revisar({ ...pedido, args: { id: 'otro' } })).estado).toBe('pendiente');
    expect(await aprobaciones.revisar(pedido)).toEqual({ estado: 'confirmada' });
    expect((await aprobaciones.revisar(pedido)).estado).toBe('pendiente');

    // Con la conexión cortada ya no se puede aprobar lo que quedó pendiente.
    const otra = (await aprobaciones.revisar({ ...pedido, herramienta: 'editar_producto' })) as { url: string };
    await oauth.desconectar(dueno.id, acceso.conexionId);
    await expect(aprobaciones.aprobar(dueno.id, false, otra.url.split('/').pop()!)).rejects.toMatchObject({ status: 410 });
  });

  it('el refresco rota y reusar uno viejo corta la conexión', async () => {
    const tokens = await conectar();
    const nuevos = await oauth.token({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: clientId });
    expect(nuevos.refresh_token).not.toBe(tokens.refresh_token);
    expect(await oauth.verificarAcceso(nuevos.access_token)).not.toBeNull();

    await expect(
      oauth.token({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: clientId }),
    ).rejects.toMatchObject({ codigo: 'invalid_grant' });
    expect(await oauth.verificarAcceso(nuevos.access_token)).toBeNull();
  });

  it('desconectar desde Configuración invalida los tokens', async () => {
    const tokens = await conectar();
    const [conexion] = await oauth.listarConexiones(dueno.id);
    expect(conexion).toMatchObject({ app: 'Claude', dominio: 'claude.ai' });
    expect(await oauth.desconectar(deAgenda.id, conexion.id)).toBe(false);
    expect(await oauth.desconectar(dueno.id, conexion.id)).toBe(true);
    expect(await oauth.verificarAcceso(tokens.access_token)).toBeNull();
  });
});
