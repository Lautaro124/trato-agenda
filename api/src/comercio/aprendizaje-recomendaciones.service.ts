import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OpenRouterClient, resumenDeError } from '../agents/openrouter.client.js';
import type { Env } from '../config/env.js';
import type { Prisma } from '../generated/prisma/client.js';
import { avisoRecomendacionActivada } from '../notificaciones/avisos.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { MAX_MENSAJES_A_CLASIFICAR, mensajesParaClasificar } from '../performance/preguntas.rules.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  actualizarReglaAprendida,
  alcanzaParaAutopiloto,
  alcanzaParaSugerir,
  armarPedidoDeNecesidad,
  conHuella,
  DIAS_VENTANA_DETECCION,
  faltantes,
  fueEditada,
  HORAS_PARA_DETECTAR,
  leerEjemplos,
  leerNecesidad,
  leerPedidos,
  MAX_AUTOPILOTO_POR_DIA,
  MAX_CONOCIDAS_EN_PEDIDO,
  MAX_EN_CAMINO_LISTADOS,
  MAX_GRUPOS_EN_CAMINO,
  MAX_SUGERIDAS_PENDIENTES,
  necesidadesDeReglas,
  productosPropuestos,
  reglaPropuesta,
  sumarAlGrupo,
  type NecesidadConocida,
  type ProductoPropuesto,
} from './aprendizaje-recomendaciones.rules.js';
import { MAX_RECOMENDACIONES, type ConfiguracionRecomendaciones, type Recomendacion } from './recomendaciones.rules.js';
import { RecomendacionesService } from './recomendaciones.service.js';
import { aMensajesPublicos } from './ventas.types.js';
import { SOLO_PAGO_UNICO } from './suscripcion-producto.rules.js';

/** Cada cuánto se buscan chats para leer. */
const CADA_MS = 10 * 60 * 1000;
/** Chats por pasada: cada uno es un llamado al modelo. */
export const POR_BARRIDO = 20;
const HORA_MS = 60 * 60 * 1000;
const DIA_MS = 24 * HORA_MS;
const ETAPAS_CON_COMPRA = ['pedido', 'pagado'];
/** Sin compra, sólo los chats que llegaron a ver productos: una consulta suelta casi nunca cuenta una necesidad. */
const ETAPAS_SIN_COMPRA = ['vio_productos', 'eligiendo', 'lista'];

/** Una sugerencia, como la ve el dueño en el panel. */
export type SugerenciaPublica = {
  id: string;
  necesidad: string;
  ejemplos: string[];
  chats: number;
  compras: number;
  productos: ProductoPropuesto[];
  /** La regla que se agrega al aceptarla; null si sus productos ya no están en el catálogo. */
  regla: Recomendacion | null;
};

export type EnCaminoPublico = { id: string; necesidad: string; chats: number; compras: number; faltan: { chats: number; compras: number } };

/** Una regla que nació de una sugerencia aceptada. */
export type ReglaAprendidaPublica = {
  reglaId: string;
  /** "aprendiendo": suma ejemplos y productos de los chats; "editada": el dueño la cambió y ya no se toca. */
  estado: 'aprendiendo' | 'editada';
  /** Quién la aceptó: el dueño o el autopiloto. */
  por: 'dueno' | 'autopiloto';
  chats: number;
  compras: number;
};

export type AprendizajePublico = {
  sugeridas: SugerenciaPublica[];
  enCamino: EnCaminoPublico[];
  aprendidas: ReglaAprendidaPublica[];
  /** Si el autopiloto activa solo las sugerencias con mucha evidencia. */
  autopiloto: boolean;
};

type Chat = { texto: string; ejemplo: string | null; compro: boolean; productos: string[] };

/**
 * Recomendaciones aprendidas de los chats. Fase 1: cuando un chat de ventas
 * compra o se estanca, un llamado al modelo lee su necesidad principal y la
 * suma a un grupo de chats con la misma necesidad. Fase 2: un grupo con
 * evidencia suficiente se le sugiere al dueño como regla, que nace pausada
 * salvo que él la active al aceptarla. Reglas en
 * aprendizaje-recomendaciones.rules.ts.
 *
 * Fase 3: una regla aceptada sigue sumando ejemplos y productos de los chats
 * nuevos hasta que el dueño la edita. Fase 4: con el autopiloto prendido, una
 * sugerencia con evidencia de sobra se activa sola y se avisa al dueño.
 *
 * Igual que la clasificación de preguntas (PreguntasPerformanceService):
 * `necesidadAt` se reserva de forma atómica antes de llamar, así dos pasadas
 * nunca mandan el mismo chat dos veces; si el llamado falla no se reintenta.
 * Se le manda sólo el texto saneado con la política de proveedor de siempre y
 * los logs llevan ids y números. `setInterval` y réplica única.
 */
@Injectable()
export class AprendizajeRecomendacionesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AprendizajeRecomendacionesService.name);
  private timer?: NodeJS.Timeout;
  private corriendo = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly openRouter: OpenRouterClient,
    private readonly recomendaciones: RecomendacionesService,
    private readonly config: ConfigService<Env, true>,
    private readonly notificaciones: NotificacionesService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.barrer(), CADA_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /**
   * Una pasada. Devuelve cuántos chats leyó. `soloDe` acota a esas cuentas
   * (los tests comparten la base y corren en paralelo).
   */
  async barrer(ahora: Date = new Date(), soloDe?: string[]): Promise<number> {
    if (this.corriendo || !this.config.get('OPENROUTER_API_KEY', { infer: true })) return 0;
    this.corriendo = true;
    try {
      const candidatos = await this.prisma.etapaChat.findMany({
        where: {
          necesidadAt: null,
          conversationId: { not: null },
          ultimaActividadAt: { gte: new Date(ahora.getTime() - DIAS_VENTANA_DETECCION * DIA_MS) },
          ...(soloDe ? { userId: { in: soloDe } } : {}),
          OR: [
            { etapa: { in: ETAPAS_CON_COMPRA } },
            { etapa: { in: ETAPAS_SIN_COMPRA }, ultimaActividadAt: { lt: new Date(ahora.getTime() - HORAS_PARA_DETECTAR * HORA_MS) } },
          ],
        },
        orderBy: { ultimaActividadAt: 'asc' },
        take: POR_BARRIDO,
        select: { id: true },
      });
      let leidos = 0;
      for (const { id } of candidatos) {
        if (await this.detectar(id, ahora)) leidos += 1;
      }
      if (leidos > 0) this.logger.log(`Recomendaciones aprendidas: ${leidos} ${leidos === 1 ? 'chat leído' : 'chats leídos'}.`);
      return leidos;
    } catch (error) {
      this.logger.error(`Falló el barrido de necesidades: ${resumenDeError(error)}`);
      return 0;
    } finally {
      this.corriendo = false;
    }
  }

  /** Un chat. False si otro ya lo había tomado o si no se pudo leer. */
  private async detectar(etapaChatId: string, ahora: Date): Promise<boolean> {
    const reserva = await this.prisma.etapaChat.updateMany({
      where: { id: etapaChatId, necesidadAt: null, conversationId: { not: null } },
      data: { necesidadAt: ahora },
    });
    if (reserva.count !== 1) return false;
    try {
      const etapaChat = await this.prisma.etapaChat.findUniqueOrThrow({
        where: { id: etapaChatId },
        select: { userId: true, conversationId: true, etapa: true },
      });
      const { userId, conversationId } = etapaChat;
      // La retención pudo desligarlo entre la reserva y acá: sin conversación no hay nada que leer.
      if (!conversationId) return false;
      const [filas, intereses, configuracion, grupos] = await Promise.all([
        this.prisma.message.findMany({
          where: { conversationId, conversation: { userId }, role: { in: ['user', 'assistant'] } },
          select: { role: true, content: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: MAX_MENSAJES_A_CLASIFICAR * 2,
        }),
        this.prisma.interesProducto.findMany({
          where: { conversationId, userId, tipo: 'pidio', producto: { userId } },
          select: { producto: { select: { id: true, nombre: true } } },
        }),
        this.recomendaciones.obtener(userId),
        this.prisma.grupoNecesidad.findMany({
          where: { userId },
          orderBy: { ultimoChatAt: 'desc' },
          take: MAX_CONOCIDAS_EN_PEDIDO,
          select: { id: true, necesidad: true },
        }),
      ]);
      const mensajes = mensajesParaClasificar(aMensajesPublicos(filas.reverse()));
      if (!mensajes.some((mensaje) => mensaje.de === 'cliente')) return false;

      // Referencias cortas: el modelo no ve ids de la base, y una que no se le dio se descarta.
      const deReglas = necesidadesDeReglas(configuracion).slice(0, MAX_CONOCIDAS_EN_PEDIDO);
      const deGrupos = grupos.slice(0, Math.max(0, MAX_CONOCIDAS_EN_PEDIDO - deReglas.length));
      const conocidas: NecesidadConocida[] = [
        ...deReglas.map((r, i) => ({ ref: `r${i + 1}`, necesidad: r.necesidad })),
        ...deGrupos.map((g, i) => ({ ref: `g${i + 1}`, necesidad: g.necesidad })),
      ];
      const grupoDeRef = new Map(deGrupos.map((g, i) => [`g${i + 1}`, g.id]));
      const reglaDeRef = new Map(deReglas.map((r, i) => [`r${i + 1}`, r.reglaId]));
      const compro = ETAPAS_CON_COMPRA.includes(etapaChat.etapa);
      const pedidos = intereses.map((interes) => interes.producto);

      const respuesta = await this.openRouter.chat({
        messages: armarPedidoDeNecesidad(mensajes, pedidos, conocidas),
        reasoning: { enabled: false },
        maxTokens: 400,
      });
      const leida = leerNecesidad(respuesta.content, new Set(conocidas.map((c) => c.ref)));
      if (leida === null) {
        this.logger.warn(`El modelo no devolvió una necesidad legible para el chat ${etapaChatId}.`);
        return false;
      }
      if (leida.necesidad === null) return true;

      const chat: Chat = {
        texto: leida.necesidad,
        ejemplo: leida.ejemplo,
        compro,
        productos: compro ? [...new Set(pedidos.map((p) => p.id))] : [],
      };
      const reglaId = leida.coincideCon ? reglaDeRef.get(leida.coincideCon) : undefined;
      if (reglaId) {
        // La cubre una regla. Si nació de una sugerencia que sigue aprendiendo, el chat le suma (fase 3).
        const aprendida = await this.prisma.grupoNecesidad.findFirst({
          where: { userId, reglaId, estado: { in: ['aceptada', 'editada'] } },
          select: { id: true },
        });
        if (!aprendida) {
          await this.prisma.necesidadChat.create({ data: { userId, etapaChatId, ...chat, cubierta: true } });
          return true;
        }
        const estado = await this.sumar(userId, etapaChatId, chat, aprendida.id, ahora, true);
        if (estado === 'aceptada') await this.actualizarRegla(userId, aprendida.id, ahora);
        return true;
      }
      const grupo = leida.coincideCon ? grupoDeRef.get(leida.coincideCon) : undefined;
      const sumado = await this.sumarYDevolverGrupo(userId, etapaChatId, chat, grupo, ahora);
      if (sumado?.estado === 'aceptada') await this.actualizarRegla(userId, sumado.id, ahora);
      if (sumado?.estado === 'sugerida') await this.intentarAutopiloto(userId, sumado.id, ahora);
      return true;
    } catch (error) {
      this.logger.error(`No se pudo leer la necesidad del chat ${etapaChatId}: ${resumenDeError(error)}`);
      return false;
    }
  }

  private async sumar(
    userId: string,
    etapaChatId: string,
    chat: Chat,
    grupoId: string,
    ahora: Date,
    cubierta: boolean,
  ): Promise<string | null> {
    return (await this.sumarYDevolverGrupo(userId, etapaChatId, chat, grupoId, ahora, cubierta))?.estado ?? null;
  }

  /**
   * Suma el chat a su grupo (o abre uno) y, si ya alcanza, lo pasa a
   * sugerencia. Devuelve el grupo con su estado, o null si no se sumó a ninguno.
   */
  private async sumarYDevolverGrupo(
    userId: string,
    etapaChatId: string,
    chat: Chat,
    grupoId: string | undefined,
    ahora: Date,
    cubierta = false,
  ): Promise<{ id: string; estado: string } | null> {
    return this.prisma.$transaction(async (tx) => {
      let grupo = grupoId
        ? await tx.grupoNecesidad.findFirst({
            where: { id: grupoId, userId },
            select: { id: true, estado: true, chats: true, compras: true, ejemplos: true, productos: true },
          })
        : null;
      if (!grupo) {
        const abiertos = await tx.grupoNecesidad.count({ where: { userId, estado: 'en_camino' } });
        if (abiertos >= MAX_GRUPOS_EN_CAMINO) {
          await tx.necesidadChat.create({ data: { userId, etapaChatId, ...chat } });
          return null;
        }
        grupo = await tx.grupoNecesidad.create({
          data: { userId, necesidad: chat.texto, ultimoChatAt: ahora },
          select: { id: true, estado: true, chats: true, compras: true, ejemplos: true, productos: true },
        });
      }
      const datos = sumarAlGrupo(
        { chats: grupo.chats, compras: grupo.compras, ejemplos: leerEjemplos(grupo.ejemplos), productos: leerPedidos(grupo.productos) },
        chat,
      );
      let estado = grupo.estado;
      if (estado === 'en_camino') {
        const pendientes = await tx.grupoNecesidad.count({ where: { userId, estado: 'sugerida' } });
        if (pendientes < MAX_SUGERIDAS_PENDIENTES && alcanzaParaSugerir(datos, await this.propuestos(tx, userId, datos.productos))) {
          estado = 'sugerida';
          this.logger.log(`Grupo de necesidad ${grupo.id} de ${userId}: sugerido con ${datos.chats} chats y ${datos.compras} compras.`);
        }
      }
      await tx.grupoNecesidad.update({
        where: { id: grupo.id },
        data: {
          ...datos,
          ejemplos: datos.ejemplos as Prisma.InputJsonValue,
          productos: datos.productos as Prisma.InputJsonValue,
          estado,
          ultimoChatAt: ahora,
        },
      });
      await tx.necesidadChat.create({ data: { userId, etapaChatId, ...chat, cubierta, grupoId: grupo.id } });
      return { id: grupo.id, estado };
    });
  }

  /**
   * Fase 3: le suma a la regla de un grupo aceptado los ejemplos y productos
   * nuevos. Si el dueño la editó (su huella no es una de las que escribió el
   * sistema) o la borró, el grupo pasa a "editada" y no se la vuelve a tocar.
   * Nunca lanza: si no se puede guardar, queda para el próximo chat.
   */
  private async actualizarRegla(userId: string, grupoId: string, ahora: Date): Promise<void> {
    try {
      const grupo = await this.prisma.grupoNecesidad.findFirst({
        where: { id: grupoId, userId, estado: 'aceptada' },
        select: { reglaId: true, huellas: true, ejemplos: true, productos: true },
      });
      if (!grupo?.reglaId) return;
      const configuracion = await this.recomendaciones.obtener(userId);
      const regla = configuracion.recomendaciones.find((r) => r.id === grupo.reglaId);
      if (!regla || fueEditada(regla, grupo.huellas)) {
        await this.prisma.grupoNecesidad.updateMany({ where: { id: grupoId, userId, estado: 'aceptada' }, data: { estado: 'editada' } });
        this.logger.log(`Regla aprendida ${grupo.reglaId} de ${userId}: el dueño la ${regla ? 'editó' : 'borró'}, deja de actualizarse.`);
        return;
      }
      const nueva = actualizarReglaAprendida(
        regla,
        leerEjemplos(grupo.ejemplos),
        await this.propuestos(this.prisma, userId, leerPedidos(grupo.productos)),
      );
      if (!nueva) return;
      const guardada = await this.recomendaciones.guardar(userId, {
        ...configuracion,
        recomendaciones: configuracion.recomendaciones.map((r) => (r.id === regla.id ? nueva : r)),
      });
      const escrita = guardada.recomendaciones.find((r) => r.id === regla.id) ?? nueva;
      await this.prisma.grupoNecesidad.updateMany({
        where: { id: grupoId, userId, estado: 'aceptada' },
        data: { huellas: conHuella(grupo.huellas, escrita), reglaActualizadaAt: ahora },
      });
      this.logger.log(`Regla aprendida ${regla.id} de ${userId}: actualizada con lo nuevo de los chats.`);
    } catch (error) {
      this.logger.warn(`No se pudo actualizar la regla del grupo ${grupoId} de ${userId}: ${resumenDeError(error)}`);
    }
  }

  /**
   * Fase 4: si la cuenta tiene el autopiloto prendido y la sugerencia tiene
   * evidencia de sobra, se activa sola (con un tope por día) y se le avisa al
   * dueño. Nunca lanza: si no se puede, queda como sugerencia.
   */
  private async intentarAutopiloto(userId: string, grupoId: string, ahora: Date): Promise<boolean> {
    try {
      const [config, grupo, hoy] = await Promise.all([
        this.prisma.configuracionRecomendaciones.findUnique({ where: { userId }, select: { autopiloto: true } }),
        this.prisma.grupoNecesidad.findFirst({
          where: { id: grupoId, userId, estado: 'sugerida' },
          select: { chats: true, compras: true, productos: true },
        }),
        this.prisma.grupoNecesidad.count({
          where: { userId, aceptadaPor: 'autopiloto', aceptadaAt: { gte: new Date(ahora.getTime() - DIA_MS) } },
        }),
      ]);
      if (!config?.autopiloto || !grupo || hoy >= MAX_AUTOPILOTO_POR_DIA) return false;
      if (!alcanzaParaAutopiloto(grupo, await this.propuestos(this.prisma, userId, leerPedidos(grupo.productos)))) return false;
      const { configuracion, reglaId } = await this.aceptarComo(userId, grupoId, true, 'autopiloto', ahora);
      const regla = configuracion.recomendaciones.find((r) => r.id === reglaId);
      this.logger.log(`Autopiloto: regla ${reglaId} de ${userId} activada con ${grupo.chats} chats y ${grupo.compras} compras.`);
      if (regla) await this.notificaciones.avisar(userId, avisoRecomendacionActivada(regla.nombre, grupo.chats, grupo.compras));
      return true;
    } catch (error) {
      this.logger.warn(`Autopiloto: no se pudo activar el grupo ${grupoId} de ${userId}: ${resumenDeError(error)}`);
      return false;
    }
  }

  /**
   * Prende o apaga el autopiloto. Al prenderlo, las sugerencias pendientes que
   * ya tienen evidencia de sobra se activan (con el mismo tope por día).
   */
  async cambiarAutopiloto(userId: string, activo: boolean, ahora: Date = new Date()): Promise<AprendizajePublico> {
    await this.prisma.configuracionRecomendaciones.upsert({
      where: { userId },
      create: { userId, autopiloto: activo },
      update: { autopiloto: activo },
    });
    if (activo) {
      const pendientes = await this.prisma.grupoNecesidad.findMany({
        where: { userId, estado: 'sugerida' },
        orderBy: [{ compras: 'desc' }, { chats: 'desc' }, { id: 'asc' }],
        select: { id: true },
      });
      for (const { id } of pendientes) await this.intentarAutopiloto(userId, id, ahora);
    }
    return this.listar(userId);
  }

  /** Los productos que recomendaría un grupo, con los nombres del catálogo activo de la cuenta. */
  private async propuestos(
    db: Pick<PrismaService, 'producto'>,
    userId: string,
    pedidos: Record<string, number>,
  ): Promise<ProductoPropuesto[]> {
    const ids = Object.keys(pedidos);
    if (ids.length === 0) return [];
    const activos = await db.producto.findMany({ where: { userId, activo: true, id: { in: ids }, ...SOLO_PAGO_UNICO }, select: { id: true, nombre: true } });
    return productosPropuestos(pedidos, new Map(activos.map((p) => [p.id, p.nombre])));
  }

  /** Lo que ve el dueño en la pantalla de Recomendaciones. */
  async listar(userId: string): Promise<AprendizajePublico> {
    const [sugeridas, enCamino, aprendidas, configuracion] = await Promise.all([
      this.prisma.grupoNecesidad.findMany({
        where: { userId, estado: 'sugerida' },
        orderBy: [{ chats: 'desc' }, { id: 'asc' }],
        select: { id: true, necesidad: true, ejemplos: true, chats: true, compras: true, productos: true },
      }),
      this.prisma.grupoNecesidad.findMany({
        where: { userId, estado: 'en_camino', chats: { gte: 2 } },
        orderBy: [{ chats: 'desc' }, { ultimoChatAt: 'desc' }],
        take: MAX_EN_CAMINO_LISTADOS,
        select: { id: true, necesidad: true, chats: true, compras: true },
      }),
      this.prisma.grupoNecesidad.findMany({
        where: { userId, estado: { in: ['aceptada', 'editada'] }, reglaId: { not: null } },
        select: { reglaId: true, estado: true, aceptadaPor: true, chats: true, compras: true },
      }),
      this.recomendaciones.obtener(userId),
    ]);
    const config = await this.prisma.configuracionRecomendaciones.findUnique({ where: { userId }, select: { autopiloto: true } });
    const nombres = configuracion.recomendaciones.map((r) => r.nombre);
    const publicas = await Promise.all(
      sugeridas.map(async (grupo): Promise<SugerenciaPublica> => {
        const ejemplos = leerEjemplos(grupo.ejemplos);
        const productos = await this.propuestos(this.prisma, userId, leerPedidos(grupo.productos));
        return {
          id: grupo.id,
          necesidad: grupo.necesidad,
          ejemplos,
          chats: grupo.chats,
          compras: grupo.compras,
          productos,
          regla: productos.length > 0 ? reglaPropuesta({ ...grupo, ejemplos }, productos, nombres, false) : null,
        };
      }),
    );
    return {
      sugeridas: publicas,
      enCamino: enCamino.map((grupo) => ({ ...grupo, faltan: faltantes(grupo) })),
      aprendidas: aprendidas.flatMap((grupo): ReglaAprendidaPublica[] =>
        grupo.reglaId
          ? [
              {
                reglaId: grupo.reglaId,
                estado: grupo.estado === 'aceptada' ? 'aprendiendo' : 'editada',
                por: grupo.aceptadaPor === 'autopiloto' ? 'autopiloto' : 'dueno',
                chats: grupo.chats,
                compras: grupo.compras,
              },
            ]
          : [],
      ),
      autopiloto: config?.autopiloto ?? false,
    };
  }

  /**
   * El dueño acepta una sugerencia: la regla se agrega al final de su lista
   * (pausada, salvo que pida activarla) y se guarda con las mismas
   * validaciones que el panel.
   */
  aceptar(userId: string, grupoId: string, activar: boolean): Promise<{ configuracion: ConfiguracionRecomendaciones; reglaId: string }> {
    return this.aceptarComo(userId, grupoId, activar, 'dueno', new Date());
  }

  private async aceptarComo(
    userId: string,
    grupoId: string,
    activar: boolean,
    por: 'dueno' | 'autopiloto',
    ahora: Date,
  ): Promise<{ configuracion: ConfiguracionRecomendaciones; reglaId: string }> {
    const grupo = await this.prisma.grupoNecesidad.findFirst({
      where: { id: grupoId, userId, estado: 'sugerida' },
      select: { id: true, necesidad: true, ejemplos: true, productos: true },
    });
    if (!grupo) throw new NotFoundException('No se encontró la sugerencia o ya la respondiste.');
    const configuracion = await this.recomendaciones.obtener(userId);
    if (configuracion.recomendaciones.length >= MAX_RECOMENDACIONES) {
      throw new UnprocessableEntityException(`Ya tenés ${MAX_RECOMENDACIONES} recomendaciones: borrá alguna para sumar ésta.`);
    }
    const productos = await this.propuestos(this.prisma, userId, leerPedidos(grupo.productos));
    if (productos.length === 0) {
      throw new UnprocessableEntityException('Los productos que compraban estos clientes ya no están en el catálogo.');
    }
    const regla = reglaPropuesta(
      { ...grupo, ejemplos: leerEjemplos(grupo.ejemplos) },
      productos,
      configuracion.recomendaciones.map((r) => r.nombre),
      activar,
    );
    // Se reserva antes de guardar: dos clics no agregan la regla dos veces.
    const { count } = await this.prisma.grupoNecesidad.updateMany({
      where: { id: grupoId, userId, estado: 'sugerida' },
      data: { estado: 'aceptada', reglaId: regla.id, aceptadaPor: por, aceptadaAt: ahora },
    });
    if (count === 0) throw new ConflictException('Esta sugerencia ya se respondió.');
    let guardada: ConfiguracionRecomendaciones;
    try {
      guardada = await this.recomendaciones.guardar(userId, {
        ...configuracion,
        recomendaciones: [...configuracion.recomendaciones.filter((r) => r.id !== regla.id), regla],
      });
    } catch (error) {
      await this.prisma.grupoNecesidad.updateMany({
        where: { id: grupoId, userId, estado: 'aceptada' },
        data: { estado: 'sugerida', reglaId: null, aceptadaPor: null, aceptadaAt: null },
      });
      throw error;
    }
    // La huella de lo que quedó guardado (ya normalizado): de acá en más, otra distinta es una edición del dueño.
    const escrita = guardada.recomendaciones.find((r) => r.id === regla.id) ?? regla;
    await this.prisma.grupoNecesidad.updateMany({ where: { id: grupoId, userId }, data: { huellas: conHuella([], escrita) } });
    return { configuracion: guardada, reglaId: regla.id };
  }

  /** El dueño no la quiere: el grupo sigue juntando chats para que no se vuelva a proponer. */
  async descartar(userId: string, grupoId: string): Promise<void> {
    const { count } = await this.prisma.grupoNecesidad.updateMany({
      where: { id: grupoId, userId, estado: { in: ['sugerida', 'en_camino'] } },
      data: { estado: 'descartada' },
    });
    if (count === 0) throw new NotFoundException('No se encontró la sugerencia o ya la respondiste.');
  }
}
