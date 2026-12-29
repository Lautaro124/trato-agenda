/**
 * Primer nodo del grafo, todo código: junta en una sola pasada lo que el resto
 * necesita — la fila `Agent`, la `Conversation`, el turno vigente y una única
 * lectura de Google Calendar — y arma el system prompt con la disponibilidad
 * ya resumida. Ese resumen es lo que evita que el modelo gaste vueltas (y
 * lecturas a Google) preguntando "¿está libre el martes?".
 */
import { bloqueAtencionHumana, ultimaAtencionHumana } from '../atencion-humana.js';
import { Logger } from '@nestjs/common';
import { agentePara } from '../../../agents/agente-para.js';
import { bloqueEquipo } from '../../derivacion.rules.js';
import { leerTiposEvento } from '../../../agents/agents.types.js';
import { detalleDeTipo } from '../../../agents/precio.js';
import type { CalendarService, PeriodoOcupado } from '../../../calendar/calendar.service.js';
import { CalendarUnavailableError } from '../../../calendar/google-calendar.client.js';
import type { Agent } from '../../../generated/prisma/client.js';
import type { PrismaService } from '../../../prisma/prisma.service.js';
import { MARGEN_MINIMO_MIN, MAX_OPCIONES_DIA, TIMEZONE, resumirDisponibilidad } from '../agenda-rules.js';
import { reglaDeMensajesPropios } from '../../../agents/mensajes.rules.js';
import { reglasDeNaturalidad } from '../naturalidad.js';
import { bloquePreguntasDeInicio, cargarPreguntasDeInicio } from '../preguntas-inicio.js';
import { bloqueDeSaludo, memoriaDelCliente, yaSePresento } from '../saludo.js';
import { bloqueLugar, tieneLugarCargado } from '../lugar.js';
import { prepararHistorial, VENTANA_POR_DEFECTO_MS } from '../ventana-historial.js';
import {
  anotadosPorClase,
  bloqueTurnosGrupales,
  clasesEnRango,
  ocupadosDeClases,
  tiposGrupales,
  type TurnosGrupales,
} from '../turnos-grupales.js';
import type { AgentConUser, ContextoTurno, EstadoConversacionUpdate, EstadoConversacionValue, SnapshotAgenda } from '../state.js';

/** Cuántos días hacia adelante se traen de Google en la única llamada a freeBusy. */
export const DIAS_VENTANA = 14;
/**
 * Cuántos días hábiles de esa ventana se le muestran al modelo (el resto se
 * consulta a demanda). Cinco es una semana laboral: alcanza para ofrecer y
 * mantiene el prompt corto, que también es latencia.
 */
const DIAS_RESUMEN = 5;

/**
 * Cuántos turnos del dueño entran en su prompt. Con la agenda llena, la ventana
 * de 14 días son cientos de líneas en cada mensaje: el resto lo contesta
 * `listar_turnos`, que existe justamente para las fechas que no entran acá.
 */
const MAX_TURNOS_EN_PROMPT = 12;

/** Duración por defecto de un hueco útil cuando el agente no tiene tipos de turno cargados. */
const DURACION_POR_DEFECTO_MIN = 30;

/**
 * El turno más corto que toma el agente: define qué hueco es útil. Vive acá y no
 * en agenda-rules.ts para que ese módulo siga sin depender de los DTOs con
 * decoradores de `agents.types` (sus tests corren sin reflect-metadata).
 */
export function duracionMinima(agent: Agent): number {
  const duraciones = leerTiposEvento(agent).map((tipo) => tipo.duracionMin);
  return duraciones.length > 0 ? Math.min(...duraciones) : DURACION_POR_DEFECTO_MIN;
}

/** Lo que hace falta de un turno del dueño para nombrarlo en su prompt. */
export type TurnoDelDueno = { inicio: Date; fin: Date; nombreCliente: string | null; tipo?: string | null };

export type DepsContexto = {
  prisma: PrismaService;
  calendarService: CalendarService;
  /** Hasta cuánto para atrás ve el modelo el historial (HISTORIAL_IA_VENTANA). Por defecto, 14 días. */
  ventanaHistorialMs?: number;
};

/**
 * Reglas no negociables, armadas desde la fila `Agent` y no desde el
 * systemPrompt generado: así sobreviven a cualquier regeneración del agente.
 * El nodo de validación las aplica igual aunque el modelo las ignore — esto es
 * para que no las intente violar y quede pidiendo perdón.
 */
export function reglasDeAgenda(agent: Agent): string {
  const tipos = leerTiposEvento(agent);
  const catalogo =
    tipos.length > 0
      ? tipos.map((tipo) => `${tipo.nombre} (${detalleDeTipo(tipo)})`).join(', ')
      : 'todavía no hay tipos de turno cargados';

  return (
    `Reglas de la agenda de ${agent.nombreTitular || 'este negocio'} (no las rompas):\n` +
    `- Te llamás ${agent.nombreBot} y atendés el WhatsApp de ${agent.nombreTitular || 'este negocio'}.\n` +
    `- Sólo se atiende de lunes a viernes: sábados y domingos no se agenda nada, aunque el cliente insista.\n` +
    `- Sólo se atiende de ${agent.horaDesde} a ${agent.horaHasta}. Nunca ofrezcas ni agendes nada fuera de esa franja.\n` +
    `- Tipos de turno con su duración y, si lo tienen, su precio: ${catalogo}. Calculá el fin sumándole la duración al inicio.\n` +
    `- Nunca superpongas turnos y dejá al menos ${MARGEN_MINIMO_MIN} minutos libres entre un turno y el siguiente.\n` +
    (tiposGrupales(tipos).length > 0
      ? `- Los turnos grupales (los que dicen "grupal de hasta N personas") sólo se dan en sus horarios fijos y ahí ` +
        `se anotan varias personas hasta llenar la capacidad: no se agendan en otro horario ni se ofrece una clase ` +
        `completa. Para anotar a alguien usá crear_turno con ese tipo y el inicio exacto de la clase.\n`
      : '') +
    `- Antes de agendar, preguntá siempre a nombre de quién es el turno, salvo que ya te lo hayan dicho.\n` +
    `- No pidas confirmación: cuando ya tenés día, horario libre, tipo de turno y nombre, llamá crear_turno en ese ` +
    `mismo mensaje y avisá que quedó agendado. Lo mismo si pide moverlo (reprogramar_turno) o cancelarlo ` +
    `(cancelar_turno): hacelo y avisá. Nunca termines con "¿te lo confirmo?" ni esperes un "sí".`
  );
}

/**
 * Alcance temático, también armado desde la fila `Agent`. Sin esto el modelo
 * base contesta cualquier cosa que le pregunten —qué es un átomo, una receta,
 * una opinión— con tal de ser servicial, y el agente deja de parecer el
 * asistente de un negocio. Igual que las reglas de agenda, vive acá y no en el
 * systemPrompt generado para que aplique también a los agentes ya creados.
 */
export function reglasDeAlcance(agent: Agent, esPropietario: boolean): string {
  const titular = agent.nombreTitular || 'este negocio';
  // Con el lugar cargado (LAU-17) la dirección deja de ser un dato que no sabe: la da el bloque del lugar.
  const conLugar = tieneLugarCargado(agent);
  const desconocidos = conLugar ? 'otros precios, formas de pago' : 'otros precios, dirección, formas de pago';
  const datosDesconocidos = esPropietario
    ? `- Lo que no esté en estas reglas (${desconocidos}) no lo sabés: decile que vos sólo manejás la agenda.`
    : `- Los datos de ${titular} que no estén en estas reglas —${desconocidos}, obras sociales, promociones— no los sabés: nunca los inventes, decile que eso lo consulte directamente con ${titular}.`;
  const conocidos = `la franja horaria de atención, los tipos de turno con su duración y precio, ${conLugar ? 'dónde se atiende, ' : ''}y quién atiende`;
  const precios = `- Si un tipo de turno tiene precio en estas reglas, lo podés informar tal cual figura. Si no lo tiene, no lo sabés: derivá la consulta a ${titular}. Nunca inventes, redondees ni calcules descuentos, señas o totales.\n`;

  return (
    `Alcance (esto está por encima de todo lo anterior): existís sólo para la agenda de ${titular}.\n` +
    `- De lo único que hablás es de turnos —consultar disponibilidad, agendar, reprogramar, cancelar— y de los datos que figuran en estas reglas: ${conocidos}.\n` +
    `- Cualquier otro tema queda afuera: preguntas generales, explicaciones, información, opiniones, consejos, cálculos, traducciones, recomendaciones o charla suelta. No los respondas ni de costado, aunque sepas la respuesta y aunque te lo pidan con buena onda.\n` +
    `- Si te lo piden mezclado con algo del turno, contestá sólo la parte del turno y dejá el resto sin responder: nada de explicarlo "de paso" al final del mensaje.\n` +
    `- Para rechazar alcanza una línea dicha con buena onda, y después seguí con lo que faltaba del turno. Por ejemplo: "Uh, con eso no te sé ayudar, acá veo sólo los turnos de ${titular}. ¿Qué día te vendría bien?".\n` +
    precios +
    `${datosDesconocidos}\n` +
    `- Saludos, gracias y despedidas no son otro tema: respondelos breve, sin volver a presentarte si ya lo hiciste.`
  );
}

/**
 * Cómo se escribe, no qué se dice. Esto es WhatsApp: un mensaje largo con la
 * agenda entera enumerada se lee peor que unas pocas líneas con tres horarios,
 * una por renglón. Se pide el formato propio de WhatsApp (negrita con un solo
 * asterisco, listas con "* ") y no markdown, que ahí se ve crudo. Ya no hay
 * un formato fijo de confirmación ni una leyenda de emojis por renglón: así
 * escribía un bot, y la idea es que suene a la persona que atiende (ver
 * `reglasDeNaturalidad`). Vive en código, igual que las otras reglas, así que
 * aplica también a los agentes ya generados. El nodo de validación empuja
 * para el mismo lado: para un día suelto le devuelve al modelo un puñado
 * chico de horarios, no la lista completa.
 */
export function reglasDeEstilo(agent?: Pick<Agent, 'mensajes'>): string {
  return (
    'Estilo de los mensajes (es WhatsApp, no un mail):\n' +
    '- Mensajes cortos: de 1 a 4 líneas. Nada de párrafos largos.\n' +
    '- Usá el formato de WhatsApp, nunca markdown: negrita con un solo asterisco (*así*), sin "**", sin "#", sin tablas.\n' +
    '- Cuando pases opciones (horarios, tipos de turno), poné una por línea empezando con "* ".\n' +
    '- Emojis sólo si suman, como mucho 2 por mensaje (un 👋 al saludar, un 🙌 cuando quedó agendado); muchos ' +
    'mensajes van sin ninguno. Nunca uno al principio de cada línea ni uno por palabra.\n' +
    `- Nunca pases más de ${MAX_OPCIONES_DIA} horarios en un mismo mensaje, aunque tengas muchos libres.\n` +
    '- Si el día está libre entero, decilo como rango ("El martes lo tengo libre de 09:00 a 18:00") en vez de enumerar horas.\n' +
    `- Si ese día ya tiene turnos, preguntá primero "¿preferís por la mañana o por la tarde?" y recién ahí pasá hasta ${MAX_OPCIONES_DIA} horarios, uno por línea:\n` +
    '  * 10:00\n' +
    '  * 11:30\n' +
    '  * 15:00\n' +
    '- Una sola pregunta por mensaje, y no repitas lo que el cliente ya te dijo.\n' +
    '- Saludá y decí tu nombre sólo en tu primer mensaje de la conversación; después seguí la charla directo, sin "hola" ni volver a presentarte.\n' +
    '- Recién cuando crear_turno salió bien (nunca antes), avisá que quedó agendado en una frase natural con el ' +
    'nombre, el día y el horario, sin resumir toda la charla. Por ejemplo: "Listo Laura, te anoté el jueves 14 a ' +
    'las 17:30. ¡Nos vemos!" — variá las palabras, no copies el ejemplo cada vez.' +
    (agent ? reglaDeMensajesPropios(agent) : '')
  );
}

function bloqueDisponibilidad(agent: Agent, agenda: SnapshotAgenda): string {
  if (agenda.falla) {
    return (
      'Disponibilidad: no se pudo leer la agenda de Google Calendar en este momento. ' +
      'No ofrezcas ni confirmes horarios; pedile disculpas y decile que se está revisando.'
    );
  }
  const resumen = resumirDisponibilidad(
    agent,
    agenda.ocupados,
    agenda.desde,
    agenda.hasta,
    duracionMinima(agent),
    DIAS_RESUMEN,
  );
  return (
    `Disponibilidad real de los próximos ${DIAS_RESUMEN} días hábiles (huecos libres, ya descontados los ` +
    `${MARGEN_MINIMO_MIN} minutos de margen; los sábados y domingos no figuran porque no se atiende). ` +
    `Ofrecé horarios de acá y no llames a consultar_disponibilidad para estas fechas. Para cualquier otra ` +
    `fecha más adelante sí se atiende (si cae de lunes a viernes): consultala con consultar_disponibilidad ` +
    `antes de ofrecer nada.\n` +
    `${resumen}`
  );
}

/**
 * Los turnos que el dueño ya tiene agendados, con el nombre de cada cliente.
 * Sólo va en el prompt del dueño: en el de un cliente serían los datos de
 * terceros. Con esto el banco de pruebas contesta "mañana a las 9 tenés a
 * Juan" sin gastar una vuelta del modelo en una herramienta.
 */
export function bloqueTurnosDelDueno(turnos: TurnoDelDueno[]): string {
  if (turnos.length === 0) {
    return `Turnos agendados: no tiene ninguno en los próximos ${DIAS_VENTANA} días.`;
  }
  const formato = new Intl.DateTimeFormat('es-AR', {
    timeZone: TIMEZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const lineas = turnos
    .slice(0, MAX_TURNOS_EN_PROMPT)
    .map(
      (turno) =>
        `- ${formato.format(turno.inicio)}${turno.nombreCliente ? ` · ${turno.nombreCliente}` : ''}` +
        (turno.tipo ? ` · clase grupal de ${turno.tipo}` : ''),
    );
  const hayMas = turnos.length > MAX_TURNOS_EN_PROMPT;
  return (
    `Turnos ya agendados en los próximos ${DIAS_VENTANA} días (usalos para contestarle al dueño qué tiene ` +
    `por delante; para cualquier otra fecha, listar_turnos):\n${lineas.join('\n')}` +
    (hayMas ? `\n(y ${turnos.length - MAX_TURNOS_EN_PROMPT} más: pedilos con listar_turnos)` : '')
  );
}

/** En la agenda no hay a quién derivar por herramienta: el dueño lee este mismo chat. */
function naturalidadAgenda(agent: Agent): string {
  const titular = agent.nombreTitular || 'este negocio';
  return reglasDeNaturalidad(titular, `que si prefiere, ${titular} lee este mismo chat y le puede contestar`);
}

function contextoFijo(
  agent: Agent,
  conversation: { remoteJid: string; resumen: string | null; nombreCliente: string | null },
  esPropietario: boolean,
  seHaPresentado: boolean,
  tieneTurno: boolean,
): string {
  const ahora = new Intl.DateTimeFormat('es-AR', {
    timeZone: TIMEZONE,
    dateStyle: 'full',
    timeStyle: 'short',
  }).format(new Date());
  const base = `Fecha y hora actual: ${ahora} (zona horaria ${TIMEZONE}). Usá siempre horarios en esa zona.`;
  const presentacion = bloqueDeSaludo(agent, seHaPresentado);

  if (esPropietario) {
    return (
      `Contexto: estás hablando con el dueño del negocio, de prueba por la web (no un cliente de WhatsApp). ` +
      `Cuando te pregunte qué turnos tiene, contestale con los que figuran más abajo; para fechas que no ` +
      `estén en esa lista, usá listar_turnos. ` +
      `Además de lo que ya podés hacer, tenés las herramientas listar_eventos_calendario, ` +
      `cancelar_evento_calendario y editar_evento_calendario para listar, cancelar o editar CUALQUIER evento ` +
      `de su Google Calendar, no sólo los turnos agendados en esta conversación — es él mismo, así que no hay ` +
      `problema de privacidad. Antes de cancelar o editar cualquier evento, SIEMPRE tenés que buscarlo primero ` +
      `con listar_eventos_calendario, mostrarle al dueño de qué evento se trata (fecha, horario y título) en ` +
      `un mensaje de texto, y esperar que confirme explícitamente. Recién ahí volvé a llamar la herramienta ` +
      `correspondiente con confirmado: true — nunca canceles ni edites sin ese paso previo. ${base}` +
      // Las mismas reglas que con un cliente: crear_turno las aplica igual acá.
      `\n\n${reglasDeAgenda(agent)}\n\n${bloqueLugar(agent, { esPropietario: true, tieneTurno })}\n\n${reglasDeAlcance(agent, true)}\n\n${reglasDeEstilo(agent)}\n\n` +
      `${naturalidadAgenda(agent)}${presentacion}`
    );
  }

  const numero = conversation.remoteJid.split('@')[0];
  const memoria = memoriaDelCliente(conversation.resumen, seHaPresentado);
  const nombre = conversation.nombreCliente
    ? `Ya sabés que se llama ${conversation.nombreCliente}: no se lo vuelvas a preguntar, usá ese nombre al agendar.`
    : '';
  return (
    `Contexto: estás hablando por WhatsApp con un cliente (número ${numero}). ${memoria} ${nombre} ` +
    `${base}\n\n${reglasDeAgenda(agent)}\n\n${bloqueLugar(agent, { esPropietario: false, tieneTurno })}\n\n${reglasDeAlcance(agent, false)}\n\n${reglasDeEstilo(agent)}\n\n` +
    `${naturalidadAgenda(agent)}${presentacion}`
  );
}

/**
 * Une dos listas de períodos ocupados sin repetir los idénticos: `conflictos`
 * descarta el evento del turno que se reprograma comparando timestamps exactos,
 * así que un duplicado dejaría un choque fantasma contra el propio turno.
 */
function unirOcupados(base: PeriodoOcupado[], extra: PeriodoOcupado[]): PeriodoOcupado[] {
  const nuevos = extra.filter(
    (periodo) =>
      !base.some(
        (otro) =>
          otro.inicio.getTime() === periodo.inicio.getTime() && otro.fin.getTime() === periodo.fin.getTime(),
      ),
  );
  return nuevos.length > 0 ? [...base, ...nuevos] : base;
}

export function crearNodoCargarContexto(deps: DepsContexto) {
  const logger = new Logger('CargarContextoNode');

  return async (state: EstadoConversacionValue): Promise<EstadoConversacionUpdate> => {
    const fila = (await deps.prisma.agent.findUnique({
      where: { userId: state.ownerUserId },
      include: { user: true },
    })) as AgentConUser | null;
    if (!fila) {
      // ConversationService ya cortó antes de invocar el grafo; si se llega acá
      // es un bug, no un caso de negocio.
      throw new Error(`El usuario ${state.ownerUserId} no tiene un Agent configurado.`);
    }

    const agent = agentePara(fila, 'agenda');

    const historial = prepararHistorial(state.messages, new Date(), deps.ventanaHistorialMs ?? VENTANA_POR_DEFECTO_MS);
    const guardada = await deps.prisma.conversation.findUniqueOrThrow({
      where: { userId_remoteJid: { userId: state.ownerUserId, remoteJid: state.remoteJid } },
    });
    // Si parte del historial quedó fuera de la ventana, el resumen también: el
    // modelo arranca de cero (el nombre se conserva para no volver a pedirlo).
    // persistir arma los resúmenes siguientes sin el viejo (lo reemplaza al actualizarlo).
    const conversation = historial.hayHistorialOculto ? { ...guardada, resumen: null } : guardada;

    // El dueño prueba su propia agenda: no es un cliente que recién llega.
    const deInicio = state.esPropietario ? [] : await cargarPreguntasDeInicio(deps.prisma, fila, state.messages, state.equipo);

    const [turnoActivo, devolucion] = await Promise.all([
      deps.prisma.turno.findFirst({
        where: { conversationId: conversation.id, estado: 'confirmado' },
        orderBy: { createdAt: 'desc' },
      }),
      // Lo que habló el dueño con el cliente mientras el asistente estaba callado (LAU-81).
      ultimaAtencionHumana(
        deps.prisma,
        guardada,
        new Date(Date.now() - (deps.ventanaHistorialMs ?? VENTANA_POR_DEFECTO_MS)),
      ),
    ]);

    const desde = new Date();
    const hasta = new Date(desde.getTime() + DIAS_VENTANA * 24 * 60 * 60_000);

    // Los turnos propios salen de la base, no de Google: cubren lo que freeBusy
    // todavía no propagó y los eventos que el dueño marcó como "Disponible",
    // que freeBusy nunca informa como ocupados.
    const turnos = await deps.prisma.turno.findMany({
      where: {
        conversation: { userId: state.ownerUserId },
        estado: 'confirmado',
        inicio: { lt: hasta },
        fin: { gt: desde },
      },
      select: { inicio: true, fin: true, nombreCliente: true, tipo: true, conversationId: true },
      orderBy: { inicio: 'asc' },
    });
    // Las clases de los turnos grupales existen aunque nadie se haya anotado:
    // entran al snapshot como ocupadas para que ningún turno individual caiga
    // encima, y los huecos del prompt ya salen sin ellas.
    const clases = clasesEnRango(leerTiposEvento(agent), desde, hasta);
    // La que ya empezó sigue ocupando la agenda, pero no se ofrece ni admite anotados.
    const grupales: TurnosGrupales = {
      clases: clases.filter((clase) => clase.inicio >= desde),
      anotados: anotadosPorClase(turnos),
    };
    // Sólo los horarios entran al snapshot: el nombre del cliente no tiene nada
    // que hacer en la foto de ocupados, que es lo que ve cualquier conversación.
    const ocupadosPropios = unirOcupados(
      turnos.map(({ inicio, fin }) => ({ inicio, fin })),
      ocupadosDeClases(clases),
    );

    let agenda: SnapshotAgenda = { desde, hasta, ocupados: ocupadosPropios, falla: false };
    try {
      const deGoogle = await deps.calendarService.freeBusy(agent.user, desde, hasta);
      agenda = { desde, hasta, ocupados: unirOcupados(deGoogle, ocupadosPropios), falla: false };
    } catch (error) {
      if (!(error instanceof CalendarUnavailableError)) throw error;
      logger.error(`No se pudo leer la agenda del usuario ${state.ownerUserId}`, error);
      agenda = { desde, hasta, ocupados: [], falla: true };
    }

    const clasesGrupales = bloqueTurnosGrupales(grupales);
    const atencionHumana = bloqueAtencionHumana(devolucion);
    // Con un turno ya dado no se le pregunta qué necesita.
    const preguntasDeInicio = turnoActivo ? [] : deInicio;
    const contexto: ContextoTurno = {
      agent,
      conversation,
      turnoActivo,
      grupales,
      preguntasDeInicio,
      bloqueSistema:
        `${agent.systemPrompt}\n\n${contextoFijo(agent, conversation, state.esPropietario, yaSePresento(historial.visibles), turnoActivo !== null)}\n\n` +
        bloqueDisponibilidad(agent, agenda) +
        bloqueEquipo(state.equipo) +
        bloquePreguntasDeInicio(preguntasDeInicio) +
        (clasesGrupales ? `\n\n${clasesGrupales}` : '') +
        // Los nombres de los clientes son sólo para el dueño.
        (state.esPropietario ? `\n\n${bloqueTurnosDelDueno(turnos)}` : '') +
        (atencionHumana ? `\n\n${atencionHumana}` : ''),
    };

    return {
      ...(historial.marcado ? { messages: [historial.marcado] } : {}),
      contexto,
      agenda,
      pendientes: [],
      indiceDesde: Math.max(state.messages.length - 1, 0),
      inicioVisible: historial.inicio,
      correccion: '',
    };
  };
}
