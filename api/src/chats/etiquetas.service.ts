import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  claveDeNombre,
  COLORES_ETIQUETA,
  etiquetasTratoValidas,
  limpiarDescripcionEtiqueta,
  limpiarNombreEtiqueta,
  MAX_ETIQUETAS,
  type ColorEtiqueta,
  type EtiquetaTrato,
} from './etiquetas.rules.js';
import type { CrearEtiquetaDto, EditarEtiquetaDto, EtiquetaChatPublica } from './etiquetas.types.js';

const NOMBRE_REPETIDO = 'Ya tenés una etiqueta con ese nombre.';

/** Una clave guardada que ya no está en la paleta se muestra gris. */
function colorDe(color: string): ColorEtiqueta {
  return (COLORES_ETIQUETA as readonly string[]).includes(color) ? (color as ColorEtiqueta) : 'gris';
}

/** Las etiquetas del dueño, en el orden en que las creó, con cuántos chats las tienen. */
export async function listarEtiquetas(prisma: PrismaService, userId: string): Promise<EtiquetaChatPublica[]> {
  const filas = await prisma.etiquetaChat.findMany({
    where: { userId },
    orderBy: { createdAt: 'asc' },
    select: { id: true, nombre: true, descripcion: true, color: true, _count: { select: { chats: true } } },
  });
  return filas.map((fila) => ({
    id: fila.id,
    nombre: fila.nombre,
    descripcion: fila.descripcion,
    color: colorDe(fila.color),
    chats: fila._count.chats,
  }));
}

/** Los ids que pertenecen al dueño, sin repetir; si alguno no, 400 (nunca se etiqueta con una de otra cuenta). */
export async function etiquetasPropias(prisma: PrismaService, userId: string, etiquetaIds: string[]): Promise<string[]> {
  const unicas = [...new Set(etiquetaIds)];
  if (unicas.length === 0) return [];
  const filas = await prisma.etiquetaChat.findMany({ where: { userId, id: { in: unicas } }, select: { id: true } });
  if (filas.length !== unicas.length) throw new BadRequestException('Alguna etiqueta ya no existe. Recargá la página.');
  return unicas;
}

/** Las etiquetas automáticas de Trato que el dueño prendió para la lista de chats. */
export async function leerEtiquetasTrato(prisma: PrismaService, userId: string): Promise<EtiquetaTrato[]> {
  const fila = await prisma.user.findUnique({ where: { id: userId }, select: { etiquetasTrato: true } });
  return etiquetasTratoValidas(fila?.etiquetasTrato ?? []);
}

/** Las etiquetas manuales de chats del dueño. Todo se filtra por `userId`. */
@Injectable()
export class EtiquetasService {
  constructor(private readonly prisma: PrismaService) {}

  listar(userId: string): Promise<EtiquetaChatPublica[]> {
    return listarEtiquetas(this.prisma, userId);
  }

  trato(userId: string): Promise<EtiquetaTrato[]> {
    return leerEtiquetasTrato(this.prisma, userId);
  }

  /** Guarda qué etiquetas de Trato quedan prendidas y avisa a la lista de chats. */
  async guardarTrato(userId: string, activas: readonly string[]): Promise<EtiquetaTrato[]> {
    const validas = etiquetasTratoValidas(activas);
    await this.prisma.user.update({ where: { id: userId }, data: { etiquetasTrato: validas } });
    await this.prisma.conversation.updateMany({ where: { userId }, data: { updatedAt: new Date() } });
    return validas;
  }

  async crear(userId: string, dto: CrearEtiquetaDto): Promise<EtiquetaChatPublica> {
    const nombre = this.nombreValido(dto.nombre);
    const existentes = await this.prisma.etiquetaChat.findMany({ where: { userId }, select: { id: true, nombre: true } });
    if (existentes.length >= MAX_ETIQUETAS) throw new ConflictException(`Podés tener hasta ${MAX_ETIQUETAS} etiquetas.`);
    if (existentes.some((otra) => claveDeNombre(otra.nombre) === claveDeNombre(nombre))) throw new ConflictException(NOMBRE_REPETIDO);
    const creada = await this.guardando(() =>
      this.prisma.etiquetaChat.create({
        data: { userId, nombre, descripcion: limpiarDescripcionEtiqueta(dto.descripcion), color: dto.color },
      }),
    );
    return { id: creada.id, nombre: creada.nombre, descripcion: creada.descripcion, color: colorDe(creada.color), chats: 0 };
  }

  async editar(userId: string, etiquetaId: string, dto: EditarEtiquetaDto): Promise<EtiquetaChatPublica> {
    await this.delDueno(userId, etiquetaId);
    const data: Prisma.EtiquetaChatUpdateInput = {};
    if (dto.nombre !== undefined) {
      const nombre = this.nombreValido(dto.nombre);
      const otras = await this.prisma.etiquetaChat.findMany({
        where: { userId, NOT: { id: etiquetaId } },
        select: { nombre: true },
      });
      if (otras.some((otra) => claveDeNombre(otra.nombre) === claveDeNombre(nombre))) throw new ConflictException(NOMBRE_REPETIDO);
      data.nombre = nombre;
    }
    if (dto.descripcion !== undefined) data.descripcion = limpiarDescripcionEtiqueta(dto.descripcion);
    if (dto.color !== undefined) data.color = dto.color;
    await this.guardando(() => this.prisma.etiquetaChat.updateMany({ where: { id: etiquetaId, userId }, data }));
    // Los chats que la tienen cambian cómo se ven: se tocan para que el stream de Chats avise.
    await this.tocarChats(userId, etiquetaId);
    const [actualizada] = (await this.listar(userId)).filter((etiqueta) => etiqueta.id === etiquetaId);
    if (!actualizada) throw new NotFoundException('No existe esa etiqueta.');
    return actualizada;
  }

  /** Borrarla la saca de todos los chats; los chats quedan. */
  async borrar(userId: string, etiquetaId: string): Promise<void> {
    await this.delDueno(userId, etiquetaId);
    await this.tocarChats(userId, etiquetaId);
    await this.prisma.etiquetaChat.deleteMany({ where: { id: etiquetaId, userId } });
  }

  private nombreValido(nombre: string): string {
    const limpio = limpiarNombreEtiqueta(nombre);
    if (!limpio) throw new BadRequestException('Poné un nombre para la etiqueta.');
    return limpio;
  }

  private async delDueno(userId: string, etiquetaId: string): Promise<void> {
    const fila = await this.prisma.etiquetaChat.findFirst({ where: { id: etiquetaId, userId }, select: { id: true } });
    if (!fila) throw new NotFoundException('No existe esa etiqueta.');
  }

  private tocarChats(userId: string, etiquetaId: string) {
    return this.prisma.conversation.updateMany({
      where: { userId, etiquetas: { some: { etiquetaId } } },
      data: { updatedAt: new Date() },
    });
  }

  /** Dos guardados a la vez con el mismo nombre: el índice único frena el segundo. */
  private async guardando<T>(guardar: () => Promise<T>): Promise<T> {
    try {
      return await guardar();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException(NOMBRE_REPETIDO);
      throw error;
    }
  }
}
