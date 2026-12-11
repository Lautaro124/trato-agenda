import { tipoAsistenteDe } from '../agents/agent-catalog.js';
import type { User } from '../generated/prisma/client.js';
import type { MiembroDeSesion, Permisos } from '../equipo/permisos.js';
import { tutorialesVistos, type Tutorial } from './tutoriales.js';

/** Datos que devuelve Google después del consentimiento. */
export type PerfilGoogle = {
  googleId: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  refreshToken?: string;
};

/**
 * Payload de los JWT propios: nada sensible, sólo para identificar al usuario.
 * `tipo` separa la sesión de los tokens cortos de un paso intermedio (el alta
 * por WhatsApp antes de escanear, o conectar Google a una cuenta existente):
 * esos nunca valen como sesión.
 */
export type JwtPayload = {
  sub: string;
  email?: string | null;
  tipo?: 'alta' | 'conectar';
  /**
   * `User.sesionVersion` al emitir la sesión. Las sesiones firmadas antes de
   * que existiera no lo traen y cuentan como 0: siguen valiendo hasta el
   * primer cambio de contraseña o logout, que las invalida.
   */
  sv?: number;
  /**
   * Sesión de un miembro del equipo (src/equipo/): `sub` es la cuenta del
   * dueño y `sv` la `sesionVersion` del miembro, no la del dueño.
   */
  mid?: string;
};

/** Vista pública del usuario: nunca incluye el refresh token de Google. */
export type UsuarioPublico = Pick<User, 'id' | 'email' | 'name' | 'avatarUrl' | 'phoneNumber' | 'emailRecuperacion'> & {
  calendario: 'google' | 'local';
  /** Nunca el hash: sólo si hay una contraseña puesta. */
  tienePassword: boolean;
  /** Cuenta de WhatsApp (sin Google) que todavía no eligió contraseña. */
  debePonerPassword: boolean;
  /** Qué hace su asistente (define la navegación del panel); null sin onboarding. */
  tipoAsistente: 'agenda' | 'ventas' | null;
  /** Recorridos guiados ya vistos: la web no los vuelve a abrir solos. */
  tutorialesVistos: Tutorial[];
  /** Si la API puede mandar emails y la cuenta tiene WhatsApp: sin eso la web no ofrece sumar uno de recuperación. */
  puedeSumarEmailRecuperacion: boolean;
  /**
   * Cuenta de WhatsApp sin Google ni email de recuperación: su único camino
   * para recuperar el acceso es la sesión de Baileys. La web le muestra el
   * aviso para sumar un email (LAU-109).
   */
  debeSumarEmailRecuperacion: boolean;
  /** Cuenta vieja que vincula por QR o código; las nuevas sólo conectan por la API oficial. */
  vinculaConBaileys: boolean;
  /** Puede entrar al panel de administrador (ADMIN_EMAILS). Sólo muestra el acceso: la API lo vuelve a chequear. */
  esAdmin: boolean;
  /** La sesión es de un empleado: qué rol tiene y qué secciones ve. Null para el dueño. */
  miembro: { nombre: string; email: string; rol: string; permisos: Permisos } | null;
};

/**
 * Las cuentas creadas sólo con WhatsApp entran con número + contraseña, así
 * que una que no la tiene la tiene que elegir. Las de Google no la necesitan.
 */
export function debePonerPassword(user: Pick<User, 'googleId' | 'phoneNumber' | 'passwordHash'>): boolean {
  return user.googleId === null && user.phoneNumber !== null && user.passwordHash === null;
}

/** Ver `UsuarioPublico.debeSumarEmailRecuperacion`. */
export function debeSumarEmailRecuperacion(
  user: Pick<User, 'googleId' | 'phoneNumber' | 'emailRecuperacion'>,
  emailDisponible: boolean,
): boolean {
  return emailDisponible && user.googleId === null && user.phoneNumber !== null && user.emailRecuperacion === null;
}

export function aUsuarioPublico(
  user: User,
  agent: { tipoAsistente: string } | null = null,
  { emailDisponible = false, esAdmin = false }: { emailDisponible?: boolean; esAdmin?: boolean } = {},
): UsuarioPublico {
  const tipoAsistente = agent ? tipoAsistenteDe(agent) : null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatarUrl: user.avatarUrl,
    phoneNumber: user.phoneNumber,
    emailRecuperacion: user.emailRecuperacion,
    calendario: user.calendario === 'local' ? 'local' : 'google',
    tienePassword: user.passwordHash !== null,
    debePonerPassword: debePonerPassword(user),
    tipoAsistente,
    tutorialesVistos: tutorialesVistos(user.tutorialesVistos),
    puedeSumarEmailRecuperacion: emailDisponible && user.phoneNumber !== null,
    debeSumarEmailRecuperacion: debeSumarEmailRecuperacion(user, emailDisponible),
    vinculaConBaileys: user.vinculaConBaileys,
    esAdmin,
    miembro: null,
  };
}

/**
 * Lo que ve un miembro del equipo de la cuenta: lo necesario para la
 * navegación, sin los datos de contacto ni el acceso del dueño.
 */
export function aUsuarioPublicoDeMiembro(
  user: User,
  agent: { tipoAsistente: string } | null,
  miembro: MiembroDeSesion,
): UsuarioPublico {
  return {
    ...aUsuarioPublico(user, agent),
    email: null,
    name: miembro.nombre,
    avatarUrl: null,
    phoneNumber: null,
    emailRecuperacion: null,
    tienePassword: true,
    debePonerPassword: false,
    puedeSumarEmailRecuperacion: false,
    debeSumarEmailRecuperacion: false,
    esAdmin: false,
    miembro: { nombre: miembro.nombre, email: miembro.email, rol: miembro.rol, permisos: miembro.permisos },
  };
}

/** A dónde manda el front después de cualquier login. */
export type DestinoTrasLogin = '/inicio' | '/contanos' | '/contrasena' | '/admin/novedades';
