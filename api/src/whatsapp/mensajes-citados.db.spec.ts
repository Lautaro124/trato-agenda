/**
 * Lo que se guarda de los mensajes enviados y cómo se busca la cita, contra
 * Postgres real: el aislamiento por comercio y chat es un filtro de la
 * consulta, y la huella única evita duplicados.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { crearPrismaDePrueba, crearUsuarioDePrueba, hayBaseDePrueba } from '../../test/base-de-prueba.js';
import { recordarMensajeEnviado, textoCitado } from './mensajes-citados.js';

describe.skipIf(!hayBaseDePrueba)('mensajes citados (Postgres real)', () => {
  let prisma: PrismaService;
  const CHAT = '5491122334455@s.whatsapp.net';

  beforeAll(async () => {
    prisma = crearPrismaDePrueba();
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('encuentra lo que se mandó a ese chat, y sólo ahí', async () => {
    const dueno = await crearUsuarioDePrueba(prisma);
    const otro = await crearUsuarioDePrueba(prisma);
    await prisma.conversation.create({ data: { userId: dueno.id, remoteJid: CHAT } });
    await prisma.conversation.create({ data: { userId: dueno.id, remoteJid: 'otro@s.whatsapp.net' } });
    await prisma.conversation.create({ data: { userId: otro.id, remoteJid: CHAT } });
    const id = `wamid.${dueno.id}`;

    await recordarMensajeEnviado(prisma, dueno.id, CHAT, id, 'Colador de malla fina · $ 6.900');
    // Una repetición del mismo id no duplica ni falla.
    await recordarMensajeEnviado(prisma, dueno.id, CHAT, id, 'Colador de malla fina · $ 6.900');

    expect(await textoCitado(prisma, dueno.id, CHAT, id)).toBe('Colador de malla fina · $ 6.900');
    expect(await textoCitado(prisma, dueno.id, 'otro@s.whatsapp.net', id)).toBeNull();
    expect(await textoCitado(prisma, otro.id, CHAT, id)).toBeNull();
    expect(await textoCitado(prisma, dueno.id, CHAT, 'wamid.otro')).toBeNull();
    // Sólo la huella: el id puede llevar el número del cliente.
    const filas = await prisma.mensajeEnviado.findMany({ where: { conversation: { userId: dueno.id } } });
    expect(filas).toHaveLength(1);
    expect(JSON.stringify(filas)).not.toContain(id);
  });

  it('sin conversación no guarda nada', async () => {
    const dueno = await crearUsuarioDePrueba(prisma);
    await recordarMensajeEnviado(prisma, dueno.id, CHAT, `wamid.nuevo.${dueno.id}`, 'Hola');
    expect(await prisma.mensajeEnviado.count({ where: { conversation: { userId: dueno.id } } })).toBe(0);
  });
});
