import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessage, HumanMessage, type BaseMessage } from '@langchain/core/messages';
import { END, MemorySaver, MessagesValue, START, StateGraph, StateSchema } from '@langchain/langgraph';
import { describe, expect, it, vi } from 'vitest';
import type { OpenRouterClient } from '../../agents/openrouter.client.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { TipoTicket } from '../../soporte/soporte.rules.js';
import { Cancelacion } from '../cancelacion.js';
import type { Equipo } from '../derivacion.rules.js';
import { PREFIJO_IMAGEN } from '../imagenes-del-cliente.js';
import { construirGrafoSoporte } from './grafo-soporte.factory.js';

const TIPO: TipoTicket = {
  id: 'fallas',
  nombre: 'Llegó con fallas',
  ambitos: ['productos'],
  casos: [{ dice: 'No enciende', responde: 'Cargalo una hora.' }],
  datos: ['pedido', 'foto'],
  otros: [],
  alCompletar: 'pasar',
};

const CHAT = { id: 'conv-1', userId: 'user-1', remoteJid: '5491122334455@s.whatsapp.net', resumen: null, nombreCliente: 'Ana', telefono: null };

const abrir = (args: Record<string, unknown> = {}, id = 'call-1') =>
  new AIMessage({
    content: '',
    tool_calls: [
      { id, name: 'abrir_ticket', args: { tipoId: 'fallas', resumen: 'No enciende', datos: [{ dato: 'Número de pedido', valor: '12' }], ...args } },
    ],
  });

function armar(respuestas: BaseMessage[], { tipos = [TIPO], abiertos = [] as unknown[], preguntas = [] as unknown[], asistentes = ['ventas', 'soporte'], vivas = [] as unknown[] } = {}) {
  const invoke = vi.fn();
  for (const respuesta of respuestas) invoke.mockResolvedValueOnce(respuesta);
  const bindTools = vi.fn((_herramientas: Array<{ name: string }>) => modelo);
  const modelo = { invoke, bindTools };
  const soporte = {
    tipos: vi.fn().mockResolvedValue(tipos),
    abiertosDe: vi.fn().mockResolvedValue(abiertos),
    abrir: vi.fn().mockResolvedValue({ id: 't-1', pasada: true }),
  };
  const notificaciones = { avisar: vi.fn().mockResolvedValue({}), consultaRecienteDe: vi.fn().mockResolvedValue(false) };
  const prisma = {
    agent: {
      findUnique: vi.fn().mockResolvedValue({ nombreBot: 'Nina', nombreTitular: 'Mates del Sur', allowedActions: [], mensajes: null, tipoAsistente: 'ventas', asistentes, user: {} }),
    },
    configuracionPreguntas: { findUnique: vi.fn().mockResolvedValue({ preguntas }) },
    conversation: { findUniqueOrThrow: vi.fn().mockResolvedValue(CHAT) },
    venta: { findMany: vi.fn().mockResolvedValue([]) },
    message: { create: vi.fn().mockResolvedValue({}), count: vi.fn().mockResolvedValue(1), findMany: vi.fn().mockResolvedValue([]) },
  };
  const suscripciones = {
    vivasDeConversacion: vi.fn().mockResolvedValue(vivas),
    cancelarDelCliente: vi.fn().mockResolvedValue({ nombreProducto: 'Internet 100 GB' }),
  };
  const registro = { tocarSoporte: vi.fn().mockResolvedValue(undefined) };
  const checkpointer = new MemorySaver();
  const grafo = construirGrafoSoporte({
    prisma: prisma as unknown as PrismaService,
    soporte,
    suscripciones,
    registro,
    notificaciones: notificaciones as never,
    openRouter: {} as OpenRouterClient,
    llm: modelo as unknown as BaseChatModel,
    checkpointer,
  });
  const decir = (mensajes: string[], extra: { esPropietario?: boolean; equipo?: Equipo; cancelacion?: Cancelacion } = {}) =>
    grafo.invoke(
      { messages: mensajes.map((texto) => new HumanMessage(texto)), ownerUserId: 'user-1', remoteJid: CHAT.remoteJid, esPropietario: false, ...extra },
      { configurable: { thread_id: 'conv-1' }, recursionLimit: 14 },
    );
  const sistema = (vuelta = 0) => String((invoke.mock.calls[vuelta][0] as BaseMessage[])[0].content);
  return { decir, invoke, registro, soporte, suscripciones, notificaciones, bindTools, checkpointer, sistema };
}

const FOTO = `${PREFIJO_IMAGEN}un mate rajado`;
const resultadoDeTool = (salida: { messages: BaseMessage[] }) => String(salida.messages.findLast((m) => m.getType() === 'tool')?.content);

describe('grafo de soporte', () => {
  it('le cuenta al modelo los casos comunes y qué pedir, como datos', async () => {
    const { decir, sistema, bindTools } = armar([new AIMessage('¿Probaste cargarlo una hora?')]);
    const salida = await decir(['no enciende']);
    expect(salida.messages.at(-1)?.content).toBe('¿Probaste cargarlo una hora?');
    expect(sistema()).toContain('[ticket fallas] "Llegó con fallas"');
    expect(sistema()).toContain('respondele: "Cargalo una hora."');
    expect(sistema()).toContain('"Número de pedido", "Foto del problema"');
    expect(bindTools.mock.calls[0][0].map((h) => h.name)).toEqual(['abrir_ticket', 'derivar_consulta']);
  });

  it('da de baja una suscripción del cliente sólo si la confirmó, y no ofrece la baja a quien no tiene', async () => {
    const vivas = [
      { id: 's-1', nombreProducto: 'Internet 100 GB', precioCentavos: 4_500_000, moneda: 'ARS', frecuencia: 'mensual', cobros: null, diasPrueba: null, estado: 'activa', linkPago: null, proximoCobroAt: null, _count: { ventas: 1 } },
    ];
    const baja = (args: Record<string, unknown>) => new AIMessage({ content: '', tool_calls: [{ id: 'c', name: 'cancelar_suscripcion', args }] });
    const sinConfirmar = armar([baja({ suscripcionId: 's-1', confirmada: false }), new AIMessage('¿Seguro?')], { vivas });
    expect(resultadoDeTool(await sinConfirmar.decir(['quiero darme de baja']))).toContain('Antes preguntale');
    expect(sinConfirmar.sistema()).toContain('[suscripcion s-1] "Internet 100 GB"');
    expect(sinConfirmar.suscripciones.cancelarDelCliente).not.toHaveBeenCalled();

    const ajena = armar([baja({ suscripcionId: 's-2', confirmada: true }), new AIMessage('.')], { vivas });
    await ajena.decir(['sí']);
    expect(ajena.suscripciones.cancelarDelCliente).not.toHaveBeenCalled();

    const hecha = armar([baja({ suscripcionId: 's-1', confirmada: true }), new AIMessage('Listo.')], { vivas });
    const cancelacion = new Cancelacion();
    const comprometer = vi.spyOn(cancelacion, 'comprometer');
    expect(resultadoDeTool(await hecha.decir(['sí'], { cancelacion }))).toContain('no le cobra más');
    expect(comprometer).toHaveBeenCalled();
    expect(hecha.suscripciones.cancelarDelCliente).toHaveBeenCalledWith('conv-1', 's-1');
  });

  it('registra el chat para Rendimiento, menos en la prueba del dueño', async () => {
    const cliente = armar([new AIMessage('Hola')]);
    await cliente.decir(['hola']);
    expect(cliente.registro.tocarSoporte).toHaveBeenCalledWith('user-1', 'conv-1');
    const prueba = armar([new AIMessage('Hola')]);
    await prueba.decir(['hola'], { esPropietario: true });
    expect(prueba.registro.tocarSoporte).not.toHaveBeenCalled();
  });

  it('sin foto no abre el ticket y dice qué falta', async () => {
    const { decir, soporte } = armar([abrir(), new AIMessage('¿Me mandás una foto?')]);
    const salida = await decir(['no enciende, pedido 12']);
    expect(soporte.abrir).not.toHaveBeenCalled();
    expect(resultadoDeTool(salida)).toContain('falta "Foto del problema"');
  });

  it('con todo, lo abre, avisa sin datos del cliente por email y compromete la vuelta', async () => {
    const { decir, soporte, notificaciones } = armar([abrir({ producto: 'Mate' }), new AIMessage('Listo.')]);
    const cancelacion = new Cancelacion();
    const comprometer = vi.spyOn(cancelacion, 'comprometer');
    await decir(['no enciende, pedido 12', FOTO], { cancelacion });
    expect(comprometer.mock.invocationCallOrder[0]).toBeLessThan(soporte.abrir.mock.invocationCallOrder[0]);
    expect(soporte.abrir).toHaveBeenCalledWith('user-1', {
      conversationId: 'conv-1',
      tipo: TIPO,
      resumen: 'No enciende',
      producto: 'Mate',
      datos: [
        { etiqueta: 'Número de pedido', valor: '12' },
        { etiqueta: 'Foto del problema', valor: 'La mandó por el chat. Se ve: un mate rajado' },
      ],
    });
    const [, aviso] = notificaciones.avisar.mock.calls[0] as [string, { tipo: string; cuerpoEmail: string }];
    expect(aviso.tipo).toBe('ticket_abierto');
    expect(aviso.cuerpoEmail).not.toContain('Ana');
    expect(aviso.cuerpoEmail).not.toContain('No enciende');
  });

  it('dos pedidos en la misma respuesta abren uno solo', async () => {
    const doble = new AIMessage({
      content: '',
      tool_calls: [...(abrir().tool_calls ?? []), ...(abrir({ otroProblema: true }, 'call-2').tool_calls ?? [])],
    });
    const { decir, soporte } = armar([doble, new AIMessage('Listo.')]);
    await decir(['pedido 12', FOTO]);
    expect(soporte.abrir).toHaveBeenCalledOnce();
  });

  it('no repite un ticket abierto del mismo tipo salvo que sea otro problema, ni inventa tipos', async () => {
    const abiertos = [{ id: 't-0', tipoId: 'fallas', tipoNombre: 'Llegó con fallas', resumen: 'Rajado', createdAt: new Date() }];
    const repetido = armar([abrir(), new AIMessage('Ya lo tienen.')], { abiertos });
    await repetido.decir(['pedido 12', FOTO]);
    expect(repetido.soporte.abrir).not.toHaveBeenCalled();

    const otro = armar([abrir({ otroProblema: true }), new AIMessage('Listo.')], { abiertos });
    await otro.decir(['pedido 12', FOTO]);
    expect(otro.soporte.abrir).toHaveBeenCalledOnce();

    const inventado = armar([abrir({ tipoId: 'garantia' }), new AIMessage('Mmm.')]);
    expect(resultadoDeTool(await inventado.decir(['pedido 12', FOTO]))).toContain('No existe el tipo de ticket');
  });

  it('en la prueba del dueño no guarda ni avisa', async () => {
    const { decir, soporte, notificaciones } = armar([abrir(), new AIMessage('Listo.')]);
    const salida = await decir(['pedido 12', FOTO], { esPropietario: true });
    expect(resultadoDeTool(salida)).toContain('Prueba');
    expect(soporte.abrir).not.toHaveBeenCalled();
    expect(notificaciones.avisar).not.toHaveBeenCalled();
  });

  it('sin tipos cargados sólo puede derivar', async () => {
    const { decir, bindTools } = armar([new AIMessage('Contame.')], { tipos: [] });
    await decir(['hola']);
    expect(bindTools.mock.calls[0][0].map((h) => h.name)).toEqual(['derivar_consulta']);
  });

  it('antepone el texto fijo del dueño cuando la charla acaba de llegar', async () => {
    const { decir } = armar([new AIMessage('¿Qué pasó?')]);
    const equipo: Equipo = {
      actual: 'soporte',
      listos: ['ventas', 'soporte'],
      filtro: { preguntaId: 'p', opcionId: 'o', pregunta: '¿En qué te ayudo?', opcion: 'Un problema' },
      reaccion: { textoFijo: 'Uh, lo vemos.', intencion: null, imagenId: null },
      sinResolver: [],
    };
    expect((await decir(['un problema'], { equipo })).messages.at(-1)?.content).toBe('Uh, lo vemos.\n\n¿Qué pasó?');
  });

  describe('preguntas de «Al empezar»', () => {
    const FILTRO = {
      id: 'p-inicio',
      texto: '¿Querés ver los planes, consultar la cobertura en tu barrio o pedir soporte?',
      tipo: 'opciones',
      momento: 'inicio',
      alcance: 'global',
      opciones: [
        { id: 'o-planes', texto: 'Ver planes de internet', reaccion: { respuesta: null, accion: { tipo: 'asistente', asistente: 'ventas' } } },
        { id: 'o-soporte', texto: 'Necesito soporte', reaccion: { respuesta: null, accion: { tipo: 'asistente', asistente: 'soporte' } } },
      ],
    };

    it('aunque sea el único listo (sin equipo), si el modelo no la hace se le pide de nuevo', async () => {
      const conPregunta = `Bien, ¿y vos? ${FILTRO.texto}`;
      const { decir, invoke, sistema } = armar([new AIMessage('Bien, ¿y vos? ¿En qué te puedo ayudar?'), new AIMessage(conPregunta), new AIMessage('Contame.')], {
        preguntas: [FILTRO],
      });
      const salida = await decir(['Hola como estas?']);
      expect(sistema()).toContain('(opciones: "Ver planes de internet" / "Necesito soporte")');
      expect(sistema(1)).toContain('El comercio quiere que esta pregunta se haga al empezar');
      expect(salida.messages.map((m) => m.content)).toEqual(['Hola como estas?', conPregunta]);

      // Ya hecha, no se repite ni queda la nota de la vuelta anterior.
      await decir(['Bien por suerte']);
      expect(invoke).toHaveBeenCalledTimes(3);
      expect(sistema(2)).not.toContain(FILTRO.texto);
    });

    it('si el modelo la hace, no se corrige; si insiste en no hacerla, sale igual', async () => {
      const bien = armar([new AIMessage(FILTRO.texto)], { preguntas: [FILTRO] });
      await bien.decir(['hola']);
      expect(bien.invoke).toHaveBeenCalledOnce();

      const insiste = armar([new AIMessage('¿Qué pasó?'), new AIMessage('¿Desde cuándo?')], { preguntas: [FILTRO] });
      expect((await insiste.decir(['no me anda internet'])).messages.at(-1)?.content).toBe('¿Desde cuándo?');
      expect(insiste.invoke).toHaveBeenCalledTimes(2);
    });

    it('no la hace con un ticket abierto, si la derivación ya la resolvió, si usó una herramienta ni sin la pantalla Preguntas', async () => {
      const equipo: Equipo = {
        actual: 'soporte',
        listos: ['ventas', 'soporte'],
        filtro: { preguntaId: 'p-inicio', opcionId: 'o-soporte', pregunta: FILTRO.texto, opcion: 'Necesito soporte' },
        reaccion: null,
        sinResolver: [],
      };
      const abiertos = [{ id: 't-0', tipoId: 'fallas', tipoNombre: 'Llegó con fallas', resumen: 'Rajado', createdAt: new Date() }];
      const conTicket = armar([new AIMessage('Hola')], { preguntas: [FILTRO], abiertos });
      await conTicket.decir(['hola']);
      const resuelta = armar([new AIMessage('Hola')], { preguntas: [FILTRO] });
      await resuelta.decir(['hola'], { equipo });
      const sinPantalla = armar([new AIMessage('Hola')], { preguntas: [FILTRO], asistentes: ['soporte'] });
      await sinPantalla.decir(['hola']);
      for (const caso of [conTicket, resuelta, sinPantalla]) expect(caso.invoke).toHaveBeenCalledOnce();

      const conHerramienta = armar([abrir(), new AIMessage('Listo.')], { preguntas: [FILTRO] });
      await conHerramienta.decir(['pedido 12', FOTO]);
      expect(conHerramienta.invoke).toHaveBeenCalledTimes(2);
    });
  });

  it('comparte el hilo con los otros grafos: cada uno ve lo que dijo el otro', async () => {
    const { decir, checkpointer } = armar([new AIMessage('Te ayudo con eso.'), new AIMessage('¿Sigue fallando?')]);
    const otro = new StateGraph(new StateSchema({ messages: MessagesValue }))
      .addNode('conversacion', () => ({ messages: [new AIMessage('Tenemos mates.')] }))
      .addEdge(START, 'conversacion')
      .addEdge('conversacion', END)
      .compile({ checkpointer });
    const hilo = { configurable: { thread_id: 'conv-1' } };

    await otro.invoke({ messages: [new HumanMessage('hola')] }, hilo);
    await decir(['se me rompió']);
    await otro.invoke({ messages: [new HumanMessage('¿y otro mate?')] }, hilo);
    const salida = await decir(['sigue roto']);

    const textos = salida.messages.map((m) => String(m.content));
    expect(textos).toHaveLength(8);
    expect(textos.filter((texto) => texto === 'Tenemos mates.')).toHaveLength(2);
    expect(textos.at(-1)).toBe('¿Sigue fallando?');
  });
});
