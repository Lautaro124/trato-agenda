import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Limitador } from '../auth/limitador.js';
import { HASH_FALSO, hashearPassword, passwordCorrecta } from '../auth/password.js';
import type { Env } from '../config/env.js';
import { EmailService } from '../email/email.service.js';
import { Prisma, type MiembroEquipo } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CLAVES_ROL, ROLES, normalizarPermisos, permisosDeRol, type Permisos, type RolEquipo } from './permisos.js';

const SIETE_DIAS_MS = 7 * 24 * 60 * 60 * 1000;
const QUINCE_MINUTOS_MS = 15 * 60 * 1000;
const UNA_HORA_MS = 60 * 60 * 1000;

/** Tope por cuenta: no es un límite del plan, es para que nadie llene la tabla. */
export const MAX_MIEMBROS = 50;

const RECHAZO_LOGIN = 'El email o la contraseña no son correctos.';
const INVITACION_INVALIDA = 'El link no es válido o ya venció. Pedile uno nuevo a quien te invitó.';

export type EstadoMiembro = 'pendiente' | 'activo';

export type MiembroPublico = {
  id: string;
  nombre: string;
  email: string;
  rol: string;
  estado: EstadoMiembro;
  ultimoAccesoAt: Date | null;
  createdAt: Date;
};

export type RolPublico = { clave: RolEquipo; nombre: string; permisos: Permisos; personalizado: boolean };

export type LinkDeAcceso = { link: string; venceAt: Date; emailEnviado: boolean };

function hashDeToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function aMiembroPublico(m: MiembroEquipo): MiembroPublico {
  return {
    id: m.id,
    nombre: m.nombre,
    email: m.email,
    rol: m.rol,
    estado: m.passwordHash === null ? 'pendiente' : 'activo',
    ultimoAccesoAt: m.ultimoAccesoAt,
    createdAt: m.createdAt,
  };
}

/**
 * El equipo de una cuenta: el dueño suma empleados con un rol y les manda un
 * link de un solo uso para elegir su contraseña (por email o copiándolo). El
 * mismo link restablece el acceso. Los empleados entran con email +
 * contraseña; los permisos y la sesión viven en AuthService.sesionDe.
 *
 * Los tokens nunca se guardan: sólo su SHA-256 (son 32 bytes al azar, no hace
 * falta un hash lento). Ni el email ni el token van a los logs.
 */
@Injectable()
export class EquipoService {
  private readonly loginPorEmail = new Limitador(10, QUINCE_MINUTOS_MS);
  private readonly publicoPorIp = new Limitador(30, UNA_HORA_MS);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emails: EmailService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  emailDisponible(): boolean {
    return this.emails.disponible();
  }

  async listar(userId: string): Promise<{ miembros: MiembroPublico[]; roles: RolPublico[] }> {
    const [miembros, guardados] = await Promise.all([
      this.prisma.miembroEquipo.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
      this.prisma.permisosRolEquipo.findMany({ where: { userId } }),
    ]);
    const porRol = new Map(guardados.map((g) => [g.rol, g.permisos]));
    return {
      miembros: miembros.map(aMiembroPublico),
      roles: CLAVES_ROL.map((clave) => ({
        clave,
        nombre: ROLES[clave].nombre,
        permisos: permisosDeRol(clave, porRol.get(clave)),
        personalizado: porRol.has(clave),
      })),
    };
  }

  async invitar(
    owner: { id: string; name: string | null },
    datos: { nombre: string; email: string; rol: RolEquipo; enviarEmail: boolean },
  ): Promise<{ miembro: MiembroPublico } & LinkDeAcceso> {
    const cantidad = await this.prisma.miembroEquipo.count({ where: { userId: owner.id } });
    if (cantidad >= MAX_MIEMBROS) {
      throw new BadRequestException(`Tu equipo ya tiene ${MAX_MIEMBROS} personas, el máximo.`);
    }
    let miembro: MiembroEquipo;
    try {
      miembro = await this.prisma.miembroEquipo.create({
        data: { userId: owner.id, nombre: datos.nombre.trim(), email: datos.email.trim().toLowerCase(), rol: datos.rol },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Ese email ya está en un equipo. Usá otro.');
      }
      throw error;
    }
    const link = await this.nuevoLink(miembro, owner, datos.enviarEmail);
    return { miembro: aMiembroPublico(miembro), ...link };
  }

  async actualizar(userId: string, id: string, datos: { nombre?: string; rol?: RolEquipo }): Promise<MiembroPublico> {
    await this.delDueno(userId, id);
    const miembro = await this.prisma.miembroEquipo.update({
      where: { id },
      data: { ...(datos.nombre !== undefined ? { nombre: datos.nombre.trim() } : {}), ...(datos.rol ? { rol: datos.rol } : {}) },
    });
    return aMiembroPublico(miembro);
  }

  /** Lo saca del equipo: sus sesiones dejan de valer en la próxima request. */
  async quitar(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.miembroEquipo.deleteMany({ where: { id, userId } });
    if (count === 0) throw new NotFoundException('No encontramos a esa persona en tu equipo.');
  }

  /** Un link nuevo para entrar la primera vez o restablecer la contraseña. Anula los anteriores. */
  async regenerarLink(owner: { id: string; name: string | null }, id: string, enviarEmail: boolean): Promise<LinkDeAcceso> {
    const miembro = await this.delDueno(owner.id, id);
    return this.nuevoLink(miembro, owner, enviarEmail);
  }

  async guardarPermisosDeRol(userId: string, rol: RolEquipo, permisos: unknown): Promise<Permisos> {
    const limpios = normalizarPermisos(permisos);
    await this.prisma.permisosRolEquipo.upsert({
      where: { userId_rol: { userId, rol } },
      create: { userId, rol, permisos: limpios },
      update: { permisos: limpios },
    });
    return limpios;
  }

  async restaurarRol(userId: string, rol: RolEquipo): Promise<Permisos> {
    await this.prisma.permisosRolEquipo.deleteMany({ where: { userId, rol } });
    return permisosDeRol(rol, undefined);
  }

  /** Lo que muestra la pantalla del link antes de elegir la contraseña. */
  async verInvitacion(token: string, ip: string): Promise<{ nombre: string; email: string; cuenta: string | null }> {
    this.limitarPublico(ip);
    const invitacion = await this.invitacionVigente(token);
    return {
      nombre: invitacion.miembro.nombre,
      email: invitacion.miembro.email,
      cuenta: invitacion.miembro.user.name,
    };
  }

  /**
   * Usa el link: guarda la contraseña y sube la versión de sesión (si era un
   * restablecimiento, cierra las sesiones de antes). El link se marca usado en
   * la misma transacción y sólo si seguía sin usar: dos envíos a la vez no
   * pasan los dos.
   */
  async aceptarInvitacion(token: string, password: string, ip: string): Promise<MiembroEquipo> {
    this.limitarPublico(ip);
    const invitacion = await this.invitacionVigente(token);
    const passwordHash = await hashearPassword(password);
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.invitacionEquipo.updateMany({
        where: { id: invitacion.id, usadaAt: null },
        data: { usadaAt: new Date() },
      });
      if (count === 0) throw new BadRequestException(INVITACION_INVALIDA);
      await tx.invitacionEquipo.deleteMany({ where: { miembroId: invitacion.miembroId, usadaAt: null } });
      return tx.miembroEquipo.update({
        where: { id: invitacion.miembroId },
        data: { passwordHash, sesionVersion: { increment: 1 }, ultimoAccesoAt: new Date() },
      });
    });
  }

  /** Siempre el mismo 401 y siempre scrypt: ni el mensaje ni el tiempo dicen qué emails existen. */
  async entrar(email: string, password: string, ip: string): Promise<MiembroEquipo> {
    const clave = email.trim().toLowerCase();
    const limitaIp = this.config.get('NODE_ENV', { infer: true }) === 'production';
    if ((limitaIp && !this.publicoPorIp.permitir(ip)) || !this.loginPorEmail.permitir(clave)) {
      throw new HttpException('Demasiados intentos: probá en unos minutos.', HttpStatus.TOO_MANY_REQUESTS);
    }
    const miembro = await this.prisma.miembroEquipo.findUnique({ where: { email: clave } });
    const correcta = await passwordCorrecta(password, miembro?.passwordHash ?? HASH_FALSO);
    if (!miembro || !miembro.passwordHash || !correcta) throw new UnauthorizedException(RECHAZO_LOGIN);
    return this.prisma.miembroEquipo.update({ where: { id: miembro.id }, data: { ultimoAccesoAt: new Date() } });
  }

  private limitarPublico(ip: string): void {
    if (this.config.get('NODE_ENV', { infer: true }) !== 'production') return;
    if (!this.publicoPorIp.permitir(ip)) {
      throw new HttpException('Demasiados intentos: probá en unos minutos.', HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  private async invitacionVigente(token: string) {
    const invitacion = await this.prisma.invitacionEquipo.findUnique({
      where: { tokenHash: hashDeToken(token) },
      include: { miembro: { include: { user: { select: { name: true } } } } },
    });
    if (!invitacion || invitacion.usadaAt !== null || invitacion.expiraAt.getTime() <= Date.now()) {
      throw new BadRequestException(INVITACION_INVALIDA);
    }
    return invitacion;
  }

  private async delDueno(userId: string, id: string): Promise<MiembroEquipo> {
    const miembro = await this.prisma.miembroEquipo.findFirst({ where: { id, userId } });
    if (!miembro) throw new NotFoundException('No encontramos a esa persona en tu equipo.');
    return miembro;
  }

  private async nuevoLink(
    miembro: MiembroEquipo,
    owner: { name: string | null },
    enviarEmail: boolean,
  ): Promise<LinkDeAcceso> {
    const token = randomBytes(32).toString('base64url');
    const venceAt = new Date(Date.now() + SIETE_DIAS_MS);
    await this.prisma.$transaction([
      this.prisma.invitacionEquipo.deleteMany({ where: { miembroId: miembro.id, usadaAt: null } }),
      this.prisma.invitacionEquipo.create({ data: { miembroId: miembro.id, tokenHash: hashDeToken(token), expiraAt: venceAt } }),
    ]);
    // En el fragmento (#): no viaja al servidor de la web ni queda en logs o en el Referer.
    const link = `${this.config.get('FRONTEND_URL', { infer: true })}/invitacion#${token}`;
    const emailEnviado = enviarEmail ? await this.emails.enviar(emailDeInvitacion(miembro, owner, link)) : false;
    return { link, venceAt, emailEnviado };
  }
}

function emailDeInvitacion(miembro: MiembroEquipo, owner: { name: string | null }, link: string) {
  const quien = owner.name ? `${owner.name} te sumó` : 'Te sumaron';
  const rol = ROLES[miembro.rol as RolEquipo]?.nombre ?? miembro.rol;
  return {
    para: miembro.email,
    asunto: 'Te sumaron a un equipo en Trato',
    texto:
      `Hola, ${miembro.nombre}.\n\n${quien} a su equipo en Trato con el rol ${rol}.\n\n` +
      `Para entrar, elegí tu contraseña desde este link (vale 7 días y se usa una sola vez):\n${link}\n\n` +
      'Si no esperabas este email, ignoralo: sin elegir la contraseña no se crea ningún acceso.',
  };
}
