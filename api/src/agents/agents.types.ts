import { Type } from 'class-transformer';
import { RUBROS, type Rubro } from './rubro.rules.js';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import type { Agent } from '../generated/prisma/client.js';
import { ASISTENTES, type Asistente } from './asistentes.rules.js';
import {
  TIPOS_TITULAR,
  TIPOS_USO,
  tipoAsistenteDe,
  type TipoAsistente,
  type TipoTitular,
  type TipoUso,
} from './agent-catalog.js';
import { PRECIO_MAX } from './precio.js';
import {
  CAPACIDAD_MAX,
  CAPACIDAD_MIN,
  leerGrupal,
  MAX_HORARIOS_GRUPALES,
  type HorarioGrupal,
} from './turnos-grupales.js';
import {
  esEtiquetaDeDocumento,
  IDENTIFICADORES_CLIENTE,
  LARGO_MAX_ETIQUETA,
  leerConfigDatosCliente,
  MAX_CAMPOS,
  TIPOS_CAMPO,
  type CampoCliente,
  type IdentificadorCliente,
  type TipoCampo,
} from '../comercio/datos-cliente.rules.js';
import { leerMensajes, MODOS_MENSAJE, type MensajesAgente, type ModoMensaje } from './mensajes.rules.js';
import {
  DIAS_SEMANA,
  INSTAGRAM,
  LARGO_MAX_COMO_LLEGAR,
  LARGO_MAX_EMAIL,
  LARGO_MAX_WEB,
  TELEFONO,
  LARGO_MAX_DIRECCION,
  LARGO_MAX_ENLACE,
  LARGO_MIN_DIRECCION,
  leerLocal,
  MAX_FRANJAS,
  TIPOS_LUGAR,
  type DiaSemana,
  type LocalPresencial,
  type TipoLugar,
} from './local.js';

/** "HH:MM" en formato 24hs. */
const HORA_HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Un horario fijo de un turno grupal: día de la semana y hora de inicio. */
export class HorarioGrupalDto {
  @IsIn(DIAS_SEMANA)
  dia!: DiaSemana;

  @Matches(HORA_HHMM, { message: 'La hora de un turno grupal tiene que ser "HH:MM" en formato 24hs.' })
  hora!: string;
}

/** Un tipo de turno del paso 3 de /contanos, con su duración por defecto. */
export class TipoEventoDto {
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  nombre!: string;

  @IsInt()
  @Min(5)
  @Max(480)
  duracionMin!: number;

  /** Pesos enteros. Sin precio el asistente deriva la consulta al titular. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(PRECIO_MAX)
  precio?: number;

  /**
   * Turno grupal (turnos-grupales.ts): cuántas personas entran en cada
   * horario. Sin capacidad es un turno individual.
   */
  @IsOptional()
  @IsInt({ message: 'La capacidad tiene que ser un número entero.' })
  @Min(CAPACIDAD_MIN)
  @Max(CAPACIDAD_MAX)
  capacidad?: number;

  /** Los horarios fijos del turno grupal; normalizarTipoEvento exige al menos uno si hay capacidad. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_HORARIOS_GRUPALES)
  @ValidateNested({ each: true })
  @Type(() => HorarioGrupalDto)
  horarios?: HorarioGrupalDto[];
}

/** Una franja de atención del local: un día y su horario. */
export class FranjaLocalDto {
  @IsIn(DIAS_SEMANA)
  dia!: DiaSemana;

  @Matches(HORA_HHMM)
  desde!: string;

  @Matches(HORA_HHMM)
  hasta!: string;
}

/**
 * El horario de atención que pide el onboarding (LAU-29). Sin `activo` queda
 * activo, como antes del switch "Atender todos los días, todo el día"; con
 * `false` atiende siempre y las franjas quedan guardadas igual. Lo valida
 * normalizarHorarioAtencion (horario-atencion.rules.ts) y se guarda en el
 * usuario, no en el agente.
 */
export class HorarioAtencionOnboardingDto {
  @IsOptional()
  @IsBoolean()
  activo?: boolean;

  @IsArray()
  @ArrayMaxSize(MAX_FRANJAS)
  @ValidateNested({ each: true })
  @Type(() => FranjaLocalDto)
  franjas!: FranjaLocalDto[];

  @IsString()
  @MaxLength(64)
  zona!: string;
}

/** Cómo contactar al negocio fuera del chat (sólo ventas). El formato fino lo mira normalizarContacto. */
export class ContactoNegocioDto {
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(LARGO_MAX_WEB)
  web?: string;

  @IsOptional()
  @Matches(INSTAGRAM)
  instagram?: string;

  @IsOptional()
  @Matches(TELEFONO)
  telefono?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(LARGO_MAX_EMAIL)
  email?: string;
}

/**
 * El local a la calle de un comercio, o dónde da los turnos un asistente de
 * agenda. Que cierre después de abrir, que las franjas de un día no se pisen
 * y lo que exige cada tipo de asistente lo mira normalizarLocal (local.ts).
 */
export class LocalPresencialDto {
  @IsBoolean()
  tieneLocal!: boolean;

  /** Sólo agenda: local o consultorio, o su casa. Ventas lo descarta. */
  @IsOptional()
  @IsIn(TIPOS_LUGAR)
  lugar?: TipoLugar;

  @IsOptional()
  @IsString()
  @MinLength(LARGO_MIN_DIRECCION)
  @MaxLength(LARGO_MAX_DIRECCION)
  direccion?: string;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(LARGO_MAX_ENLACE)
  enlaceUbicacion?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_FRANJAS)
  @ValidateNested({ each: true })
  @Type(() => FranjaLocalDto)
  horarios?: FranjaLocalDto[];

  @IsOptional()
  @IsBoolean()
  retiroEnLocal?: boolean;

  /** Sólo ventas: referencias para llegar. */
  @IsOptional()
  @IsString()
  @MaxLength(LARGO_MAX_COMO_LLEGAR)
  comoLlegar?: string;

  /** Sólo ventas: web, Instagram, teléfono y email del negocio. */
  @IsOptional()
  @ValidateNested()
  @Type(() => ContactoNegocioDto)
  contacto?: ContactoNegocioDto;
}

export class GenerateAgentDto {
  @IsIn(TIPOS_TITULAR)
  tipoTitular!: TipoTitular;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  nombreTitular!: string;

  @IsIn(TIPOS_USO)
  tipoUso!: TipoUso;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => TipoEventoDto)
  tiposEvento!: TipoEventoDto[];

  @Matches(HORA_HHMM, { message: 'horaDesde tiene que ser "HH:MM" en formato 24hs.' })
  horaDesde!: string;

  @Matches(HORA_HHMM, { message: 'horaHasta tiene que ser "HH:MM" en formato 24hs.' })
  horaHasta!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(40)
  nombreBot!: string;

  /** El paso "Dónde atendés" (LAU-17). Sin él (un cliente viejo de la API) no se pisa lo guardado. */
  @IsOptional()
  @ValidateNested()
  @Type(() => LocalPresencialDto)
  local?: LocalPresencialDto;

  /** El paso "Cuándo atiende" (LAU-29). Sin él no se toca el horario de la cuenta. */
  @IsOptional()
  @ValidateNested()
  @Type(() => HorarioAtencionOnboardingDto)
  horarioAtencion?: HorarioAtencionOnboardingDto;
}

/** Un dato que el asistente de ventas le pide al cliente (datos-cliente.rules.ts). */
export class CampoClienteDto {
  @IsIn(TIPOS_CAMPO)
  tipo!: TipoCampo;

  /**
   * Obligatoria sólo para los personalizados (la de los estándar es fija y se
   * descarta), pero acotada siempre: nada grande cruza la validación.
   */
  @ValidateIf((campo: CampoClienteDto) => campo.tipo === 'personalizado' || campo.etiqueta !== undefined)
  @IsString()
  @MaxLength(LARGO_MAX_ETIQUETA)
  @ValidateBy({
    name: 'etiquetaSinDocumento',
    validator: {
      validate: (valor: unknown) => typeof valor !== 'string' || !esEtiquetaDeDocumento(valor),
      defaultMessage: () => 'El asistente no puede pedir el DNI ni otros documentos de identidad.',
    },
  })
  etiqueta?: string;

  @IsBoolean()
  obligatorio!: boolean;
}

/** Body de `POST /agents/generate-ventas`: el onboarding del asistente de ventas. */
export class GenerarAgenteVentasDto {
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  nombreTitular!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(40)
  nombreBot!: string;

  /** Qué vende: productos o servicios (rubro.rules.ts). Sin esto, productos, como siempre. */
  @IsOptional()
  @IsIn(RUBROS)
  rubro?: Rubro;

  /** Paso opcional del onboarding: sin esto el asistente sólo pide el nombre. */
  @IsOptional()
  @IsBoolean()
  haceEnvios?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_CAMPOS)
  @ValidateNested({ each: true })
  @Type(() => CampoClienteDto)
  datosCliente?: CampoClienteDto[];

  /** Cómo identifica al cliente. Sin esto queda el nombre, como siempre. */
  @IsOptional()
  @IsIn(IDENTIFICADORES_CLIENTE)
  identificadorCliente?: IdentificadorCliente;

  /** El paso "Tu local". Sin él (un cliente viejo de la API) el local queda sin cargar. */
  @IsOptional()
  @ValidateNested()
  @Type(() => LocalPresencialDto)
  local?: LocalPresencialDto;

  /** El paso "Cuándo atiende" (LAU-29). Sin él no se toca el horario de la cuenta. */
  @IsOptional()
  @ValidateNested()
  @Type(() => HorarioAtencionOnboardingDto)
  horarioAtencion?: HorarioAtencionOnboardingDto;
}

/** Body de `PUT /agents/me/datos-cliente`: reemplaza la configuración entera. */
export class ActualizarDatosClienteDto {
  @IsBoolean()
  haceEnvios!: boolean;

  @IsArray()
  @ArrayMaxSize(MAX_CAMPOS)
  @ValidateNested({ each: true })
  @Type(() => CampoClienteDto)
  datosCliente!: CampoClienteDto[];

  /** Opcional para no romper clientes viejos: sin esto no se toca. */
  @IsOptional()
  @IsIn(IDENTIFICADORES_CLIENTE)
  identificadorCliente?: IdentificadorCliente;
}

/** Body de `PUT /agents/me/local`: reemplaza los datos del local enteros. */
export class ActualizarLocalDto {
  @ValidateNested()
  @Type(() => LocalPresencialDto)
  local!: LocalPresencialDto;
}

/** Body de `PUT /agents/me/tipos-evento`: reemplaza la lista entera de tipos de turno. */
export class ActualizarTiposEventoDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => TipoEventoDto)
  tiposEvento!: TipoEventoDto[];

  /** La franja de los turnos, "HH:MM". Sin ella queda la guardada. */
  @IsOptional()
  @Matches(HORA_HHMM, { message: 'horaDesde tiene que ser "HH:MM" en formato 24hs.' })
  horaDesde?: string;

  @IsOptional()
  @Matches(HORA_HHMM, { message: 'horaHasta tiene que ser "HH:MM" en formato 24hs.' })
  horaHasta?: string;
}

/** Body de `PUT /agents/me/asistentes`: los prendidos y cuál atiende cuando no queda claro. */
export class ActualizarAsistentesDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Dejá al menos un asistente prendido.' })
  @ArrayMaxSize(ASISTENTES.length)
  @IsIn(ASISTENTES, { each: true })
  asistentes!: Asistente[];

  @IsOptional()
  @IsIn(ASISTENTES)
  porDefecto?: Asistente | null;
}

/** Un mensaje de /asistente. El largo fino (400 después de recortar) lo mira normalizarMensajes. */
export class MensajeDto {
  @IsIn(MODOS_MENSAJE)
  modo!: ModoMensaje;

  @IsString()
  @MaxLength(1000)
  texto!: string;

  /** Sólo en la lista de productos: si sale con la foto de cada uno (normalizarMensajes lo controla). */
  @IsOptional()
  @IsBoolean()
  fotos?: boolean;
}

/**
 * Body de `PUT /agents/me/mensajes`: los mensajes que el dueño escribió a mano.
 * Una propiedad por clave de CLAVES_MENSAJE; la que no viene no se toca.
 */
export class ActualizarMensajesDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => MensajeDto)
  saludo?: MensajeDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => MensajeDto)
  linkPago?: MensajeDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => MensajeDto)
  sinProductos?: MensajeDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => MensajeDto)
  pagoAprobado?: MensajeDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => MensajeDto)
  horarioOcupado?: MensajeDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => MensajeDto)
  listadoProductos?: MensajeDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => MensajeDto)
  detalleProducto?: MensajeDto;
}

/** Vista pública del agente: nunca incluye el systemPrompt (config interna del bot). */
export type AgentPublico = Pick<
  Agent,
  | 'id'
  | 'tipoUso'
  | 'descripcion'
  | 'tipoTitular'
  | 'nombreTitular'
  | 'nombreBot'
  | 'horaDesde'
  | 'horaHasta'
  | 'allowedActions'
  | 'createdAt'
  | 'updatedAt'
  | 'haceEnvios'
> & {
  tiposEvento: TipoEvento[];
  tipoAsistente: TipoAsistente;
  mensajes: MensajesAgente;
  local: LocalPresencial | null;
  datosCliente: CampoCliente[];
  identificadorCliente: IdentificadorCliente;
};

export function aAgentPublico(agent: Agent): AgentPublico {
  return {
    id: agent.id,
    tipoUso: agent.tipoUso,
    tipoAsistente: tipoAsistenteDe(agent),
    descripcion: agent.descripcion,
    tipoTitular: agent.tipoTitular,
    nombreTitular: agent.nombreTitular,
    nombreBot: agent.nombreBot,
    horaDesde: agent.horaDesde,
    horaHasta: agent.horaHasta,
    tiposEvento: leerTiposEvento(agent),
    haceEnvios: agent.haceEnvios,
    datosCliente: leerConfigDatosCliente(agent).campos,
    identificadorCliente: leerConfigDatosCliente(agent).identificador,
    mensajes: leerMensajes(agent),
    local: leerLocal(agent, tipoAsistenteDe(agent)),
    allowedActions: agent.allowedActions,
    createdAt: agent.createdAt,
    updatedAt: agent.updatedAt,
  };
}

export type TipoEvento = {
  nombre: string;
  duracionMin: number;
  precio?: number;
  /** Sólo en los turnos grupales, siempre junto con `horarios`. */
  capacidad?: number;
  horarios?: HorarioGrupal[];
};

/**
 * `Agent.tiposEvento` es una columna Json, así que Prisma la tipa como
 * `JsonValue`: hay que validar la forma antes de usarla en vez de castear.
 */
export function leerTiposEvento(agent: Pick<Agent, 'tiposEvento'>): TipoEvento[] {
  if (!Array.isArray(agent.tiposEvento)) return [];
  return agent.tiposEvento.flatMap((item) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return [];
    const registro = item as Record<string, unknown>;
    const { nombre, duracionMin, precio } = registro;
    if (typeof nombre !== 'string' || typeof duracionMin !== 'number') return [];
    // `precio` es opcional y llega de un Json: uno inválido se descarta, no rompe el tipo de turno.
    const precioValido = typeof precio === 'number' && Number.isFinite(precio) && precio >= 0;
    // Lo mismo con la parte grupal: si no tiene la forma esperada, el tipo queda individual.
    const grupal = leerGrupal(registro, duracionMin);
    return [{ nombre, duracionMin, ...(precioValido ? { precio } : {}), ...grupal }];
  });
}
