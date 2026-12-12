import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { SubscriptionService } from '../../subscription/subscription.service.js';
import type { CanalesWhatsapp } from '../proveedor/canales.service.js';
import type { CloudProveedor } from './cloud.proveedor.js';
import { EnvioSeguimientos } from './envio-seguimientos.service.js';
import { ID_PLANTILLA_SEGUIMIENTO, PLANTILLAS_DE_TRATO, type VariablePropia } from './plantillas.rules.js';
import { PlantillasWhatsapp, type PlantillaParaEnviar } from './plantillas.service.js';

const REMOTE_JID = '5491122334455@s.whatsapp.net';
const CREADO = new Date('2026-12-10T18:00:00Z');
const PLANTILLA = PLANTILLAS_DE_TRATO.find(({ id }) => id === ID_PLANTILLA_SEGUIMIENTO)! as PlantillaParaEnviar;

type Fila = {
  id: string;
  userId: string;
  conversationId: string;
  estado: string;
  mensaje: string;
  createdAt: Date;
  programadoPara: Date;
  motivo?: string | null;
  idExternoHash?: string;
};

function crear() {
  const filas = new Map<string, Fila>([
    [
      'seg-1',
      {
        id: 'seg-1',
        userId: 'user-1',
        conversationId: 'conv-1',
        estado: 'programado',
        mensaje: '¿Pudiste pensar lo de la campera negra?',
        createdAt: CREADO,
        programadoPara: new Date('2026-12-12T13:00:00Z'),
      },
    ],
  ]);
  const coincide = (fila: Fila, where: Record<string, unknown>) =>
    Object.entries(where).every(([campo, valor]) => typeof valor === 'object' || fila[campo as keyof Fila] === valor);
  const prisma = {
    seguimientoVenta: {
      findMany: vi.fn(async ({ where }: { where: { programadoPara: { lte: Date } } }) =>
        [...filas.values()].filter((fila) => fila.estado === 'programado' && fila.programadoPara <= where.programadoPara.lte),
      ),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Partial<Fila> }) => {
        const elegidas = [...filas.values()].filter((fila) => coincide(fila, where));
        for (const fila of elegidas) Object.assign(fila, data);
        return { count: elegidas.length };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<Fila> }) => Object.assign(filas.get(where.id)!, data)),
      findUnique: vi.fn(async ({ where }: { where: Partial<Fila> }) =>
        [...filas.values()].find((fila) => fila.idExternoHash === where.idExternoHash) ?? null,
      ),
    },
    conversation: {
      findFirst: vi.fn().mockResolvedValue({ remoteJid: REMOTE_JID, nombreCliente: 'Juan Pérez', atencion: 'asistente', tratoCanceladoAt: null }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    venta: { count: vi.fn().mockResolvedValue(0) },
    message: {
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn().mockResolvedValue({}),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const canal = { proveedor: 'cloud', automatizacionPausada: false, generacion: 3, fallo: null };
  const canales = { estado: vi.fn(async () => canal), vigente: vi.fn().mockReturnValue(true) };
  const sesion = {
    userId: 'user-1',
    wabaId: '111',
    vigente: vi.fn().mockReturnValue(true),
    estadoPlantilla: vi.fn().mockResolvedValue('aprobada'),
    enviarConId: vi.fn().mockResolvedValue('wamid.1'),
  };
  const cloud = { sesionVinculada: vi.fn().mockReturnValue(sesion), escucharEstados: vi.fn() };
  const plantillas = new PlantillasWhatsapp(prisma as unknown as PrismaService, cloud as unknown as CloudProveedor);
  const paraSeguimiento = vi.spyOn(plantillas, 'paraSeguimiento').mockResolvedValue(PLANTILLA);
  vi.spyOn(plantillas, 'negocio').mockResolvedValue('Almacén Sur');
  vi.spyOn(plantillas, 'variables').mockResolvedValue(new Map<string, VariablePropia>());
  const suscripciones = { asistenteActivo: vi.fn().mockResolvedValue(true) };
  const servicio = new EnvioSeguimientos(
    prisma as unknown as PrismaService,
    canales as unknown as CanalesWhatsapp,
    cloud as unknown as CloudProveedor,
    plantillas,
    suscripciones as unknown as SubscriptionService,
  );
  return { servicio, filas, prisma, canal, sesion, paraSeguimiento, suscripciones };
}

const DESPUES = () => new Date('2026-12-12T13:01:00Z');

beforeEach(() => {
  for (const nivel of ['log', 'warn', 'error'] as const) vi.spyOn(Logger.prototype, nivel).mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('EnvioSeguimientos.barrer', () => {
  it('manda la plantilla con la frase, la guarda en el chat y vacía la frase de la fila', async () => {
    const { servicio, filas, sesion, prisma } = crear();
    await servicio.barrer(DESPUES);

    expect(sesion.enviarConId).toHaveBeenCalledOnce();
    const [destino, contenido] = sesion.enviarConId.mock.calls[0]!;
    expect(destino).toBe(REMOTE_JID);
    expect(JSON.stringify(contenido)).toContain('¿Pudiste pensar lo de la campera negra?');
    expect(JSON.stringify(contenido)).toContain('Juan');
    expect(filas.get('seg-1')).toMatchObject({ estado: 'aceptado', mensaje: '' });
    expect(prisma.message.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ clave: 'seguimiento:seg-1', role: 'assistant' }) }),
    );
  });

  it('no manda los que todavía no vencieron', async () => {
    const { servicio, sesion, filas } = crear();
    await servicio.barrer(() => new Date('2026-12-12T12:00:00Z'));
    expect(sesion.enviarConId).not.toHaveBeenCalled();
    expect(filas.get('seg-1')!.estado).toBe('programado');
  });

  it('no sale dos veces aunque se barra de nuevo', async () => {
    const { servicio, sesion } = crear();
    await servicio.barrer(DESPUES);
    await servicio.barrer(DESPUES);
    expect(sesion.enviarConId).toHaveBeenCalledOnce();
  });

  it('si compró mientras tanto, se cancela sin mandar', async () => {
    const { servicio, sesion, filas, prisma } = crear();
    prisma.venta.count.mockResolvedValue(1);
    await servicio.barrer(DESPUES);
    expect(sesion.enviarConId).not.toHaveBeenCalled();
    expect(filas.get('seg-1')).toMatchObject({ estado: 'cancelado', motivo: 'compro' });
  });

  it('si el cliente volvió a escribir, se cancela sin mandar', async () => {
    const { servicio, sesion, filas, prisma } = crear();
    prisma.message.count.mockResolvedValue(2);
    await servicio.barrer(DESPUES);
    expect(sesion.enviarConId).not.toHaveBeenCalled();
    expect(filas.get('seg-1')).toMatchObject({ estado: 'cancelado', motivo: 'volvio_a_escribir' });
  });

  it('si el chat lo atiende una persona, se cancela sin mandar', async () => {
    const { servicio, sesion, filas, prisma } = crear();
    prisma.conversation.findFirst.mockResolvedValue({ remoteJid: REMOTE_JID, nombreCliente: null, atencion: 'humana', tratoCanceladoAt: null });
    await servicio.barrer(DESPUES);
    expect(sesion.enviarConId).not.toHaveBeenCalled();
    expect(filas.get('seg-1')).toMatchObject({ estado: 'cancelado', motivo: 'atencion_humana' });
  });

  it('sin plantilla activa, con la cuenta pausada o vencida no sale', async () => {
    for (const preparar of [
      (c: ReturnType<typeof crear>) => c.paraSeguimiento.mockResolvedValue(null),
      (c: ReturnType<typeof crear>) => (c.canal.automatizacionPausada = true),
      (c: ReturnType<typeof crear>) => c.suscripciones.asistenteActivo.mockResolvedValue(false),
      (c: ReturnType<typeof crear>) => c.sesion.estadoPlantilla.mockResolvedValue('pausada'),
    ]) {
      const contexto = crear();
      preparar(contexto);
      await contexto.servicio.barrer(DESPUES);
      expect(contexto.sesion.enviarConId).not.toHaveBeenCalled();
      expect(contexto.filas.get('seg-1')).toMatchObject({ estado: 'no_enviado', mensaje: '' });
    }
  });

  it('si Meta no responde queda incierto y no se reintenta', async () => {
    const { servicio, sesion, filas } = crear();
    sesion.enviarConId.mockRejectedValue(new Error('timeout'));
    await servicio.barrer(DESPUES);
    await servicio.barrer(DESPUES);
    expect(sesion.enviarConId).toHaveBeenCalledOnce();
    expect(filas.get('seg-1')!.estado).toBe('incierto');
  });
});
