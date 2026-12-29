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
import { AgentsService } from '../agents/agents.service.js';
import { AsistentesService } from '../agents/asistentes.service.js';
import { CondicionesPagoService } from '../comercio/condiciones-pago.service.js';
import { CuotasPromocionesService } from '../comercio/cuotas-promociones.service.js';
import { DescuentosService } from '../comercio/descuentos.service.js';
import type { EmbeddingsClient } from '../comercio/embeddings.client.js';
import { ImagenesService } from '../comercio/imagenes.service.js';
import { PromocionesService } from '../comercio/promociones.service.js';
import { AnunciosService } from '../comercio/anuncios.service.js';
import { PreguntasService } from '../comercio/preguntas.service.js';
import { RecomendacionesService } from '../comercio/recomendaciones.service.js';
import { EnviosService } from '../envios/envios.service.js';
import { IndexadorService } from '../comercio/indexador.service.js';
import { ProductosService } from '../comercio/productos.service.js';
import { SoporteService } from '../soporte/soporte.service.js';
import type { Env } from '../config/env.js';
import type { User } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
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

  it('sólo el dueño de una cuenta con Ventas o Soporte aprueba', async () => {
    const { challenge } = pkce();
    const solicitud = await autorizar(challenge);
    await expect(oauth.aprobar(deAgenda, false, solicitud)).rejects.toMatchObject({ estado: 403 });
    await expect(oauth.aprobar(dueno, true, solicitud)).rejects.toMatchObject({ estado: 403 });
    expect(await oauth.detalleSolicitud(solicitud)).toEqual({ app: 'Claude', dominio: 'claude.ai', scopes: ['catalogo'] });
  });

  it('con Soporte prendido alcanza para conectar, aunque no venda', async () => {
    expect(await oauth.asistentesConectables(deAgenda.id)).toBeNull();
    const asistentes = new AsistentesService(prisma);
    await asistentes.guardar(deAgenda.id, ['soporte', 'agenda'], null);
    expect(await oauth.asistentesConectables(deAgenda.id)).toEqual(['soporte', 'agenda']);
    await asistentes.guardar(deAgenda.id, ['agenda'], null);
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
      envios: new EnviosService(prisma),
      preguntas: new PreguntasService(prisma),
      recomendaciones: new RecomendacionesService(prisma, new PreguntasService(prisma)),
      // Cargar, asociar y borrar sólo usan la base: búsqueda y visión son para reconocer anuncios de chats.
      anuncios: new AnunciosService(prisma, {} as never, {} as never, {} as never),
      soporte: new SoporteService(prisma),
      asistentes: new AsistentesService(prisma),
      agentes: new AgentsService(prisma),
      descargarFoto: () => Promise.reject(new Error('sin red en los tests')),
    };
    const handler = createMcpHandler(() => construirServidor(deps, { ...acceso!, asistentes: ['ventas'] }));
    type Respuesta = {
      result?: { tools?: Array<{ name: string }>; content?: Array<{ text: string }>; isError?: boolean };
    };
    // Una app con el protocolo 2026-07-28: las herramientas de escritura cambian en una sola llamada.
    const llamar = async (cuerpo: { method: string; params: Record<string, unknown> } & Record<string, unknown>) => {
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

    // Soporte: arranca sin tipos y avisa; uno nuevo se suma y pedir el DNI se rechaza.
    let id = 10;
    const usar = async (name: string, args: Record<string, unknown>) =>
      (await llamar({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } })).result!;
    expect(JSON.parse((await usar('configurar_soporte', { prendido: true })).content![0].text)).toMatchObject({
      prendido: true,
      avisos: expect.arrayContaining([expect.stringContaining('crear_tipo_ticket')]),
    });
    const garantia = { nombre: 'Garantía', ambitos: ['productos'], otros_datos: ['Número de serie'] };
    expect((await usar('crear_tipo_ticket', garantia)).isError).toBeFalsy();
    expect((await usar('crear_tipo_ticket', { ...garantia, nombre: 'Otra', otros_datos: ['DNI'] })).isError).toBe(true);
    const visto = JSON.parse((await usar('ver_soporte', {})).content![0].text) as { tipos_de_ticket: Array<{ nombre: string }> };
    expect(visto.tipos_de_ticket.map((t) => t.nombre)).toEqual(['Garantía']);
    expect(await new SoporteService(prisma).tipos(deAgenda.id)).not.toContainEqual(expect.objectContaining({ nombre: 'Garantía' }));

    // El perfil y el saludo, sólo de la cuenta del token.
    const ajeno = await prisma.agent.findUnique({ where: { userId: deAgenda.id } });
    const perfil = JSON.parse((await usar('editar_perfil_comercial', { nombre_negocio: 'Mates del Sur', tiene_local: false, instagram: '@mates' })).content![0].text);
    expect(perfil).toMatchObject({ nombre_negocio: 'Mates del Sur', tiene_local: false, instagram: 'mates' });
    expect((await usar('editar_saludo', { texto: 'Hola {inventado}' })).isError).toBe(true);
    await usar('editar_saludo', { texto: 'Hola, soy {asistente}' });
    const agente = await prisma.agent.findUniqueOrThrow({ where: { userId: dueno.id } });
    expect(agente.systemPrompt).toContain('Mates del Sur');
    expect(agente.mensajes).toEqual({ saludo: { modo: 'propio', texto: 'Hola, soy {asistente}' } });
    expect(await prisma.agent.findUnique({ where: { userId: deAgenda.id } })).toEqual(ajeno);

    // Una tienda de productos no crea suscripciones; una de servicios, sólo con Mercado Pago conectado.
    const club = { codigo: 'CLUB', nombre: 'Club del mate', precio: 9000, suscripcion: { frecuencia: 'mensual' } };
    const deTienda = await usar('crear_producto', club);
    expect(deTienda.isError).toBe(true);
    expect(deTienda.content![0].text).toContain('servicios');
    await prisma.agent.update({ where: { userId: dueno.id }, data: { rubro: 'servicios' } });
    const sinCuenta = await usar('crear_producto', club);
    expect(sinCuenta.isError).toBe(true);
    expect(sinCuenta.content![0].text).toContain('Mercado Pago');

    // Otra cuenta no la ve.
    expect(await new DescuentosService(prisma).listar(deAgenda.id)).toEqual([]);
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
