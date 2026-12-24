import { randomBytes } from 'node:crypto';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Limitador } from '../../auth/limitador.js';
import type { PlantillaWhatsapp, Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CloudProveedor, type SesionCloud } from './cloud.proveedor.js';
import { ErrorDeGraph } from './graph.client.js';
import { estadoDePlantilla, type EstadoPlantilla, type PlantillaDeMeta } from './plantilla-pago.js';
import {
  claveDeEtiqueta,
  clavesDe,
  cuerpoParaMeta,
  esAutomatico,
  esEditable,
  esVariableDeTrato,
  limpiarValor,
  MAX_PLANTILLAS,
  MAX_VARIABLES,
  motivoDeRechazo,
  nombreEnMeta,
  normalizarTexto,
  paraMeta,
  PLANTILLAS_DE_TRATO,
  problemaDe,
  type Envio,
  type EnvioAutomatico,
  type EstadoDeLaPlantilla,
  type MotivoRechazo,
  type TipoVariable,
  type VariablePropia,
  type VariablesPropias,
} from './plantillas.rules.js';
import { SELECT_ASISTENTES, tieneAsistente } from '../../agents/asistentes.rules.js';

/** Cada pedido a revisión crea una plantilla en la WABA del dueño: frena un doble clic o un script. */
const MAX_REVISIONES_POR_HORA = 10;

export type PlantillaPublica = {
  id: string;
  deTrato: boolean;
  /** Una de Trato que el dueño decidió no usar o reemplazó por la suya. Las propias, siempre false. */
  descartada: boolean;
  nombre: string;
  envio: Envio;
  texto: string;
  estado: EstadoDeLaPlantilla;
  /** Sólo si Meta la rechazó. */
  rechazo: MotivoRechazo | null;
};

export type ConfiguracionPlantillas = {
  /** Sin la API oficial conectada no se puede mandar nada a revisión. */
  conectada: boolean;
  negocio: string;
  plantillas: PlantillaPublica[];
  variables: VariablePropia[];
  /** La que usa el aviso de pago fuera de las 24 h; null si está apagado. */
  activaPago: string | null;
  /** La que usa el seguimiento de compras postergadas; null si está apagado. */
  activaSeguimiento: string | null;
};

/** Las plantillas activas de los envíos que salen solos. */
export type Activas = Pick<ConfiguracionPlantillas, 'activaPago' | 'activaSeguimiento'>;

export type DatosPlantilla = { nombre: string; envio: Envio; texto: string };

/** Lo que hace falta para mandar una plantilla que ya se mandó a revisión. */
export type PlantillaParaEnviar = { nombre: string; envio: Envio; texto: string; nombreMeta: string };

/** Lo que devuelve personalizar una de Trato: la propia nueva y cómo quedaron los envíos automáticos. */
export type Personalizada = { plantilla: PlantillaPublica } & Activas;

const NEGOCIO_DE_REEMPLAZO = 'nuestro negocio';
type Transaccion = Prisma.TransactionClient;
const NO_LA_USAS = 'Elegiste no usar esta plantilla de Trato. Volvé a usarla primero.';
const CAMBIO_MIENTRAS = 'La plantilla cambió mientras tanto. Actualizá la página y probá de nuevo.';

function resumen(error: unknown): string {
  return error instanceof ErrorDeGraph ? error.message : (error as Error).name;
}

function aVariable({ clave, etiqueta, tipo, valor }: { clave: string; etiqueta: string; tipo: string; valor: string }): VariablePropia {
  return { clave, etiqueta, tipo: tipo === 'fija' ? 'fija' : 'enviar', valor };
}

function aEnvio(envio: string): Envio {
  return envio === 'pago' || envio === 'seguimiento' ? envio : 'manual';
}

/** La columna de CuentaWhatsappCloud con la plantilla activa de cada envío automático. */
const COLUMNA_ACTIVA = { pago: 'plantillaPago', seguimiento: 'plantillaSeguimiento' } as const;

/**
 * Las plantillas de WhatsApp de una cuenta de ventas con la API oficial: las
 * de Trato, las propias y sus variables. El estado se le pregunta a Meta cada
 * vez. Un texto mandado a revisión no cambia: para corregirlo tras un rechazo
 * vuelve a borrador y se manda con otro nombre.
 *
 * Las de Trato tienen el texto fijo, pero el dueño puede dejar de usarlas
 * (descartarlas) o personalizarlas: su cambio se guarda como una propia nueva
 * y la de Trato queda descartada.
 */
@Injectable()
export class PlantillasWhatsapp {
  private readonly logger = new Logger(PlantillasWhatsapp.name);
  private readonly revisiones = new Limitador(MAX_REVISIONES_POR_HORA, 60 * 60_000);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cloud: CloudProveedor,
  ) {}

  // ─── Panel ──────────────────────────────────────────────────────────────────

  async configuracion(userId: string): Promise<ConfiguracionPlantillas> {
    await this.exigirVentas(userId);
    const sesion = this.cloud.sesionVinculada(userId);
    const [negocio, propias, variables, cuenta, descartadas, enMeta] = await Promise.all([
      this.negocio(userId),
      this.prisma.plantillaWhatsapp.findMany({ where: { userId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
      this.variables(userId),
      this.prisma.cuentaWhatsappCloud.findUnique({
        where: { userId },
        select: { plantillaPago: true, plantillaSeguimiento: true },
      }),
      this.descartadas(userId),
      sesion
        ? sesion.plantillas().catch((error: unknown) => {
            this.logger.warn(`No se pudieron consultar las plantillas de ${userId}: ${resumen(error)}`);
            return null;
          })
        : null,
    ]);
    return {
      conectada: sesion !== null,
      negocio,
      plantillas: [
        ...propias.map((fila) =>
          this.publica(fila, this.esDeLaWaba(fila, sesion) ? this.enLista(fila.nombreMeta!, fila.texto, enMeta) : { estado: 'borrador' }),
        ),
        ...PLANTILLAS_DE_TRATO.map(({ nombreMeta, ...plantilla }) => ({
          ...plantilla,
          deTrato: true,
          descartada: descartadas.has(plantilla.id),
          ...this.enLista(nombreMeta, plantilla.texto, enMeta),
        })),
      ],
      variables: [...variables.values()],
      activaPago: cuenta?.plantillaPago ?? null,
      activaSeguimiento: cuenta?.plantillaSeguimiento ?? null,
    };
  }

  async crear(userId: string, datos: DatosPlantilla): Promise<PlantillaPublica> {
    await this.exigirVentas(userId);
    await this.exigirLugar(userId);
    const fila = await this.prisma.plantillaWhatsapp.create({ data: this.datosNueva(userId, datos) });
    return this.publica(fila, { estado: 'borrador' });
  }

  /**
   * El cambio del dueño a una de Trato: se guarda como una propia nueva, en
   * borrador, y la de Trato queda descartada. Si era la del aviso de pago, el
   * aviso se apaga hasta que active otra: la nueva todavía no está aprobada.
   */
  async personalizar(userId: string, id: string, datos: DatosPlantilla): Promise<Personalizada> {
    await this.exigirVentas(userId);
    this.deTrato(id);
    await this.exigirLugar(userId);
    const fila = await this.prisma.$transaction(async (tx) => {
      const nueva = await tx.plantillaWhatsapp.create({ data: this.datosNueva(userId, datos) });
      await this.descartarEn(tx, userId, id);
      return nueva;
    });
    return { plantilla: this.publica(fila, { estado: 'borrador' }), ...(await this.activas(userId)) };
  }

  /** El dueño deja de usar una de Trato, o vuelve a usarla. Descartarla apaga el envío automático que la usaba. */
  async descartar(userId: string, id: string, descartada: boolean): Promise<{ descartada: boolean } & Activas> {
    await this.exigirVentas(userId);
    this.deTrato(id);
    await this.prisma.$transaction((tx) => (descartada ? this.descartarEn(tx, userId, id) : this.volverAUsarEn(tx, userId, id)));
    return { descartada, ...(await this.activas(userId)) };
  }

  /** El nombre se puede cambiar siempre. El envío y el texto, sólo si no están en Meta o Meta no los aceptó. */
  async guardar(userId: string, id: string, datos: DatosPlantilla): Promise<PlantillaPublica> {
    const fila = await this.propia(userId, id);
    const nombre = datos.nombre.trim();
    const texto = normalizarTexto(datos.texto);
    const actual = await this.estadoPropia(userId, fila);
    const cambia = texto !== fila.texto || datos.envio !== fila.envio;
    if (cambia && !esEditable(actual.estado)) {
      throw new ConflictException('Esta plantilla ya está en Meta y su texto no se puede cambiar. Duplicala para editar la copia.');
    }
    const datosNuevos = cambia ? { nombre, texto, envio: datos.envio, nombreMeta: null, wabaId: null } : { nombre };
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.plantillaWhatsapp.updateMany({
        where: { id, userId, updatedAt: fila.updatedAt },
        data: datosNuevos,
      });
      if (count === 0) throw new ConflictException(CAMBIO_MIENTRAS);
      if (cambia) await this.apagarEn(tx, userId, id);
    });
    return this.publica({ ...fila, ...datosNuevos }, cambia ? { estado: 'borrador' } : actual);
  }

  /** La borra de Trato. La que ya está en Meta queda ahí. */
  async eliminar(userId: string, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.plantillaWhatsapp.deleteMany({ where: { id, userId } });
      if (count === 0) throw new NotFoundException('No encontramos esa plantilla.');
      await this.apagarEn(tx, userId, id);
    });
  }

  /** La crea en la WABA del dueño para que Meta la revise. No activa ningún envío. */
  async mandarARevision(userId: string, id: string): Promise<PlantillaPublica> {
    await this.exigirVentas(userId);
    const sesion = this.sesionDe(userId);
    const deTrato = PLANTILLAS_DE_TRATO.find((plantilla) => plantilla.id === id);
    if (deTrato) {
      if ((await this.descartadas(userId)).has(id)) throw new ConflictException(NO_LA_USAS);
      this.contarRevision(userId);
      try {
        const estado = await this.cloud.prepararPlantilla(sesion, paraMeta(deTrato, new Map()));
        return { ...this.publica(deTrato, { estado }), deTrato: true, descartada: false };
      } catch (error) {
        throw this.errorDeRevision(userId, error);
      }
    }

    const fila = await this.propia(userId, id);
    const [{ estado: actual }, variables] = await Promise.all([this.estadoPropia(userId, fila), this.variables(userId)]);
    if (!esEditable(actual)) throw new ConflictException('Esta plantilla ya está en Meta.');
    const problema = problemaDe({ ...fila, envio: aEnvio(fila.envio) }, variables);
    if (problema) throw new BadRequestException(problema);
    this.contarRevision(userId);

    // Se anota antes de llamar a Meta: si la respuesta se pierde, igual se sabe con qué nombre buscarla.
    const nombreMeta = nombreEnMeta(fila.nombre, randomBytes(6).toString('hex'));
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.plantillaWhatsapp.updateMany({
        where: { id, userId, updatedAt: fila.updatedAt },
        data: { nombreMeta, wabaId: sesion.wabaId },
      });
      if (count === 0) throw new ConflictException(CAMBIO_MIENTRAS);
      await this.apagarEn(tx, userId, id);
    });
    try {
      const estado = await this.cloud.prepararPlantilla(sesion, paraMeta({ nombreMeta, texto: fila.texto }, variables));
      return this.publica(fila, { estado });
    } catch (error) {
      // Sólo un 4xx es seguro que no se creó.
      if (error instanceof ErrorDeGraph && error.estado >= 400 && error.estado < 500) {
        await this.prisma.plantillaWhatsapp.updateMany({
          where: { id, userId, nombreMeta },
          data: { nombreMeta: null, wabaId: null },
        });
      }
      throw this.errorDeRevision(userId, error);
    }
  }

  /**
   * Cuál usa un envío que sale solo (el aviso de pago fuera de las 24 h, o el
   * seguimiento de una compra postergada): el dueño acepta que Meta le cobre
   * esos mensajes. Se activa una por envío; activar otra la reemplaza.
   */
  async activar(userId: string, id: string, activa: boolean): Promise<Activas> {
    await this.exigirVentas(userId);
    if (!activa) {
      await this.prisma.$transaction((tx) => this.apagarEn(tx, userId, id));
    } else {
      const sesion = this.sesionDe(userId);
      const plantilla = await this.paraEnviar(userId, id, sesion);
      if (!plantilla && (await this.descartadas(userId)).has(id)) throw new ConflictException(NO_LA_USAS);
      if (!plantilla) throw new NotFoundException('No encontramos esa plantilla.');
      if (!esAutomatico(plantilla.envio)) throw new ConflictException('Esta plantilla la mandás vos desde un chat.');
      if ((await this.estado(sesion, plantilla)) !== 'aprobada') {
        throw new ConflictException('Meta todavía no tiene aprobada esta plantilla.');
      }
      // Vale para la WABA que se verificó: si cambió mientras tanto, la facturación es otra.
      const { count } = await this.prisma.cuentaWhatsappCloud.updateMany({
        where: { userId, wabaId: sesion.wabaId },
        data: { [COLUMNA_ACTIVA[plantilla.envio]]: id },
      });
      if (count === 0) throw new ConflictException('Tu WhatsApp cambió: actualizá la página y probá de nuevo.');
    }
    return this.activas(userId);
  }

  // ─── Variables propias ──────────────────────────────────────────────────────

  async crearVariable(userId: string, datos: { etiqueta: string; tipo: TipoVariable; valor: string }): Promise<VariablePropia> {
    await this.exigirVentas(userId);
    const etiqueta = limpiarValor(datos.etiqueta);
    const clave = claveDeEtiqueta(etiqueta);
    const valor = limpiarValor(datos.valor);
    if (!clave) throw new BadRequestException('El nombre de la variable tiene que tener letras o números.');
    if (!valor) throw new BadRequestException(datos.tipo === 'fija' ? 'Escribí el valor.' : 'Escribí un ejemplo.');
    if (esVariableDeTrato(clave)) throw new ConflictException('Ya hay una variable con ese nombre. Elegí otro.');
    if ((await this.prisma.variablePlantilla.count({ where: { userId } })) >= MAX_VARIABLES) {
      throw new ConflictException(`Podés tener hasta ${MAX_VARIABLES} variables propias.`);
    }
    const { count } = await this.prisma.variablePlantilla.createMany({
      data: [{ userId, clave, etiqueta, tipo: datos.tipo, valor }],
      skipDuplicates: true,
    });
    if (count === 0) throw new ConflictException('Ya hay una variable con ese nombre. Elegí otro.');
    return { clave, etiqueta, tipo: datos.tipo, valor };
  }

  /** El valor fijo (o el ejemplo). Las plantillas aprobadas lo usan sin otra revisión. */
  async cambiarVariable(userId: string, clave: string, nuevo: string): Promise<VariablePropia> {
    const valor = limpiarValor(nuevo);
    if (!valor) throw new BadRequestException('La variable no puede quedar vacía.');
    const { count } = await this.prisma.variablePlantilla.updateMany({ where: { userId, clave }, data: { valor } });
    const variable = count > 0 ? (await this.variables(userId)).get(clave) : undefined;
    if (!variable) throw new NotFoundException('No encontramos esa variable.');
    return variable;
  }

  async eliminarVariable(userId: string, clave: string): Promise<void> {
    const plantillas = await this.prisma.plantillaWhatsapp.findMany({ where: { userId }, select: { texto: true } });
    if (plantillas.some(({ texto }) => clavesDe(texto).includes(clave))) {
      throw new ConflictException('La variable está en uso. Sacala de tus plantillas antes de borrarla.');
    }
    const { count } = await this.prisma.variablePlantilla.deleteMany({ where: { userId, clave } });
    if (count === 0) throw new NotFoundException('No encontramos esa variable.');
  }

  // ─── Para mandarlas ─────────────────────────────────────────────────────────

  /** La plantilla del aviso de pago, o null si el dueño no activó ninguna para esta WABA. */
  paraPago(userId: string, sesion: SesionCloud): Promise<PlantillaParaEnviar | null> {
    return this.activaPara(userId, sesion, 'pago');
  }

  /** La plantilla del seguimiento de compras postergadas, o null si el dueño no activó ninguna para esta WABA. */
  paraSeguimiento(userId: string, sesion: SesionCloud): Promise<PlantillaParaEnviar | null> {
    return this.activaPara(userId, sesion, 'seguimiento');
  }

  private async activaPara(userId: string, sesion: SesionCloud, envio: EnvioAutomatico): Promise<PlantillaParaEnviar | null> {
    const cuenta = await this.prisma.cuentaWhatsappCloud.findUnique({
      where: { userId },
      select: { plantillaPago: true, plantillaSeguimiento: true, wabaId: true },
    });
    const id = cuenta?.[COLUMNA_ACTIVA[envio]];
    if (!cuenta || !id || cuenta.wabaId !== sesion.wabaId) return null;
    const plantilla = await this.paraEnviar(userId, id, sesion);
    return plantilla?.envio === envio ? plantilla : null;
  }

  /** Una de Trato que el dueño no descartó, o una propia que se mandó a revisión en la WABA de la sesión. */
  async paraEnviar(userId: string, id: string, sesion: SesionCloud): Promise<PlantillaParaEnviar | null> {
    const deTrato = PLANTILLAS_DE_TRATO.find((plantilla) => plantilla.id === id);
    if (deTrato) return (await this.descartadas(userId)).has(id) ? null : deTrato;
    const fila = await this.prisma.plantillaWhatsapp.findFirst({ where: { id, userId } });
    if (!fila?.nombreMeta || !this.esDeLaWaba(fila, sesion)) return null;
    return { nombre: fila.nombre, envio: aEnvio(fila.envio), texto: fila.texto, nombreMeta: fila.nombreMeta };
  }

  /** Cómo está ahora en Meta. No lanza: si no se puede consultar, "sin_verificar". */
  async estado(sesion: SesionCloud, { nombreMeta, texto }: Pick<PlantillaParaEnviar, 'nombreMeta' | 'texto'>): Promise<EstadoPlantilla> {
    return sesion.estadoPlantilla({ nombre: nombreMeta, cuerpo: cuerpoParaMeta(texto) }).catch((error: unknown) => {
      this.logger.warn(`No se pudo consultar una plantilla de ${sesion.userId}: ${resumen(error)}`);
      return 'sin_verificar' as const;
    });
  }

  async variables(userId: string): Promise<VariablesPropias> {
    const filas = await this.prisma.variablePlantilla.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'asc' }, { clave: 'asc' }],
    });
    return new Map(filas.map((fila) => [fila.clave, aVariable(fila)]));
  }

  async negocio(userId: string): Promise<string> {
    const agent = await this.prisma.agent.findUnique({ where: { userId }, select: { nombreTitular: true } });
    return limpiarValor(agent?.nombreTitular ?? '') || NEGOCIO_DE_REEMPLAZO;
  }

  // ─── Internos ───────────────────────────────────────────────────────────────

  private async exigirVentas(userId: string): Promise<void> {
    const agent = await this.prisma.agent.findUnique({ where: { userId }, select: SELECT_ASISTENTES });
    if (!tieneAsistente(agent, 'ventas')) {
      throw new ForbiddenException('Las plantillas son para cuentas de ventas.');
    }
  }

  private async exigirLugar(userId: string): Promise<void> {
    if ((await this.prisma.plantillaWhatsapp.count({ where: { userId } })) >= MAX_PLANTILLAS) {
      throw new ConflictException(`Podés tener hasta ${MAX_PLANTILLAS} plantillas propias.`);
    }
  }

  private datosNueva(userId: string, datos: DatosPlantilla) {
    return { userId, nombre: datos.nombre.trim(), envio: datos.envio, texto: normalizarTexto(datos.texto) };
  }

  /** Sólo las de Trato se descartan o personalizan: las propias se editan o se borran. */
  private deTrato(id: string): void {
    if (!PLANTILLAS_DE_TRATO.some((plantilla) => plantilla.id === id)) {
      throw new NotFoundException('No encontramos esa plantilla de Trato.');
    }
  }

  private async descartadas(userId: string): Promise<Set<string>> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { plantillasTratoDescartadas: true } });
    return new Set(user?.plantillasTratoDescartadas ?? []);
  }

  /** La lista se cambia en una sola sentencia: dos cambios a la vez no se pisan. También apaga el envío automático que la usaba. */
  private async descartarEn(tx: Transaccion, userId: string, id: string): Promise<void> {
    await tx.$executeRaw`UPDATE "User" SET "plantillasTratoDescartadas" = array_append(array_remove("plantillasTratoDescartadas", ${id}), ${id}) WHERE "id" = ${userId}`;
    await this.apagarEn(tx, userId, id);
  }

  /** Apaga los envíos automáticos que usaban esta plantilla. */
  private async apagarEn(tx: Transaccion, userId: string, id: string): Promise<void> {
    await tx.cuentaWhatsappCloud.updateMany({ where: { userId, plantillaPago: id }, data: { plantillaPago: null } });
    await tx.cuentaWhatsappCloud.updateMany({ where: { userId, plantillaSeguimiento: id }, data: { plantillaSeguimiento: null } });
  }

  private async volverAUsarEn(tx: Transaccion, userId: string, id: string): Promise<void> {
    await tx.$executeRaw`UPDATE "User" SET "plantillasTratoDescartadas" = array_remove("plantillasTratoDescartadas", ${id}) WHERE "id" = ${userId}`;
  }

  private async activas(userId: string): Promise<Activas> {
    const cuenta = await this.prisma.cuentaWhatsappCloud.findUnique({
      where: { userId },
      select: { plantillaPago: true, plantillaSeguimiento: true },
    });
    return { activaPago: cuenta?.plantillaPago ?? null, activaSeguimiento: cuenta?.plantillaSeguimiento ?? null };
  }

  private sesionDe(userId: string): SesionCloud {
    const sesion = this.cloud.sesionVinculada(userId);
    if (!sesion) throw new ConflictException('Conectá tu WhatsApp Business con la API oficial primero.');
    return sesion;
  }

  private async propia(userId: string, id: string): Promise<PlantillaWhatsapp> {
    const fila = await this.prisma.plantillaWhatsapp.findFirst({ where: { id, userId } });
    if (!fila) throw new NotFoundException('No encontramos esa plantilla.');
    return fila;
  }

  /** Si se mandó a revisión en esa WABA. En otra no existe: es un borrador. Sin sesión no se sabe, y no se supone. */
  private esDeLaWaba(fila: Pick<PlantillaWhatsapp, 'nombreMeta' | 'wabaId'>, sesion: SesionCloud | null): boolean {
    return fila.nombreMeta !== null && (sesion === null || fila.wabaId === sesion.wabaId);
  }

  private async estadoPropia(userId: string, fila: PlantillaWhatsapp): Promise<{ estado: EstadoDeLaPlantilla }> {
    const sesion = this.cloud.sesionVinculada(userId);
    if (!this.esDeLaWaba(fila, sesion)) return { estado: 'borrador' };
    if (!sesion) return { estado: 'sin_verificar' };
    return { estado: await this.estado(sesion, { nombreMeta: fila.nombreMeta!, texto: fila.texto }) };
  }

  private enLista(
    nombreMeta: string,
    texto: string,
    enMeta: Map<string, PlantillaDeMeta> | null,
  ): Pick<PlantillaPublica, 'estado' | 'rechazo'> {
    if (!enMeta) return { estado: 'sin_verificar', rechazo: null };
    const plantilla = enMeta.get(nombreMeta) ?? null;
    const estado = estadoDePlantilla(plantilla, cuerpoParaMeta(texto));
    return { estado, rechazo: estado === 'rechazada' ? motivoDeRechazo(plantilla?.rechazo) : null };
  }

  private publica(
    { id, nombre, envio, texto }: Pick<PlantillaWhatsapp, 'id' | 'nombre' | 'envio' | 'texto'>,
    { estado, rechazo = null }: { estado: EstadoDeLaPlantilla; rechazo?: MotivoRechazo | null },
  ): PlantillaPublica {
    return { id, deTrato: false, descartada: false, nombre, envio: aEnvio(envio), texto, estado, rechazo };
  }

  private contarRevision(userId: string): void {
    if (!this.revisiones.permitir(userId)) {
      throw new HttpException('Mandaste muchas plantillas a revisión. Probá de nuevo en una hora.', HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  private errorDeRevision(userId: string, error: unknown): HttpException {
    this.logger.warn(`No se pudo mandar a revisión una plantilla de ${userId}: ${resumen(error)}`);
    if (error instanceof ErrorDeGraph && error.estado >= 400 && error.estado < 500) {
      // 409 y no 5xx: la web muestra el motivo.
      return new ConflictException(
        error.tokenInvalido
          ? 'Meta dejó de aceptar la conexión. Volvé a conectar tu WhatsApp desde Vinculación.'
          : 'Meta no aceptó la plantilla. Revisá el texto: si tiene muchas variables, agregá más palabras.',
      );
    }
    return new BadGatewayException('Meta no respondió. Actualizá la página en unos minutos para ver si se creó.');
  }
}
