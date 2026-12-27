/**
 * Etiquetas manuales de chats contra Postgres real: nombres únicos sin
 * mayúsculas ni tildes, tope por cuenta, aislamiento por dueño y el
 * reemplazo de las etiquetas de un chat.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { VentasService } from '../comercio/ventas.service.js';
import type { RegistroPerformanceService } from '../performance/registro.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { WhatsappService } from '../whatsapp/whatsapp.service.js';
import { crearPrismaDePrueba, crearUsuarioDePrueba, hayBaseDePrueba } from '../../test/base-de-prueba.js';
import { ChatsService } from './chats.service.js';
import { MAX_ETIQUETAS } from './etiquetas.rules.js';
import { EtiquetasService } from './etiquetas.service.js';
import type { SuscripcionesClientesService } from '../comercio/suscripciones-clientes.service.js';
import type { SeguimientosService } from '../seguimientos/seguimientos.service.js';
import type { EnvioSeguimientos } from '../whatsapp/cloud/envio-seguimientos.service.js';
import type { EnviosPlantilla } from '../whatsapp/cloud/envios-plantilla.service.js';

describe.skipIf(!hayBaseDePrueba)('Etiquetas de chats (Postgres)', () => {
  let prisma: PrismaService;

  const chats = () =>
    new ChatsService(
      prisma,
      { telefonoDeLid: vi.fn().mockResolvedValue(null) } as unknown as WhatsappService,
      {} as VentasService,
      {} as RegistroPerformanceService,
      {} as EnviosPlantilla,
      {} as SeguimientosService,
      {} as EnvioSeguimientos,
      {} as SuscripcionesClientesService,
    );

  async function chatDe(userId: string, numero: string) {
    const conversation = await prisma.conversation.create({ data: { userId, remoteJid: `${numero}@s.whatsapp.net` } });
    await prisma.message.create({ data: { conversationId: conversation.id, role: 'user', content: { content: 'hola' } } });
    return conversation;
  }

  beforeAll(async () => {
    prisma = crearPrismaDePrueba();
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('crea, edita y no repite nombres (sin mayúsculas ni tildes)', async () => {
    const dueno = await crearUsuarioDePrueba(prisma);
    const service = new EtiquetasService(prisma);
    const envio = await service.crear(dueno.id, { nombre: '  Envío  ', descripcion: ' ', color: 'azul' });
    expect(envio).toMatchObject({ nombre: 'Envío', descripcion: null, color: 'azul', chats: 0 });

    await expect(service.crear(dueno.id, { nombre: 'envio', color: 'rojo' })).rejects.toThrow('Ya tenés una etiqueta con ese nombre.');
    const otra = await service.crear(dueno.id, { nombre: 'Mayorista', color: 'verde' });
    await expect(service.editar(dueno.id, otra.id, { nombre: 'ENVIO' })).rejects.toThrow('Ya tenés una etiqueta con ese nombre.');

    const editada = await service.editar(dueno.id, envio.id, { descripcion: 'Preguntó por envío', color: 'violeta' });
    expect(editada).toMatchObject({ nombre: 'Envío', descripcion: 'Preguntó por envío', color: 'violeta' });
  });

  it('tiene un tope por cuenta', async () => {
    const dueno = await crearUsuarioDePrueba(prisma);
    await prisma.etiquetaChat.createMany({
      data: Array.from({ length: MAX_ETIQUETAS }, (_, i) => ({ userId: dueno.id, nombre: `E${i}`, color: 'gris' })),
    });
    await expect(new EtiquetasService(prisma).crear(dueno.id, { nombre: 'Otra', color: 'gris' })).rejects.toThrow(
      `Podés tener hasta ${MAX_ETIQUETAS} etiquetas.`,
    );
  });

  it('etiqueta un chat, reemplaza las que tenía y se ve en la lista; nada de otra cuenta', async () => {
    const dueno = await crearUsuarioDePrueba(prisma);
    const otro = await crearUsuarioDePrueba(prisma);
    const etiquetas = new EtiquetasService(prisma);
    const a = await etiquetas.crear(dueno.id, { nombre: 'A', color: 'coral' });
    const b = await etiquetas.crear(dueno.id, { nombre: 'B', color: 'azul' });
    const ajena = await etiquetas.crear(otro.id, { nombre: 'Ajena', color: 'rojo' });
    const chat = await chatDe(dueno.id, '5491100000101');
    const service = chats();

    expect((await service.etiquetar(dueno.id, chat.id, { etiquetaIds: [b.id, a.id, a.id] })).etiquetas).toEqual([a.id, b.id]);
    expect((await service.etiquetar(dueno.id, chat.id, { etiquetaIds: [b.id] })).etiquetas).toEqual([b.id]);

    const lista = await service.listar(dueno.id);
    expect(lista.chats[0]!.etiquetas).toEqual([b.id]);
    expect(lista.etiquetas.map((etiqueta) => [etiqueta.nombre, etiqueta.chats])).toEqual([
      ['A', 0],
      ['B', 1],
    ]);

    await expect(service.etiquetar(dueno.id, chat.id, { etiquetaIds: [ajena.id] })).rejects.toThrow('Alguna etiqueta ya no existe');
    await expect(service.etiquetar(otro.id, chat.id, { etiquetaIds: [ajena.id] })).rejects.toThrow('No existe ese chat.');
    await expect(etiquetas.editar(otro.id, a.id, { color: 'rojo' })).rejects.toThrow('No existe esa etiqueta.');
    await expect(etiquetas.borrar(otro.id, a.id)).rejects.toThrow('No existe esa etiqueta.');

    // Borrar la etiqueta la saca del chat; el chat queda.
    await etiquetas.borrar(dueno.id, b.id);
    expect((await service.listar(dueno.id)).chats[0]!.etiquetas).toEqual([]);
  });

  it('las etiquetas de Trato arrancan con «Te espera» y el atajo, y se guardan limpias', async () => {
    const dueno = await crearUsuarioDePrueba(prisma);
    const etiquetas = new EtiquetasService(prisma);
    expect(await etiquetas.trato(dueno.id)).toEqual(['te_espera', 'atajo_convertidos']);
    expect(await etiquetas.guardarTrato(dueno.id, ['tema', 'etapas', 'tema'])).toEqual(['etapas', 'tema']);
    expect((await chats().listar(dueno.id)).etiquetasTrato).toEqual(['etapas', 'tema']);
    expect(await etiquetas.guardarTrato(dueno.id, [])).toEqual([]);
  });
});
