import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ImagenInvalidaError, procesarImagen } from '../comercio/imagenes.rules.js';
import type { Env } from '../config/env.js';
import { EmailService } from '../email/email.service.js';
import { Prisma, type User } from '../generated/prisma/client.js';
import { NovedadesService } from '../novedades/novedades.service.js';
import { renderNovedades, type EdicionNovedades, type EmailRenderizado } from '../novedades/plantilla.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ContenidoInvalidoError,
  contenidoVacio,
  faltantes,
  normalizarContenido,
  RUTA_IMAGENES,
} from './novedades.rules.js';

export type EstadoEdicion = 'borrador' | 'enviando' | 'enviada' | 'cancelada';

export type ResumenEdicion = {
  id: string;
  estado: EstadoEdicion;
  asunto: string;
  total: number;
  enviados: number;
  fallidos: number;
  envioIniciadoAt: Date | null;
  envioTerminadoAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type DetalleEdicion = ResumenEdicion & { contenido: EdicionNovedades; faltantes: string[] };

/** Quiénes reciben las novedades: cuentas de Google que no se dieron de baja (ver /privacidad). */
export const DESTINATARIOS: Prisma.UserWhereInput = {
  email: { not: null },
  googleId: { not: null },
  novedadesBajaAt: null,
};

/**
 * Y los miembros de un equipo que ya eligieron su contraseña (el email es
 * suyo y lo usan para entrar) y no se dieron de baja. Una invitación sin
 * aceptar no cuenta: es sólo un email que escribió el dueño.
 */
export const MIEMBROS_DESTINATARIOS: Prisma.MiembroEquipoWhereInput = {
  passwordHash: { not: null },
  novedadesBajaAt: null,
};

type Cliente = Pick<Prisma.TransactionClient, 'user' | 'miembroEquipo'>;

/**
 * Los destinatarios de ahora. Un miembro con el mismo email que una cuenta
 * que ya las recibe no se suma: a nadie le llega dos veces la misma edición.
 */
async function elegirDestinatarios(db: Cliente): Promise<{ userIds: string[]; miembroIds: string[] }> {
  const [usuarios, miembros] = await Promise.all([
    db.user.findMany({ where: DESTINATARIOS, select: { id: true, email: true } }),
    db.miembroEquipo.findMany({ where: MIEMBROS_DESTINATARIOS, select: { id: true, email: true } }),
  ]);
  const yaReciben = new Set(usuarios.map((u) => u.email?.toLowerCase()));
  return {
    userIds: usuarios.map((u) => u.id),
    miembroIds: miembros.filter((m) => !yaReciben.has(m.email.toLowerCase())).map((m) => m.id),
  };
}

const SELECT_RESUMEN = {
  id: true,
  estado: true,
  contenido: true,
  total: true,
  enviados: true,
  fallidos: true,
  envioIniciadoAt: true,
  envioTerminadoAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

type FilaEdicion = Prisma.EdicionNovedadesGetPayload<{ select: typeof SELECT_RESUMEN }>;

/** El JSON guardado ya pasó por normalizarContenido; si no se puede leer, se trata como vacío. */
function leerContenido(valor: Prisma.JsonValue, apiPublica: string): EdicionNovedades {
  try {
    return normalizarContenido(valor, apiPublica);
  } catch {
    return contenidoVacio();
  }
}

/**
 * Lo que se puede previsualizar de un borrador a medio hacer: sin links ni
 * capturas incompletas, y con una novedad de muestra si todavía no hay
 * ninguna. Nunca se usa para mandar.
 */
function paraVistaPrevia(c: EdicionNovedades): EdicionNovedades {
  const novedades = c.novedades.map((n) => ({
    titulo: n.titulo || 'Título de la novedad',
    descripcion: n.descripcion || 'Descripción de la novedad.',
    ...(n.imagen?.url ? { imagen: n.imagen } : {}),
    ...(n.enlace?.url && n.enlace.texto ? { enlace: n.enlace } : {}),
  }));
  return {
    asunto: c.asunto || '(Sin asunto)',
    preheader: c.preheader,
    titulo: c.titulo || 'Título del email',
    intro: c.intro,
    novedades:
      novedades.length > 0 ? novedades : [{ titulo: 'Tu primera novedad', descripcion: 'Agregá una novedad para verla acá.' }],
    ...(c.boton?.url && c.boton.texto ? { boton: c.boton } : {}),
  };
}

/**
 * Ediciones del email de novedades, desde el panel de administrador. El envío
 * a todos lo hace NovedadesEnvioService de a poco; acá sólo se encola.
 */
@Injectable()
export class AdminNovedadesService {
  private readonly logger = new Logger(AdminNovedadesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
    private readonly emails: EmailService,
    private readonly novedades: NovedadesService,
  ) {}

  private apiPublica(): string {
    return this.config.get('API_PUBLIC_URL', { infer: true });
  }

  private normalizar(valor: unknown): EdicionNovedades {
    try {
      return normalizarContenido(valor ?? contenidoVacio(), this.apiPublica());
    } catch (error) {
      if (error instanceof ContenidoInvalidoError) throw new BadRequestException(error.message);
      throw error;
    }
  }

  private resumen(fila: FilaEdicion): ResumenEdicion {
    const { contenido, estado, ...resto } = fila;
    return { ...resto, estado: estado as EstadoEdicion, asunto: leerContenido(contenido, this.apiPublica()).asunto };
  }

  private detalle(fila: FilaEdicion): DetalleEdicion {
    const contenido = leerContenido(fila.contenido, this.apiPublica());
    return { ...this.resumen(fila), contenido, faltantes: faltantes(contenido) };
  }

  private async buscar(id: string): Promise<FilaEdicion> {
    const fila = await this.prisma.edicionNovedades.findUnique({ where: { id }, select: SELECT_RESUMEN });
    if (!fila) throw new NotFoundException('No existe esa edición.');
    return fila;
  }

  async listar(): Promise<ResumenEdicion[]> {
    const filas = await this.prisma.edicionNovedades.findMany({ orderBy: { createdAt: 'desc' }, select: SELECT_RESUMEN, take: 100 });
    return filas.map((f) => this.resumen(f));
  }

  async obtener(id: string): Promise<DetalleEdicion> {
    return this.detalle(await this.buscar(id));
  }

  /** Vacía o con el contenido de otra (duplicar). */
  async crear(contenido: unknown): Promise<DetalleEdicion> {
    const fila = await this.prisma.edicionNovedades.create({
      data: { contenido: this.normalizar(contenido) as unknown as Prisma.InputJsonValue },
      select: SELECT_RESUMEN,
    });
    return this.detalle(fila);
  }

  async guardar(id: string, contenido: unknown): Promise<DetalleEdicion> {
    const normalizado = this.normalizar(contenido);
    const { count } = await this.prisma.edicionNovedades.updateMany({
      where: { id, estado: 'borrador' },
      data: { contenido: normalizado as unknown as Prisma.InputJsonValue },
    });
    if (count === 0) {
      await this.buscar(id);
      throw new ConflictException('Esta edición ya se mandó: no se puede editar. Duplicala para armar otra.');
    }
    return this.obtener(id);
  }

  async borrar(id: string): Promise<void> {
    const { count } = await this.prisma.edicionNovedades.deleteMany({ where: { id, estado: 'borrador' } });
    if (count === 0) {
      await this.buscar(id);
      throw new ConflictException('Sólo se pueden borrar los borradores.');
    }
  }

  vistaPrevia(contenido: unknown, admin: Pick<User, 'id' | 'name'>): EmailRenderizado {
    const c = paraVistaPrevia(this.normalizar(contenido));
    return renderNovedades(
      c,
      { nombre: admin.name, urlBaja: this.novedades.urlsDeBaja({ tipo: 'cuenta', id: admin.id }).pagina },
      { origenesHttp: this.novedades.origenesHttp(), urlLogo: this.novedades.urlLogo() },
    );
  }

  async destinatarios(): Promise<{ total: number }> {
    const { userIds, miembroIds } = await elegirDestinatarios(this.prisma);
    return { total: userIds.length + miembroIds.length };
  }

  private exigirCompleta(c: EdicionNovedades): void {
    const faltan = faltantes(c);
    if (faltan.length > 0) throw new UnprocessableEntityException(`Falta completar: ${faltan.join(', ')}.`);
  }

  /** Sólo al email de Google del admin, con su propio link de baja. */
  async prueba(id: string, admin: Pick<User, 'id' | 'name' | 'email'>): Promise<void> {
    if (!admin.email) throw new UnprocessableEntityException('Tu cuenta no tiene email de Google.');
    if (!this.emails.disponible()) throw new ServiceUnavailableException('El envío de emails no está configurado.');
    const contenido = (await this.obtener(id)).contenido;
    this.exigirCompleta(contenido);
    const urls = this.novedades.urlsDeBaja({ tipo: 'cuenta', id: admin.id });
    const email = renderNovedades(
      contenido,
      { nombre: admin.name, urlBaja: urls.pagina },
      { origenesHttp: this.novedades.origenesHttp(), urlLogo: this.novedades.urlLogo() },
    );
    const ok = await this.emails.enviar({
      para: admin.email,
      asunto: `[Prueba] ${email.asunto}`,
      texto: email.texto,
      html: email.html,
      encabezados: encabezadosDeBaja(urls.unClic),
    });
    if (!ok) throw new ServiceUnavailableException('No se pudo mandar la prueba. Revisá la configuración del SMTP.');
  }

  /**
   * Encola el envío a todos los destinatarios de ahora. El cambio de estado es
   * condicional: dos clics a la vez no encolan dos veces.
   */
  async enviar(id: string): Promise<DetalleEdicion> {
    if (!this.emails.disponible()) throw new ServiceUnavailableException('El envío de emails no está configurado.');
    this.exigirCompleta((await this.obtener(id)).contenido);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.edicionNovedades.updateMany({
        where: { id, estado: 'borrador' },
        data: { estado: 'enviando', envioIniciadoAt: new Date() },
      });
      if (count === 0) throw new ConflictException('Esta edición ya se mandó o se está mandando.');
      const { userIds, miembroIds } = await elegirDestinatarios(tx);
      const total = userIds.length + miembroIds.length;
      if (total === 0) throw new UnprocessableEntityException('No hay nadie para mandarle las novedades.');
      await tx.envioNovedad.createMany({
        data: [
          ...userIds.map((userId) => ({ edicionId: id, userId })),
          ...miembroIds.map((miembroId) => ({ edicionId: id, miembroId })),
        ],
        skipDuplicates: true,
      });
      await tx.edicionNovedades.update({ where: { id }, data: { total } });
    });
    this.logger.log(`Edición de novedades ${id} encolada.`);
    return this.obtener(id);
  }

  /** Lo ya mandado queda mandado; los pendientes no salen. */
  async cancelar(id: string): Promise<DetalleEdicion> {
    const { count } = await this.prisma.edicionNovedades.updateMany({
      where: { id, estado: 'enviando' },
      data: { estado: 'cancelada', envioTerminadoAt: new Date() },
    });
    if (count === 0) {
      await this.buscar(id);
      throw new ConflictException('Esta edición no se está mandando.');
    }
    this.logger.log(`Envío de la edición de novedades ${id} cancelado.`);
    return this.obtener(id);
  }

  async subirImagen(archivo: Buffer): Promise<{ id: string; url: string }> {
    let imagen;
    try {
      imagen = await procesarImagen(archivo);
    } catch (error) {
      if (error instanceof ImagenInvalidaError) throw new UnprocessableEntityException(error.message);
      throw error;
    }
    const { id } = await this.prisma.imagenNovedad.create({
      data: { datos: new Uint8Array(imagen.datos), ancho: imagen.ancho, alto: imagen.alto },
      select: { id: true },
    });
    return { id, url: `${this.apiPublica()}${RUTA_IMAGENES}${id}` };
  }
}

/** Baja en un clic (RFC 8058): Gmail muestra "Anular suscripción" al lado del remitente. */
export function encabezadosDeBaja(urlUnClic: string): Record<string, string> {
  return { 'List-Unsubscribe': `<${urlUnClic}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
}
