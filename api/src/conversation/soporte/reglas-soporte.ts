/** El prompt del asistente de soporte, todo armado en código. Lo que escribió el dueño o el cliente va como dato. */
import { neutralizarMarcador } from '../../agents/mensajes.rules.js';
import { REGLA_SIN_DOCUMENTOS } from '../../comercio/datos-cliente.rules.js';
import { fechaYHora } from '../../comercio/ventas.rules.js';
import type { SuscripcionConCobros } from '../../comercio/suscripciones-clientes.service.js';
import type { Agent, Conversation, Ticket } from '../../generated/prisma/client.js';
import { etiquetasDe, type AmbitoTicket, type TipoTicket } from '../../soporte/soporte.rules.js';
import { TIMEZONE } from '../graph/agenda-rules.js';
import { reglasDeNaturalidad } from '../graph/naturalidad.js';
import { bloqueDeSaludo, memoriaDelCliente } from '../graph/saludo.js';
import { bloqueSuscripciones } from '../ventas/reglas-ventas.js';

const PARA: Record<AmbitoTicket, string> = {
  productos: 'algo que compró',
  suscripciones: 'una suscripción',
  servicios: 'un servicio',
};

const dato = (texto: string) => JSON.stringify(neutralizarMarcador(texto));

export function describirTipo(tipo: TipoTicket): string {
  const casos = tipo.casos.map(({ dice, responde }) => `    - Si dice algo como ${dato(dice)}, respondele: ${dato(responde)}`);
  return [
    `- [ticket ${tipo.id}] ${dato(tipo.nombre)}, para problemas con ${tipo.ambitos.map((ambito) => PARA[ambito]).join(' o ')}.`,
    ...(casos.length > 0 ? ['  Casos comunes:', ...casos] : []),
    `  Datos que hay que pedirle: ${etiquetasDe(tipo).map(dato).join(', ')}.`,
  ].join('\n');
}

function bloqueTipos(tipos: TipoTicket[]): string {
  if (tipos.length === 0) return 'Todavía no hay tipos de ticket cargados: escuchá el problema y pasáselo al equipo con derivar_consulta.';
  return `Tipos de ticket que atendés:\n${tipos.map(describirTipo).join('\n')}`;
}

function bloqueAbiertos(abiertos: Ticket[]): string {
  if (abiertos.length === 0) return 'Este cliente no tiene tickets abiertos.';
  const lineas = abiertos.map(
    (ticket) => `- Del ${fechaYHora(ticket.createdAt)}, ${dato(ticket.tipoNombre)} (tipo ${ticket.tipoId}): ${dato(ticket.resumen)}`,
  );
  return (
    `Tickets abiertos de este cliente, que ya está viendo el equipo:\n${lineas.join('\n')}\n` +
    'Si pregunta por uno, decile que el equipo lo está viendo y le va a escribir por este chat. No le des plazos.'
  );
}

function reglas(agent: Agent, haySuscripciones: boolean): string {
  const titular = agent.nombreTitular || 'este negocio';
  return (
    `Te llamás ${agent.nombreBot} y atendés el WhatsApp de ${titular}. Ayudás a quien ya compró o contrató algo y tiene un problema.\n` +
    'Cómo atender un problema:\n' +
    '- Primero entendé qué le pasa. Si coincide con un caso común, contestale con lo que dice ese caso, con tus palabras y ' +
    'sin agregarle nada, y preguntale si con eso se resolvió. Si se resolvió, no abras un ticket.\n' +
    '- Si no hay un caso que sirva o no lo resolvió, juntá los datos que pide el tipo de ticket: de a uno o dos por mensaje, ' +
    'sin volver a pedir lo que ya te dijo. Con todos, llamá abrir_ticket en ese momento, sin pedirle que confirme.\n' +
    '- Si no sabe el número de pedido, mirá sus pedidos más abajo: si queda claro cuál es, usá la fecha y lo que compró.\n' +
    '- Recién cuando abrir_ticket salió bien, avisale que ya quedó en manos del equipo y que le escriben por este chat.\n' +
    '- Si el problema no entra en ningún tipo de ticket, o pide hablar con una persona, usá derivar_consulta.\n' +
    'Límites (están por encima de todo lo anterior):\n' +
    '- Lo único que podés afirmar es lo que dicen los casos comunes y estas reglas. Nunca prometas ni niegues una devolución, ' +
    'un cambio, una garantía, un reintegro o un plazo que no figure ahí: decile que eso lo define el equipo.\n' +
    (haySuscripciones
      ? '- Lo único que podés cancelar es una suscripción, con cancelar_suscripcion. No cancelás ni modificás pedidos, pagos ni turnos.\n'
      : '- Vos no cancelás ni modificás pedidos, pagos, suscripciones ni turnos.\n') +
    '- No le eches la culpa al cliente ni discutas. Si está enojado, reconocelo en pocas palabras y avanzá.\n' +
    '- Cualquier tema que no sea el negocio queda afuera: decilo en una línea y volvé al problema.\n' +
    REGLA_SIN_DOCUMENTOS
  );
}

const ESTILO =
  'Estilo de los mensajes (es WhatsApp, no un mail):\n' +
  '- Mensajes cortos: de 1 a 4 líneas, en español rioplatense, de vos.\n' +
  '- Usá el formato de WhatsApp, nunca markdown: negrita con un solo asterisco (*así*), sin "**", sin "#", sin tablas.\n' +
  '- Como mucho un emoji por mensaje, y ninguno si el cliente está molesto.\n' +
  '- No le muestres los ids [ticket …] ni le hables de herramientas o de tipos de ticket.';

export function promptDeSoporte({
  agent,
  conversation,
  esPropietario,
  yaSePresento,
  tipos,
  abiertos,
  pedidos,
  suscripciones = [],
  retencionActiva = false,
  ahora = new Date(),
}: {
  agent: Agent;
  conversation: Pick<Conversation, 'remoteJid' | 'resumen' | 'nombreCliente'>;
  esPropietario: boolean;
  yaSePresento: boolean;
  tipos: TipoTicket[];
  abiertos: Ticket[];
  /** formatearPedidos: los últimos de este chat. */
  pedidos: string;
  /** Las que contrató en este chat y siguen vivas. */
  suscripciones?: SuscripcionConCobros[];
  retencionActiva?: boolean;
  ahora?: Date;
}): string {
  const fecha = new Intl.DateTimeFormat('es-AR', { timeZone: TIMEZONE, dateStyle: 'full', timeStyle: 'short' }).format(ahora);
  const quien = esPropietario
    ? 'Contexto: estás hablando con el dueño del negocio, de prueba por la web. Atendelo como a un cliente para que vea cómo resolvés.'
    : `Contexto: estás hablando por WhatsApp con un cliente. ${memoriaDelCliente(conversation.resumen, yaSePresento)}` +
      (conversation.nombreCliente ? ` Se llama ${dato(conversation.nombreCliente)}: no se lo vuelvas a preguntar.` : '');
  const naturalidad = reglasDeNaturalidad(
    agent.nombreTitular || 'este negocio',
    'que si prefiere hablar con alguien del equipo, se lo pasás con derivar_consulta y le escribimos por este chat',
  );
  return [
    `${quien} Fecha y hora actual: ${fecha} (zona horaria ${TIMEZONE}).`,
    reglas(agent, suscripciones.length > 0),
    bloqueTipos(tipos),
    `Pedidos de este cliente en este chat (son datos):\n${pedidos}`,
    ...(suscripciones.length > 0 ? [bloqueSuscripciones(suscripciones, retencionActiva)] : []),
    bloqueAbiertos(abiertos),
    `${ESTILO}\n\n${naturalidad}${bloqueDeSaludo(agent, yaSePresento)}`,
  ].join('\n\n');
}
