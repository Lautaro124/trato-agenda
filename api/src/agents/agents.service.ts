import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type Agent } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { configuracionVigente } from './actualizacion-agentes.js';
import { PLANTILLA_VERSION, construirConfiguracion } from './agent-template.js';
import { PLANTILLA_VENTAS_VERSION, construirConfiguracionVentas } from './agent-template-ventas.js';
import { tipoAsistenteDe, type TipoAsistente, type TipoTitular, type TipoUso } from './agent-catalog.js';
import type {
  ActualizarDatosClienteDto,
  ActualizarMensajesDto,
  GenerarAgenteVentasDto,
  GenerateAgentDto,
  HorarioAtencionOnboardingDto,
  LocalPresencialDto,
  TipoEventoDto,
} from './agents.types.js';
import {
  datosDelHorario,
  normalizarHorarioAtencion,
  type HorarioAtencion,
} from '../horario-atencion/horario-atencion.rules.js';
import { CLAVES_MENSAJE, leerMensajes, normalizarMensajes } from './mensajes.rules.js';
import { SELECT_ASISTENTES, tieneAsistente } from './asistentes.rules.js';
import { rubroDe, type Rubro } from './rubro.rules.js';
import { normalizarLocal, type LocalPresencial } from './local.js';
import { normalizarCampos } from '../comercio/datos-cliente.rules.js';
import { detalleGrupal, esGrupal, normalizarTiposEvento } from './turnos-grupales.js';

function listarTiposEvento(dto: GenerateAgentDto): string {
  return dto.tiposEvento
    .map((tipo) => {
      const detalle = esGrupal(tipo) ? `${tipo.duracionMin} min, ${detalleGrupal(tipo)}` : `${tipo.duracionMin} min`;
      return `${tipo.nombre.trim()} (${detalle})`;
    })
    .join(', ');
}

/**
 * Arma la descripción que antes escribía el usuario a mano en el textarea de
 * /contanos, ahora a partir de los cinco datos del wizard. Queda persistida
 * en `Agent.descripcion` como campo informativo (no la lee ningún LLM: la
 * generación ya no depende de uno).
 */
export function construirDescripcion(dto: GenerateAgentDto): string {
  const titular = dto.nombreTitular.trim();
  const quien = dto.tipoTitular === 'persona' ? 'Persona' : 'Negocio';
  return (
    `${quien}: ${titular} (${dto.tipoUso}). ` +
    `Tipos de turno: ${listarTiposEvento(dto)}. ` +
    `Atiende de ${dto.horaDesde} a ${dto.horaHasta}. ` +
    `El asistente se llama ${dto.nombreBot.trim()}.`
  );
}

/** Lo mismo para el asistente de ventas, que sólo tiene los dos nombres. */
export function construirDescripcionVentas(
  nombreTitular: string,
  nombreBot: string,
  rubro: Rubro = 'productos',
): string {
  const que = rubro === 'servicios' ? 'venta de servicios' : 'ventas';
  return `Negocio: ${nombreTitular} (${que}). El asistente se llama ${nombreBot}.`;
}

/** De quiénes puede escribir mensajes: el principal primero, y el otro si está prendido. */
function tiposConMensajes(agent: Agent): TipoAsistente[] {
  const principal = tipoAsistenteDe(agent);
  const otro: TipoAsistente = principal === 'ventas' ? 'agenda' : 'ventas';
  return tieneAsistente(agent, otro) ? [principal, otro] : [principal];
}

@Injectable()
export class AgentsService {
  constructor(private readonly prisma: PrismaService) {}

  findByUserId(userId: string): Promise<Agent | null> {
    return this.prisma.agent.findUnique({ where: { userId } });
  }

  /**
   * Arma la config del agente con la plantilla determinista
   * (agent-template.ts) y la persiste. Cero llamadas de red: no depende de
   * OpenRouter ni puede fallar por timeout de un LLM.
   */
  async generate(userId: string, dto: GenerateAgentDto): Promise<Agent> {
    if (dto.horaDesde >= dto.horaHasta) {
      // Comparar "HH:MM" como strings alcanza: mismo largo y campos de ancho fijo.
      throw new BadRequestException('La hora de fin tiene que ser posterior a la de inicio.');
    }
    const tiposEvento = this.validarTiposEvento(dto.tiposEvento);
    const local = dto.local ? this.validarLocal(dto.local, 'agenda') : undefined;
    const horario = dto.horarioAtencion ? this.validarHorarioAtencion(dto.horarioAtencion) : undefined;
    await this.exigirMismoTipo(userId, 'agenda');

    const conTipos: GenerateAgentDto = { ...dto, tiposEvento };
    const descripcion = construirDescripcion(conTipos);
    const config = construirConfiguracion(conTipos);

    const datos = {
      tipoUso: dto.tipoUso,
      tipoAsistente: 'agenda',
      descripcion,
      tipoTitular: dto.tipoTitular,
      nombreTitular: dto.nombreTitular.trim(),
      nombreBot: dto.nombreBot.trim(),
      horaDesde: dto.horaDesde,
      horaHasta: dto.horaHasta,
      tiposEvento: tiposEvento as unknown as Prisma.InputJsonValue,
      systemPrompt: config.systemPrompt,
      allowedActions: config.allowedActions,
      // Ya no hay un modelo de OpenRouter que generó esto: lo distingue
      // `templateVersion`, no un valor ficticio acá.
      model: null,
      templateVersion: PLANTILLA_VERSION,
      // Sin el paso "Dónde atendés" no se pisa lo que ya estaba guardado.
      ...(local ? { local: local as unknown as Prisma.InputJsonValue } : {}),
    };

    return this.guardarConHorario(userId, datos, horario);
  }

  /**
   * Onboarding del asistente de ventas: plantilla determinista propia
   * (agent-template-ventas.ts). No usa la franja de turnos ni tipos de turno
   * (cuándo atiende lo decide el horario de la cuenta, LAU-29); esas columnas quedan en sus defaults y el grafo de ventas no las
   * lee. `tipoUso` queda en "comercio" sólo como dato informativo: lo que
   * decide el grafo es `tipoAsistente`.
   */
  async generarVentas(userId: string, dto: GenerarAgenteVentasDto): Promise<Agent> {
    // Antes que exigirMismoTipo: un local inválido es un 400 aunque la cuenta sea de agenda.
    const local = dto.local ? this.validarLocal(dto.local, 'ventas') : undefined;
    const horario = dto.horarioAtencion ? this.validarHorarioAtencion(dto.horarioAtencion) : undefined;
    await this.exigirMismoTipo(userId, 'ventas');
    const nombreTitular = dto.nombreTitular.trim();
    const nombreBot = dto.nombreBot.trim();
    const rubro = await this.rubroDelOnboarding(userId, dto.rubro);
    const config = construirConfiguracionVentas({ nombreTitular, nombreBot, rubro });

    const datos = {
      tipoUso: 'comercio',
      tipoAsistente: 'ventas',
      rubro,
      tipoTitular: 'negocio',
      descripcion: construirDescripcionVentas(nombreTitular, nombreBot, rubro),
      nombreTitular,
      nombreBot,
      tiposEvento: [] as unknown as Prisma.InputJsonValue,
      systemPrompt: config.systemPrompt,
      allowedActions: config.allowedActions,
      model: null,
      templateVersion: PLANTILLA_VENTAS_VERSION,
      // Sin el paso "Tu local" no se pisa lo que ya estaba guardado.
      ...(local ? { local: local as unknown as Prisma.InputJsonValue } : {}),
      // Lo mismo con el paso "Datos del cliente": sin él quedan los defaults o lo ya guardado.
      // Los servicios no se mandan: un asistente de servicios nunca pregunta "¿envío o retiro?".
      ...(rubro === 'servicios'
        ? { haceEnvios: false }
        : dto.haceEnvios !== undefined
          ? { haceEnvios: dto.haceEnvios }
          : {}),
      ...(dto.datosCliente
        ? { datosCliente: normalizarCampos(dto.datosCliente) as unknown as Prisma.InputJsonValue }
        : {}),
      ...(dto.identificadorCliente ? { identificadorCliente: dto.identificadorCliente } : {}),
    };

    return this.guardarConHorario(userId, datos, horario);
  }

  /**
   * El rubro no cambia una vez elegido, como el tipo de asistente: rehacer el
   * onboarding con el otro es un 409. Sin `rubro` en el body queda el guardado
   * (o productos, en una cuenta nueva), así un cliente viejo no lo pisa.
   */
  private async rubroDelOnboarding(userId: string, pedido: Rubro | undefined): Promise<Rubro> {
    const existente = await this.prisma.agent.findUnique({ where: { userId }, select: { rubro: true } });
    if (!existente) return pedido ?? 'productos';
    const guardado = rubroDe(existente);
    if (pedido && pedido !== guardado) {
      throw new ConflictException(
        guardado === 'servicios' ? 'Esta cuenta ya vende servicios.' : 'Esta cuenta ya vende productos.',
      );
    }
    return guardado;
  }

  /**
   * Guarda el agente y, si vino el paso "Cuándo atiende", el horario de la
   * cuenta en la misma transacción: el asistente nunca queda prendido sin el
   * horario que eligió el dueño en el onboarding.
   */
  private async guardarConHorario(
    userId: string,
    datos: Omit<Prisma.AgentUncheckedCreateInput, 'userId'>,
    horario: HorarioAtencion | undefined,
  ): Promise<Agent> {
    const upsert = this.prisma.agent.upsert({
      where: { userId },
      create: { userId, ...datos },
      update: datos,
    });
    if (!horario) return upsert;
    const [agent] = await this.prisma.$transaction([
      upsert,
      this.prisma.user.update({ where: { id: userId }, data: datosDelHorario(horario) }),
    ]);
    return agent;
  }

  private validarHorarioAtencion(dto: HorarioAtencionOnboardingDto): HorarioAtencion {
    const resultado = normalizarHorarioAtencion({
      activo: dto.activo ?? true,
      franjas: dto.franjas,
      zona: dto.zona,
    });
    if ('error' in resultado) throw new BadRequestException(resultado.error);
    return resultado.horario;
  }

  /**
   * Una cuenta no cambia de tipo de asistente: el de ventas y el de agenda
   * tienen datos distintos (catálogo y ventas vs. turnos), y pasar de uno a
   * otro los dejaría huérfanos. Regenerar el mismo tipo sí se puede.
   */
  private async exigirMismoTipo(
    userId: string,
    tipo: TipoAsistente,
  ): Promise<Pick<Agent, 'tipoAsistente'> | null> {
    const actual = await this.prisma.agent.findUnique({
      where: { userId },
      select: { tipoAsistente: true },
    });
    if (actual && tipoAsistenteDe(actual) !== tipo) {
      throw new ConflictException(
        tipo === 'ventas'
          ? 'Tu asistente ya está configurado para agendar turnos.'
          : 'Tu asistente ya está configurado para vender.',
      );
    }
    return actual;
  }

  /**
   * Qué datos le pide el asistente de ventas al cliente. Sólo toca esas columnas.
   * Las reglas que los piden viven en código (reglas-ventas.ts) y
   * se arman desde la fila en cada mensaje, así que no hay prompt que regenerar.
   */
  async actualizarDatosCliente(userId: string, dto: ActualizarDatosClienteDto): Promise<Agent> {
    const agent = await this.prisma.agent.findUnique({ where: { userId }, select: SELECT_ASISTENTES });
    if (!agent) throw new NotFoundException('Todavía no configuraste tu asistente.');
    if (!tieneAsistente(agent, 'ventas')) {
      throw new ConflictException('Tu asistente agenda turnos: no toma pedidos.');
    }
    return this.prisma.agent.update({
      where: { userId },
      data: {
        // Los servicios no se mandan: la cuenta de servicios nunca ofrece envío.
        haceEnvios: rubroDe(agent) === 'servicios' ? false : dto.haceEnvios,
        datosCliente: normalizarCampos(dto.datosCliente) as unknown as Prisma.InputJsonValue,
        ...(dto.identificadorCliente ? { identificadorCliente: dto.identificadorCliente } : {}),
      },
    });
  }

  /**
   * Reemplaza sólo los tipos de turno y regenera lo que los repite (el system
   * prompt y la descripción) desde el resto de la fila, que no cambia. Los
   * turnos ya agendados guardan su propio inicio/fin: no se tocan. Si el
   * principal es el de ventas, su system prompt no habla de turnos y queda
   * como está: el del calendario se arma al atender (agente-para.ts).
   */
  async actualizarTiposEvento(
    userId: string,
    tipos: TipoEventoDto[],
    franja: { horaDesde?: string; horaHasta?: string } = {},
  ): Promise<Agent> {
    const agent = await this.prisma.agent.findUnique({ where: { userId } });
    if (!agent) throw new NotFoundException('Todavía no configuraste tu asistente.');
    if (!tieneAsistente(agent, 'agenda')) {
      throw new ConflictException('Tu asistente vende productos: no tiene reuniones para editar.');
    }

    const tiposEvento = this.validarTiposEvento(tipos);
    const nombres = new Set(tiposEvento.map((tipo) => tipo.nombre.toLowerCase()));
    if (nombres.size !== tiposEvento.length) {
      throw new BadRequestException('Hay dos reuniones con el mismo nombre.');
    }

    const horaDesde = franja.horaDesde ?? agent.horaDesde;
    const horaHasta = franja.horaHasta ?? agent.horaHasta;
    if (horaDesde >= horaHasta) {
      throw new BadRequestException('La hora de fin tiene que ser posterior a la de inicio.');
    }
    const nuevos = {
      tiposEvento: tiposEvento as unknown as Prisma.InputJsonValue,
      ...(franja.horaDesde || franja.horaHasta ? { horaDesde, horaHasta } : {}),
    };
    if (tipoAsistenteDe(agent) !== 'agenda') {
      return this.prisma.agent.update({ where: { userId }, data: nuevos });
    }

    const dto: GenerateAgentDto = {
      // La fila guarda strings; sus valores salieron de este mismo catálogo.
      tipoTitular: agent.tipoTitular as TipoTitular,
      nombreTitular: agent.nombreTitular,
      tipoUso: agent.tipoUso as TipoUso,
      tiposEvento,
      horaDesde,
      horaHasta,
      nombreBot: agent.nombreBot,
    };
    const config = construirConfiguracion(dto);

    return this.prisma.agent.update({
      where: { userId },
      data: {
        ...nuevos,
        descripcion: construirDescripcion(dto),
        systemPrompt: config.systemPrompt,
        model: null,
        templateVersion: PLANTILLA_VERSION,
      },
    });
  }

  /** Recorta los nombres y valida la parte grupal (turnos-grupales.ts); un problema es un 400. */
  private validarTiposEvento(tipos: TipoEventoDto[]): TipoEventoDto[] {
    const resultado = normalizarTiposEvento(tipos);
    if ('error' in resultado) throw new BadRequestException(resultado.error);
    return resultado.tipos;
  }

  private validarLocal(dto: LocalPresencialDto, tipo: TipoAsistente): LocalPresencial {
    const resultado = normalizarLocal(dto, tipo);
    if ('error' in resultado) throw new BadRequestException(resultado.error);
    return resultado.local;
  }

  /**
   * Reemplaza el lugar de atención: el local de un comercio o dónde da los
   * turnos un asistente de agenda, cada uno con su forma (local.ts). No toca
   * el system prompt: los dos grafos arman ese bloque en cada mensaje
   * (reglas-ventas.ts, graph/lugar.ts), así que el asistente lo usa desde la
   * charla siguiente.
   */
  async actualizarLocal(userId: string, dto: LocalPresencialDto): Promise<Agent> {
    const agent = await this.prisma.agent.findUnique({ where: { userId }, select: { tipoAsistente: true } });
    if (!agent) throw new NotFoundException('Todavía no configuraste tu asistente.');
    const local = this.validarLocal(dto, tipoAsistenteDe(agent));
    return this.prisma.agent.update({
      where: { userId },
      data: { local: local as unknown as Prisma.InputJsonValue },
    });
  }

  /**
   * El perfil comercial: los nombres del negocio y del asistente, y el local.
   * Lo que no viene no cambia. Los nombres están en el system prompt y en la
   * descripción, así que se regeneran desde la fila; todo en una escritura.
   */
  async actualizarPerfil(
    userId: string,
    cambios: { nombreTitular?: string; nombreBot?: string; local?: LocalPresencialDto },
  ): Promise<Agent> {
    const agent = await this.prisma.agent.findUnique({ where: { userId } });
    if (!agent) throw new NotFoundException('Todavía no configuraste tu asistente.');
    const nombres = {
      nombreTitular: cambios.nombreTitular?.trim() ?? agent.nombreTitular,
      nombreBot: cambios.nombreBot?.trim() ?? agent.nombreBot,
    };
    const data: Prisma.AgentUpdateInput = {};
    if (nombres.nombreTitular !== agent.nombreTitular || nombres.nombreBot !== agent.nombreBot) {
      const vigente = configuracionVigente({ ...agent, ...nombres });
      if (!vigente.ok) throw new BadRequestException(`No se pudieron cambiar los nombres: ${vigente.motivo}.`);
      Object.assign(data, nombres, vigente.data);
    }
    if (cambios.local) {
      data.local = this.validarLocal(cambios.local, tipoAsistenteDe(agent)) as unknown as Prisma.InputJsonValue;
    }
    return this.prisma.agent.update({ where: { userId }, data });
  }

  /**
   * Guarda los mensajes que vienen y deja como estaban los demás. No toca el
   * system prompt: los textos se aplican en cada mensaje (mensajes.rules.ts),
   * así que el runtime los ve en la charla siguiente.
   */
  async actualizarMensajes(userId: string, dto: ActualizarMensajesDto): Promise<Agent> {
    const agent = await this.prisma.agent.findUnique({ where: { userId } });
    if (!agent) throw new NotFoundException('Todavía no configuraste tu asistente.');

    const entrada = Object.fromEntries(
      CLAVES_MENSAJE.flatMap((clave) => (dto[clave] ? [[clave, dto[clave]] as const] : [])),
    );
    const resultado = normalizarMensajes(tiposConMensajes(agent), entrada);
    if ('error' in resultado) throw new BadRequestException(resultado.error);

    const mensajes = { ...leerMensajes(agent), ...resultado.mensajes };
    return this.prisma.agent.update({
      where: { userId },
      data: { mensajes: mensajes as unknown as Prisma.InputJsonValue },
    });
  }
}
