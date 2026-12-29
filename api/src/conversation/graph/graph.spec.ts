import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessage, HumanMessage, type BaseMessage } from '@langchain/core/messages';
import { MemorySaver } from '@langchain/langgraph';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { construirConfiguracion } from '../../agents/agent-template.js';
import type { GenerateAgentDto } from '../../agents/agents.types.js';
import type { OpenRouterClient } from '../../agents/openrouter.client.js';
import type { CalendarService, PeriodoOcupado } from '../../calendar/calendar.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { LIMITE_RECURSION, construirGrafo } from './graph.factory.js';
import { YA_TE_PRESENTASTE } from './saludo.js';
import { conMarcaDeLlegada, recibidoEn } from './ventana-historial.js';

/** Los tests trabajan en -03:00, la zona fija del proyecto. */
function hora(iso: string, dia = '2026-09-01'): string {
  return `${dia}T${iso}:00-03:00`;
}

const AGENT = {
  id: 'agent-1',
  userId: 'user-1',
  allowedActions: ['consultar_disponibilidad', 'crear_turno', 'reprogramar_turno', 'cancelar_turno'],
  systemPrompt: 'Sos Tati.',
  tipoTitular: 'negocio',
  nombreTitular: 'Tienda Centro',
  nombreBot: 'Tati',
  horaDesde: '09:00',
  horaHasta: '18:00',
  tiposEvento: [{ nombre: 'Corte de pelo', duracionMin: 30 }],
  user: { id: 'user-1', googleRefreshToken: 'cifrado' },
};

const CONVERSATION = {
  id: 'conv-1',
  userId: 'user-1',
  remoteJid: '54911@s.whatsapp.net',
  resumen: null,
  nombreCliente: null,
};

const TURNO = {
  id: 'turno-1',
  googleEventId: 'evento-abc',
  inicio: new Date(hora('10:00')),
  fin: new Date(hora('10:30')),
};

function crearPrisma(opciones: { turnoActivo?: typeof TURNO | null; local?: unknown; asistentes?: string[]; preguntas?: unknown[] } = {}) {
  return {
    agent: { findUnique: vi.fn().mockResolvedValue({ ...AGENT, local: opciones.local ?? null, asistentes: opciones.asistentes ?? [] }) },
    configuracionPreguntas: { findUnique: vi.fn().mockResolvedValue({ preguntas: opciones.preguntas ?? [] }) },
    conversation: {
      findUniqueOrThrow: vi.fn().mockResolvedValue(CONVERSATION),
      update: vi.fn().mockResolvedValue({ ...CONVERSATION, nombreCliente: 'Juan' }),
    },
    turno: {
      findFirst: vi.fn().mockResolvedValue(opciones.turnoActivo ?? null),
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'turno-nuevo', ...data })),
      update: vi.fn().mockImplementation(({ data }) => Promise.resolve({ ...TURNO, ...data })),
    },
    message: { create: vi.fn().mockResolvedValue({}), count: vi.fn().mockResolvedValue(1) },
  } as unknown as PrismaService;
}

function crearCalendar(ocupados: PeriodoOcupado[] = []) {
  return {
    freeBusy: vi.fn().mockResolvedValue(ocupados),
    crearEvento: vi.fn().mockResolvedValue('evento-nuevo'),
    cancelarEvento: vi.fn().mockResolvedValue(undefined),
    reprogramarEvento: vi.fn().mockResolvedValue(undefined),
    listarProximos: vi.fn().mockResolvedValue([]),
    listarTurnos: vi.fn().mockResolvedValue([]),
  } as unknown as CalendarService;
}

/** Modelo falso: devuelve las respuestas preparadas, una por vuelta. */
function crearModelo(respuestas: BaseMessage[]) {
  const invoke = vi.fn(async () => respuestas[Math.min(invoke.mock.calls.length - 1, respuestas.length - 1)]);
  const modelo = { invoke, bindTools: () => modelo };
  return modelo as unknown as BaseChatModel & { invoke: typeof invoke };
}

function llamada(name: string, args: Record<string, unknown>) {
  return new AIMessage({ content: '', tool_calls: [{ id: 'call-1', name, args }] });
}

/** Un solo AIMessage con varias tool calls, como cuando el modelo agenda dos turnos de una. */
function llamadas(...calls: { name: string; args: Record<string, unknown> }[]) {
  return new AIMessage({
    content: '',
    tool_calls: calls.map((call, indice) => ({ id: `call-${indice}`, name: call.name, args: call.args })),
  });
}

function correr(deps: {
  prisma: PrismaService;
  calendarService: CalendarService;
  llm: BaseChatModel;
}) {
  const grafo = construirGrafo({
    ...deps,
    openRouter: { chat: vi.fn() } as unknown as OpenRouterClient,
    checkpointer: new MemorySaver(),
  });
  return grafo.invoke(
    {
      messages: [new HumanMessage('hola, quiero un turno')],
      ownerUserId: 'user-1',
      remoteJid: CONVERSATION.remoteJid,
      esPropietario: false,
    },
    { configurable: { thread_id: CONVERSATION.id }, recursionLimit: LIMITE_RECURSION },
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(hora('08:00')));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('grafo conversacional', () => {
  it('sin tool calls responde el texto del modelo y espeja los mensajes', async () => {
    const prisma = crearPrisma();
    const calendarService = crearCalendar();
    const llm = crearModelo([new AIMessage('Hola, soy Tati.')]);

    const resultado = await correr({ prisma, calendarService, llm });

    expect(resultado.messages.at(-1)?.content).toBe('Hola, soy Tati.');
    expect(llm.invoke).toHaveBeenCalledTimes(1);
    // El humano y la respuesta del agente.
    expect(prisma.message.create).toHaveBeenCalledTimes(2);
  });

  it('hace la pregunta de «Al empezar» si la cuenta tiene varios asistentes, salvo que ya tenga un turno', async () => {
    const preguntas = [{ id: 'p1', texto: '¿Cómo nos conociste?', tipo: 'texto', momento: 'inicio', alcance: 'global' }];
    const asistentes = ['ventas', 'agenda'];
    const llm = crearModelo([new AIMessage('¿Qué día te queda bien?'), new AIMessage('Dale. ¿Cómo nos conociste?')]);
    const resultado = await correr({ prisma: crearPrisma({ asistentes, preguntas }), calendarService: crearCalendar(), llm });
    expect(resultado.messages.at(-1)?.content).toBe('Dale. ¿Cómo nos conociste?');
    expect(llm.invoke).toHaveBeenCalledTimes(2);

    const conTurno = crearModelo([new AIMessage('¿Lo cambiamos?')]);
    await correr({ prisma: crearPrisma({ asistentes, preguntas, turnoActivo: TURNO }), calendarService: crearCalendar(), llm: conTurno });
    expect(conTurno.invoke).toHaveBeenCalledTimes(1);
  });

  it('le pasa al modelo el system prompt con las reglas de agenda y el alcance', async () => {
    const prisma = crearPrisma();
    const calendarService = crearCalendar();
    const llm = crearModelo([new AIMessage('Hola, soy Tati.')]);

    await correr({ prisma, calendarService, llm });

    const [mensajes] = llm.invoke.mock.calls[0] as unknown as [BaseMessage[]];
    const sistema = String(mensajes[0].content);

    // El prompt generado del Agent va primero, y las reglas de código después.
    expect(sistema).toContain(AGENT.systemPrompt);
    expect(sistema).toContain('Reglas de la agenda de Tienda Centro');
    expect(sistema).toContain('existís sólo para la agenda de Tienda Centro');
    expect(sistema).toContain('Cualquier otro tema queda afuera');
    expect(sistema).toContain('mezclado con algo del turno');
  });

  it('se presenta sólo en el primer mensaje de la charla', async () => {
    const llm = crearModelo([new AIMessage('Hola, soy Tati. ¿Qué día te queda bien?')]);
    const grafo = construirGrafo({
      prisma: crearPrisma(),
      calendarService: crearCalendar(),
      llm,
      openRouter: { chat: vi.fn() } as unknown as OpenRouterClient,
      checkpointer: new MemorySaver(),
    });
    const config = { configurable: { thread_id: CONVERSATION.id }, recursionLimit: LIMITE_RECURSION };
    const entrada = (texto: string) => ({
      messages: [new HumanMessage(texto)],
      ownerUserId: 'user-1',
      remoteJid: CONVERSATION.remoteJid,
      esPropietario: false,
    });

    await grafo.invoke(entrada('hola'), config);
    await grafo.invoke(entrada('quiero un turno'), config);

    const sistemas = (llm.invoke.mock.calls as unknown as Array<[BaseMessage[]]>).map(([mensajes]) => String(mensajes[0].content));
    expect(sistemas[0]).not.toContain(YA_TE_PRESENTASTE);
    expect(sistemas[0]).toContain('Primera vez que te escribe este número');
    expect(sistemas[1]).toContain(YA_TE_PRESENTASTE);
    expect(sistemas[1]).not.toContain('Primera vez que te escribe este número');
  });

  it('lee la agenda una sola vez por mensaje entrante', async () => {
    const prisma = crearPrisma();
    const calendarService = crearCalendar();
    const llm = crearModelo([
      llamada('consultar_disponibilidad', { desde: hora('10:00'), hasta: hora('11:00') }),
      new AIMessage('Tengo libre a las 10.'),
    ]);

    await correr({ prisma, calendarService, llm });

    // La disponibilidad se resuelve contra el snapshot: sin lecturas extra.
    expect(calendarService.freeBusy).toHaveBeenCalledTimes(1);
    expect(llm.invoke).toHaveBeenCalledTimes(2);
  });

  it('agenda un turno válido y lo registra', async () => {
    const prisma = crearPrisma();
    const calendarService = crearCalendar();
    const llm = crearModelo([
      llamada('crear_turno', {
        nombreCliente: 'Juan',
        resumen: 'Corte',
        inicio: hora('10:00'),
        fin: hora('10:30'),
      }),
      new AIMessage('Listo Juan, te esperamos.'),
    ]);

    await correr({ prisma, calendarService, llm });

    expect(calendarService.crearEvento).toHaveBeenCalledWith(
      AGENT.user,
      expect.objectContaining({ resumen: 'Corte - Juan' }),
    );
    expect(prisma.turno.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ nombreCliente: 'Juan' }) }),
    );
    expect(prisma.conversation.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'conv-1' }, data: { nombreCliente: 'Juan' } }),
    );
    // El snapshot del mensaje, más la relectura del rango justo antes de escribir.
    expect(calendarService.freeBusy).toHaveBeenCalledTimes(2);
  });

  it('atiende en su casa: la dirección no está en el prompt, llega con el turno agendado', async () => {
    const local = { tieneLocal: true, lugar: 'casa', direccion: 'Güemes 4321', horarios: [], retiroEnLocal: false };
    const prisma = crearPrisma({ local });
    const calendarService = crearCalendar();
    const llm = crearModelo([
      llamada('crear_turno', { nombreCliente: 'Juan', resumen: 'Corte', inicio: hora('10:00'), fin: hora('10:30') }),
      new AIMessage('Listo Juan, te espero en Güemes 4321.'),
    ]);

    await correr({ prisma, calendarService, llm });

    const [primera, segunda] = llm.invoke.mock.calls as unknown as Array<[BaseMessage[]]>;
    const sistema = String(primera[0][0].content);
    expect(sistema).toContain('atiende en su casa');
    expect(sistema).not.toContain('Güemes 4321');
    const resultado = segunda[0].find((mensaje) => mensaje.getType() === 'tool');
    expect(String(resultado?.content)).toContain('Turno agendado para Juan');
    expect(String(resultado?.content)).toContain('en su casa, "Güemes 4321"');
  });

  it('rechaza un horario fuera de la franja sin tocar Google', async () => {
    const prisma = crearPrisma();
    const calendarService = crearCalendar();
    const llm = crearModelo([
      llamada('crear_turno', {
        nombreCliente: 'Juan',
        resumen: 'Corte',
        inicio: hora('20:00'),
        fin: hora('20:30'),
      }),
      new AIMessage('Ese horario no lo tengo, ¿te sirve a las 10?'),
    ]);

    const resultado = await correr({ prisma, calendarService, llm });

    expect(calendarService.crearEvento).not.toHaveBeenCalled();
    expect(prisma.turno.create).not.toHaveBeenCalled();
    const rechazo = resultado.messages.find((mensaje) => mensaje.getType() === 'tool');
    expect(rechazo?.content).toContain('fuera de la franja');
  });

  it('rechaza un sábado sin tocar Google y ofrece el lunes', async () => {
    const prisma = crearPrisma();
    const calendarService = crearCalendar();
    const llm = crearModelo([
      llamada('crear_turno', {
        nombreCliente: 'Juan',
        resumen: 'Corte',
        // 2026-09-05 es sábado.
        inicio: hora('10:00', '2026-09-05'),
        fin: hora('10:30', '2026-09-05'),
      }),
      new AIMessage('Los sábados no atiendo, ¿te viene bien el lunes?'),
    ]);

    const resultado = await correr({ prisma, calendarService, llm });

    expect(calendarService.crearEvento).not.toHaveBeenCalled();
    expect(prisma.turno.create).not.toHaveBeenCalled();
    // Sólo la lectura del snapshot: no hubo relectura previa a escribir.
    expect(calendarService.freeBusy).toHaveBeenCalledTimes(1);
    const rechazo = resultado.messages.find((mensaje) => mensaje.getType() === 'tool');
    expect(rechazo?.content).toContain('sólo de lunes a viernes');
    expect(rechazo?.content).toContain('lunes');
  });

  it('una consulta por un día entero devuelve el resumen corto, no la agenda completa', async () => {
    const prisma = crearPrisma();
    const calendarService = crearCalendar([
      { inicio: new Date(hora('11:00')), fin: new Date(hora('12:00')) },
    ]);
    const llm = crearModelo([
      llamada('consultar_disponibilidad', { desde: hora('00:00'), hasta: hora('23:59') }),
      new AIMessage('¿Preferís por la mañana o por la tarde?'),
    ]);

    const resultado = await correr({ prisma, calendarService, llm });

    const respuesta = resultado.messages.find((mensaje) => mensaje.getType() === 'tool');
    expect(respuesta?.content).toContain('mañana o por la tarde');
    expect(respuesta?.content).toContain('como mucho 3 horarios');
  });

  it('una consulta por media jornada se contesta con ese rango, no con el día entero', async () => {
    const prisma = crearPrisma();
    const calendarService = crearCalendar([
      { inicio: new Date(hora('11:00')), fin: new Date(hora('12:00')) },
    ]);
    const llm = crearModelo([
      // "¿Tenés algo el martes a la mañana?": no hay que volver a preguntarle
      // mañana o tarde, ni ofrecerle horarios de la tarde.
      llamada('consultar_disponibilidad', { desde: hora('09:00'), hasta: hora('13:00') }),
      new AIMessage('Tengo libre antes de las 11.'),
    ]);

    const resultado = await correr({ prisma, calendarService, llm });

    const respuesta = resultado.messages.find((mensaje) => mensaje.getType() === 'tool');
    expect(respuesta?.content).not.toContain('mañana o por la tarde');
    expect(respuesta?.content).toContain('Ocupado en ese rango');
  });

  it('rechaza un turno pegado a otro por el margen de 5 minutos', async () => {
    const prisma = crearPrisma();
    // Turno anterior de 09:30 a 10:00: a 3 minutos del nuevo, cae dentro del margen.
    const calendarService = crearCalendar([
      { inicio: new Date(hora('09:30')), fin: new Date(hora('10:00')) },
    ]);
    const llm = crearModelo([
      llamada('crear_turno', {
        nombreCliente: 'Juan',
        resumen: 'Corte',
        inicio: hora('10:03'),
        fin: hora('10:33'),
      }),
      new AIMessage('Ese horario está tomado.'),
    ]);

    const resultado = await correr({ prisma, calendarService, llm });

    expect(calendarService.crearEvento).not.toHaveBeenCalled();
    const rechazo = resultado.messages.find((mensaje) => mensaje.getType() === 'tool');
    expect(rechazo?.content).toContain('No se pudo agendar');
    // El rechazo tiene que acercarle el horario libre más cercano, no un "no" pelado.
    expect(rechazo?.content).toContain('Lo más cercano que tengo libre es');
    expect(rechazo?.content).toContain('10:05');
  });

  it('sin nombre del cliente no agenda y pide el nombre', async () => {
    const prisma = crearPrisma();
    const calendarService = crearCalendar();
    const llm = crearModelo([
      llamada('crear_turno', { nombreCliente: '  ', resumen: 'Corte', inicio: hora('10:00'), fin: hora('10:30') }),
      new AIMessage('¿A nombre de quién lo agendo?'),
    ]);

    const resultado = await correr({ prisma, calendarService, llm });

    expect(calendarService.crearEvento).not.toHaveBeenCalled();
    const rechazo = resultado.messages.find((mensaje) => mensaje.getType() === 'tool');
    expect(rechazo?.content).toContain('nombre');
  });

  it('reprogramar no choca contra el propio evento del turno', async () => {
    const prisma = crearPrisma({ turnoActivo: TURNO });
    const calendarService = crearCalendar([{ inicio: TURNO.inicio, fin: TURNO.fin }]);
    const llm = crearModelo([
      llamada('reprogramar_turno', { inicio: hora('10:10'), fin: hora('10:40') }),
      new AIMessage('Listo, lo moví.'),
    ]);

    await correr({ prisma, calendarService, llm });

    expect(calendarService.reprogramarEvento).toHaveBeenCalled();
    expect(prisma.turno.update).toHaveBeenCalled();
  });

  it('reprogramar sí choca contra un evento ajeno dentro del margen', async () => {
    const prisma = crearPrisma({ turnoActivo: TURNO });
    const calendarService = crearCalendar([
      { inicio: TURNO.inicio, fin: TURNO.fin },
      { inicio: new Date(hora('10:42')), fin: new Date(hora('11:00')) },
    ]);
    const llm = crearModelo([
      llamada('reprogramar_turno', { inicio: hora('10:10'), fin: hora('10:40') }),
      new AIMessage('Ese horario no me sirve.'),
    ]);

    const resultado = await correr({ prisma, calendarService, llm });

    expect(calendarService.reprogramarEvento).not.toHaveBeenCalled();
    const rechazo = resultado.messages.find((mensaje) => mensaje.getType() === 'tool');
    expect(rechazo?.content).toContain('No se pudo reprogramar');
  });

  it('no ejecuta una acción que el agente no tiene habilitada', async () => {
    const prisma = crearPrisma();
    const calendarService = crearCalendar();
    const llm = crearModelo([
      llamada('consultar_turno', {}),
      new AIMessage('No puedo consultarlo.'),
    ]);

    const resultado = await correr({ prisma, calendarService, llm });

    // La única lectura de turnos es la del snapshot: consultar_turno no corrió.
    expect(prisma.turno.findMany).toHaveBeenCalledTimes(1);
    const rechazo = resultado.messages.find((mensaje) => mensaje.getType() === 'tool');
    expect(rechazo?.content).toContain('no está habilitada');
  });

  it('dos crear_turno superpuestos en el mismo mensaje: sólo se agenda uno', async () => {
    const prisma = crearPrisma();
    const calendarService = crearCalendar();
    const llm = crearModelo([
      llamadas(
        { name: 'crear_turno', args: { nombreCliente: 'Juan', resumen: 'Corte', inicio: hora('10:00'), fin: hora('10:30') } },
        { name: 'crear_turno', args: { nombreCliente: 'Ana', resumen: 'Corte', inicio: hora('10:15'), fin: hora('10:45') } },
      ),
      new AIMessage('El de Ana no lo pude agendar.'),
    ]);

    const resultado = await correr({ prisma, calendarService, llm });

    expect(calendarService.crearEvento).toHaveBeenCalledTimes(1);
    const rechazo = resultado.messages.find(
      (mensaje) => mensaje.getType() === 'tool' && String(mensaje.content).includes('No se pudo agendar'),
    );
    expect(rechazo?.content).toContain('ocupado');
  });

  it('no escribe si el horario se ocupó entre el snapshot y la escritura', async () => {
    const prisma = crearPrisma();
    const calendarService = crearCalendar();
    (calendarService.freeBusy as ReturnType<typeof vi.fn>)
      // Snapshot del mensaje: libre.
      .mockResolvedValueOnce([])
      // Relectura previa a escribir: alguien lo tomó en el medio.
      .mockResolvedValue([{ inicio: new Date(hora('10:00')), fin: new Date(hora('10:30')) }]);
    const llm = crearModelo([
      llamada('crear_turno', {
        nombreCliente: 'Juan',
        resumen: 'Corte',
        inicio: hora('10:00'),
        fin: hora('10:30'),
      }),
      new AIMessage('Se ocupó recién, ¿te sirve más tarde?'),
    ]);

    const resultado = await correr({ prisma, calendarService, llm });

    expect(calendarService.crearEvento).not.toHaveBeenCalled();
    expect(prisma.turno.create).not.toHaveBeenCalled();
    const rechazo = resultado.messages.find((mensaje) => mensaje.getType() === 'tool');
    expect(rechazo?.content).toContain('se ocupó recién');
    expect(rechazo?.content).toContain('Lo más cercano que tengo libre es');
  });

  it('con la agenda de Google caída no agenda nada', async () => {
    const prisma = crearPrisma();
    const calendarService = crearCalendar();
    (calendarService.freeBusy as ReturnType<typeof vi.fn>).mockRejectedValue(
      new (await import('../../calendar/google-calendar.client.js')).CalendarUnavailableError('sin token'),
    );
    const llm = crearModelo([
      llamada('crear_turno', {
        nombreCliente: 'Juan',
        resumen: 'Corte',
        inicio: hora('10:00'),
        fin: hora('10:30'),
      }),
      new AIMessage('Perdón, estamos con un problema.'),
    ]);

    const resultado = await correr({ prisma, calendarService, llm });

    expect(calendarService.crearEvento).not.toHaveBeenCalled();
    const rechazo = resultado.messages.find((mensaje) => mensaje.getType() === 'tool');
    expect(rechazo?.content).toContain('No se pudo leer la agenda');
  });
});

describe('grafo conversacional con un Agent generado por la plantilla determinista', () => {
  // Mismos datos que el DTO de /contanos que originaría el fixture AGENT de
  // arriba, para probar que un Agent generado sin IA se integra igual: el
  // runtime no distingue de dónde salió systemPrompt/allowedActions.
  const dto: GenerateAgentDto = {
    tipoTitular: 'negocio',
    nombreTitular: 'Tienda Centro',
    tipoUso: 'comercio',
    tiposEvento: [{ nombre: 'Corte de pelo', duracionMin: 30 }],
    horaDesde: '09:00',
    horaHasta: '18:00',
    nombreBot: 'Tati',
  };
  const config = construirConfiguracion(dto);
  const AGENTE_PLANTILLA = { ...AGENT, systemPrompt: config.systemPrompt, allowedActions: config.allowedActions };

  function crearPrismaConAgentePlantilla() {
    const prisma = crearPrisma();
    (prisma.agent.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(AGENTE_PLANTILLA);
    return prisma;
  }

  it('el system prompt generado por la plantilla llega igual al modelo, junto con las reglas de código', async () => {
    const prisma = crearPrismaConAgentePlantilla();
    const calendarService = crearCalendar();
    const llm = crearModelo([new AIMessage('Hola, soy Tati.')]);

    await correr({ prisma, calendarService, llm });

    const [mensajes] = llm.invoke.mock.calls[0] as unknown as [BaseMessage[]];
    const sistema = String(mensajes[0].content);

    expect(sistema).toContain(config.systemPrompt);
    expect(sistema).toContain('Reglas de la agenda de Tienda Centro');
    expect(sistema).toContain('existís sólo para la agenda de Tienda Centro');
  });

  it('agenda un turno válido igual que con un Agent generado por IA', async () => {
    const prisma = crearPrismaConAgentePlantilla();
    const calendarService = crearCalendar();
    const llm = crearModelo([
      llamada('crear_turno', {
        nombreCliente: 'Juan',
        resumen: 'Corte',
        inicio: hora('10:00'),
        fin: hora('10:30'),
      }),
      new AIMessage('Listo Juan, te esperamos.'),
    ]);

    await correr({ prisma, calendarService, llm });

    expect(calendarService.crearEvento).toHaveBeenCalledWith(
      AGENT.user,
      expect.objectContaining({ resumen: 'Corte - Juan' }),
    );
    expect(prisma.turno.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ nombreCliente: 'Juan' }) }),
    );
  });

  it('bindea las 5 acciones del catálogo (todas habilitadas por la plantilla)', async () => {
    const prisma = crearPrismaConAgentePlantilla();
    const calendarService = crearCalendar();
    const llm = crearModelo([
      llamada('consultar_turno', {}),
      new AIMessage('No tenés turnos agendados.'),
    ]);

    const resultado = await correr({ prisma, calendarService, llm });

    // A diferencia del fixture AGENT (sin consultar_turno), acá sí está
    // habilitada: no debería rechazarse por falta de permiso.
    const rechazo = resultado.messages.find(
      (mensaje) => mensaje.getType() === 'tool' && String(mensaje.content).includes('no está habilitada'),
    );
    expect(rechazo).toBeUndefined();
  });
});

describe('ventana de historial que ve el modelo', () => {
  const DIA = 24 * 60 * 60_000;
  const config = { configurable: { thread_id: CONVERSATION.id }, recursionLimit: LIMITE_RECURSION };

  function grafoCon(llm: BaseChatModel, opciones: { prisma?: PrismaService; ventanaHistorialMs?: number } = {}) {
    return construirGrafo({
      prisma: opciones.prisma ?? crearPrisma(),
      calendarService: crearCalendar(),
      llm,
      openRouter: { chat: vi.fn() } as unknown as OpenRouterClient,
      checkpointer: new MemorySaver(),
      ventanaHistorialMs: opciones.ventanaHistorialMs,
    });
  }

  /** Un mensaje del cliente que llegó hace `haceMs`. */
  function humanoDeHace(texto: string, haceMs: number) {
    return conMarcaDeLlegada(new HumanMessage(texto), new Date(Date.now() - haceMs));
  }

  function entrada(messages: BaseMessage[]) {
    return { messages, ownerUserId: 'user-1', remoteJid: CONVERSATION.remoteJid, esPropietario: false };
  }

  function loQueVioElModelo(llm: { invoke: ReturnType<typeof vi.fn> }): BaseMessage[] {
    const [mensajes] = llm.invoke.mock.calls.at(-1) as unknown as [BaseMessage[]];
    return mensajes.slice(1);
  }

  it('un hilo que quedó cortado (tool call sin respuesta) no hace fallar los mensajes siguientes', async () => {
    const llm = crearModelo([new AIMessage('¿Qué día te queda bien?')]);

    await grafoCon(llm).invoke(
      entrada([
        humanoDeHace('quiero un turno', 60 * 60_000),
        new AIMessage({ content: '', tool_calls: [{ id: 'cortada', name: 'consultar_turno', args: {} }] }),
        new HumanMessage('¿hola?'),
      ]),
      config,
    );

    const vistos = loQueVioElModelo(llm);
    expect(vistos.map((mensaje) => mensaje.content)).toEqual(['quiero un turno', '¿hola?']);
    expect(vistos.some((mensaje) => ((mensaje as AIMessage).tool_calls ?? []).length > 0)).toBe(false);
  });

  it('lo que quedó fuera de la ventana no llega al modelo, y el resumen tampoco', async () => {
    const prisma = crearPrisma();
    (prisma.conversation.findUniqueOrThrow as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...CONVERSATION,
      resumen: 'Se cortó el pelo en agosto.',
      nombreCliente: 'Juan',
    });
    const llm = crearModelo([new AIMessage('¡Hola, Juan! ¿Qué día te queda bien?')]);

    await grafoCon(llm, { prisma }).invoke(
      entrada([humanoDeHace('turno para el lunes', 20 * DIA), new AIMessage('Listo, quedó el lunes.'), new HumanMessage('hola')]),
      config,
    );

    expect(loQueVioElModelo(llm).map((mensaje) => mensaje.content)).toEqual(['hola']);
    const [mensajes] = llm.invoke.mock.calls[0] as unknown as [BaseMessage[]];
    const sistema = String(mensajes[0].content);
    expect(sistema).not.toContain('Se cortó el pelo en agosto.');
    // El nombre se conserva: no se lo vuelve a preguntar.
    expect(sistema).toContain('Ya sabés que se llama Juan');
  });

  it('la ventana es configurable: con 2 horas, lo de hace 3 horas ya no se ve', async () => {
    const historial = () => [humanoDeHace('quiero un turno', 3 * 60 * 60_000), new AIMessage('¿Para qué día?'), new HumanMessage('el lunes')];

    const conDosHoras = crearModelo([new AIMessage('ok')]);
    await grafoCon(conDosHoras, { ventanaHistorialMs: 2 * 60 * 60_000 }).invoke(entrada(historial()), config);
    expect(loQueVioElModelo(conDosHoras)).toHaveLength(1);

    const porDefecto = crearModelo([new AIMessage('ok')]);
    await grafoCon(porDefecto).invoke(entrada(historial()), config);
    expect(loQueVioElModelo(porDefecto)).toHaveLength(3);
  });

  it('el mensaje que llega queda marcado con su hora en el checkpoint, y la marca no viaja como texto', async () => {
    const llm = crearModelo([new AIMessage('Hola, soy Tati.')]);
    const grafo = grafoCon(llm);

    await grafo.invoke(entrada([new HumanMessage('hola')]), config);

    const estado = await grafo.getState(config);
    const [humano] = estado.values.messages as BaseMessage[];
    expect(recibidoEn(humano)).toEqual(new Date(hora('08:00')));
    expect(humano.content).toBe('hola');
  });
});

