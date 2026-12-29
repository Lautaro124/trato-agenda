import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  consultaTsquery,
  describirStock,
  fusionarRankings,
  hayStock,
  monedaDe,
  normalizarTexto,
  terminosTsquery,
  unidadesDisponibles,
  type Moneda,
  type Ranking,
} from './catalogo.rules.js';
import { cuotasEfectivas, type CuotasProducto } from './condiciones-pago.rules.js';
import { cuotasPromocionesActivas } from './cuotas-promociones.types.js';
import { describirPreguntas, leerPreguntas, preguntasDe } from './preguntas-pedido.rules.js';
import { mejorDescuento, type DescuentoAplicado } from './descuentos.rules.js';
import { descuentosActivos } from './descuentos.types.js';
import { EmbeddingsClient, literalVector } from './embeddings.client.js';
import { reservadasPorProducto } from './reservas.js';
import { leerSuscripcion, type SuscripcionProducto } from './suscripcion-producto.rules.js';

/** Productos que devuelve una búsqueda del asistente: los que entran en un mensaje de WhatsApp. */
export const RESULTADOS_POR_BUSQUEDA = 8;

/** Candidatos que aporta cada estrategia antes de fusionar. */
const CANDIDATOS = 30;

/** Palabras más cortas no se comparan por trigramas: "la" se parece a medio catálogo. */
const LARGO_MIN_TRIGRAMAS = 4;

/** Umbral de word_similarity por palabra (0..1): tolera "remra" por "remera". */
const UMBRAL_TRIGRAMAS = 0.5;

/**
 * Distancia coseno máxima para que un producto cuente como parecido. El
 * vecino más cercano existe siempre, aunque el comercio venda ropa y el
 * cliente pida pizza: sin tope, eso llegaría como "resultado".
 *
 * Calibrado con qwen/qwen3-embedding-8b a 1536 dimensiones, con la
 * instrucción de `textoDeConsulta` (evals/modelos-eeuu.eval.ts). En el comercio
 * con el que se eligió, lo pertinente quedó entre 0.34 y 0.54 y lo ajeno desde
 * 0.505; en el de control, entre 0.37 y 0.58 y desde 0.61. Con 0.5 se descartó
 * todo lo ajeno y se encontraron 17 de 20 consultas, sin contar la búsqueda por
 * texto. Es un punto de partida con pocos casos: ver docs/modelo-y-zdr.md.
 * Cambiar de modelo obliga a recalibrarlo.
 */
const DISTANCIA_MAXIMA = 0.5;

/** Lo exacto (el código tipeado tal cual) pesa más que cualquier parecido. */
const PESO_EXACTO = 3;

export type ProductoEncontrado = {
  productoId: string;
  codigo: string;
  nombre: string;
  categoria: string | null;
  descripcion: string;
  /** La de su precio; ausente = pesos. */
  moneda?: Moneda;
  /** Precio de lista. */
  precioCentavos: number;
  /** Lo que paga hoy el cliente: el de lista menos el mejor descuento vigente (descuentos.rules.ts). */
  precioFinalCentavos: number;
  descuento: DescuentoAplicado | null;
  /** Si se cobra por suscripción, cada cuánto: el precio es el de cada cobro. null o ausente = pago único. */
  suscripcion?: SuscripcionProducto | null;
  /** En cuántas cuotas se vende; null o ausente = en un pago. */
  cuotas?: CuotasProducto | null;
  /**
   * Las preguntas del pedido de este producto (LAU-100), ya descriptas para
   * el modelo (describirPreguntas); null o ausente = ninguna.
   */
  preguntas?: string | null;
  hayStock: boolean;
  /** "disponible" | "quedan N unidades" | "a pedido, se entrega en N días" | "sin stock" — ver describirStock. Lo que puede leer un cliente. */
  stock: string;
  /** Unidades vendibles ya descontadas las reservas; null a demanda (sin control de cantidad). Sólo para el dueño. */
  unidades: number | null;
  reservadas: number;
  stockMinimo: number | null;
  /** A demanda: en cuántos días se entrega; null o ausente = no lo dijo (o tiene stock). */
  plazoEntregaDias?: number | null;
  /**
   * true si no coincide por texto con lo que se pidió (`coincidenPorTexto`):
   * lo trajo sólo la búsqueda por significado (embeddings), sólo los
   * trigramas cuando otros productos sí tienen la palabra tal cual, o el
   * full-text con menos palabras de la consulta que otros. Es "algo
   * parecido", no lo que se pidió: así se le presenta al modelo y su foto no
   * sale sola con la búsqueda.
   */
  soloParecido?: boolean;
  /** Si tiene foto principal para mandarle al cliente (enviar_imagen_producto). */
  tieneImagen: boolean;
  /** Cuántas fotos de detalle tiene además de la principal (enviar_imagen_producto con `detalles`). */
  fotosDeDetalle: number;
};

export type OpcionesBusqueda = {
  categoria?: string | null;
  limite?: number;
  /**
   * Unidades reservadas por pedidos pendientes, por productoId. Sin esto se
   * leen de la base (reservas.ts); los tests lo pasan a mano.
   */
  reservadas?: Map<string, number>;
};

/**
 * Los productos que coinciden por texto con la consulta. Los trigramas
 * toleran errores de tipeo, pero a costa de confundir palabras distintas que
 * comparten la mitad de las letras: "colador" y "rallador" dan 0.5, lo mismo
 * que "remra" y "remera". Si el código o el full-text ya encontraron la
 * palabra tal cual, el cliente no se equivocó al escribirla y lo que sólo
 * trajeron los trigramas es otra cosa. Si no encontraron nada, los trigramas
 * son la mejor lectura de lo que quiso escribir.
 *
 * El full-text busca con OR (`consultaTsquery`), así que en "sartén negra"
 * también entran la taza negra y el batidor de mango negro. `palabras` dice
 * con cuántas palabras de la consulta coincide cada uno: del full-text quedan
 * sólo los que coinciden con más, y el resto es "parecido". Si todos
 * coinciden con la misma cantidad ("olla sartén", una palabra cada uno),
 * quedan todos. Sin conteo, quedan todos los del full-text.
 */
export function coincidenPorTexto(
  exactos: string[],
  fullText: string[],
  trigramas: string[],
  palabras: ReadonlyMap<string, number> = new Map(),
): Set<string> {
  if (exactos.length === 0 && fullText.length === 0) return new Set(trigramas);
  const coincidencias = (id: string) => palabras.get(id) ?? 0;
  const maximo = Math.max(0, ...fullText.map(coincidencias));
  return new Set([...exactos, ...fullText.filter((id) => coincidencias(id) >= maximo)]);
}

/**
 * El RAG del asistente de ventas. Cuatro estrategias sobre el catálogo de UNA
 * cuenta, fusionadas por posición (Reciprocal Rank Fusion, catalogo.rules.ts):
 *
 * - exacta: el cliente escribió un código;
 * - full-text en español (con stemming: "remeras" encuentra "remera");
 * - trigramas, para los errores de tipeo;
 * - embeddings, para lo que se pide por significado ("algo para regalarle a
 *   mi vieja que toma mate").
 *
 * Si OpenRouter no responde, la búsqueda sigue con las tres primeras. Todas
 * filtran por `userId` en SQL: nada de otro comercio puede aparecer.
 */
@Injectable()
export class BusquedaService {
  private readonly logger = new Logger(BusquedaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly embeddings: EmbeddingsClient,
  ) {}

  async buscar(userId: string, consulta: string, opciones: OpcionesBusqueda = {}): Promise<ProductoEncontrado[]> {
    const texto = normalizarTexto(consulta).slice(0, 300);
    if (!texto) return [];
    const categoria = opciones.categoria?.trim() || null;

    const [exactos, fullText, trigramas, vectoriales] = await Promise.all([
      this.exactos(userId, texto),
      this.fullText(userId, texto, categoria),
      this.trigramas(userId, texto, categoria),
      this.vectoriales(userId, texto, categoria),
    ]);

    const rankings: Ranking[] = [
      { ids: exactos, peso: PESO_EXACTO },
      { ids: fullText },
      { ids: trigramas },
      { ids: vectoriales },
    ];
    const ids = fusionarRankings(rankings, opciones.limite ?? RESULTADOS_POR_BUSQUEDA);
    const palabras = await this.palabrasCoincidentes(userId, texto, fullText);
    const porTexto = coincidenPorTexto(exactos, fullText, trigramas, palabras);
    const productos = await this.cargar(userId, ids, opciones.reservadas);
    return productos.map((producto) =>
      porTexto.has(producto.productoId) ? producto : { ...producto, soloParecido: true },
    );
  }

  private async exactos(userId: string, texto: string): Promise<string[]> {
    const tokens = [texto, ...texto.split(' ')].map((token) => token.replace(/[¿?¡!,;:()"']/g, '')).filter(Boolean);
    const filas = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT p."id" FROM "Producto" p
      WHERE p."userId" = ${userId} AND p."activo" AND lower(p."codigo") = ANY(${tokens})
      LIMIT 5
    `;
    return filas.map((fila) => fila.id);
  }

  private async fullText(userId: string, texto: string, categoria: string | null): Promise<string[]> {
    const tsquery = consultaTsquery(texto);
    if (!tsquery) return [];
    const filas = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT p."id" FROM "Producto" p
      WHERE p."userId" = ${userId} AND p."activo"
        AND (${categoria}::text IS NULL OR lower(p."categoria") = lower(${categoria}::text))
        AND p."busqueda" @@ to_tsquery('spanish', ${tsquery})
      ORDER BY ts_rank_cd(p."busqueda", to_tsquery('spanish', ${tsquery})) DESC, p."id"
      LIMIT ${CANDIDATOS}
    `;
    return filas.map((fila) => fila.id);
  }

  /**
   * Con cuántas palabras de la consulta coincide cada producto del full-text.
   * Hace falta sólo si hay más de un producto y más de una palabra; si no, el
   * mapa vacío deja a todos iguales. Cada término es una palabra ya limpia
   * (letras y números), como en `consultaTsquery`.
   */
  private async palabrasCoincidentes(userId: string, texto: string, ids: string[]): Promise<Map<string, number>> {
    const terminos = terminosTsquery(texto);
    if (ids.length < 2 || terminos.length < 2) return new Map();
    const filas = await this.prisma.$queryRaw<Array<{ id: string; palabras: number }>>`
      SELECT p."id",
        (SELECT count(*)::int FROM unnest(${terminos}::text[]) AS termino
          WHERE p."busqueda" @@ to_tsquery('spanish', termino)) AS "palabras"
      FROM "Producto" p
      WHERE p."userId" = ${userId} AND p."id" = ANY(${ids})
    `;
    return new Map(filas.map((fila) => [fila.id, fila.palabras]));
  }

  private async trigramas(userId: string, texto: string, categoria: string | null): Promise<string[]> {
    const palabras = [
      ...new Set(
        texto
          .split(' ')
          .map((palabra) => palabra.replace(/[^a-z0-9ñ-]/g, ''))
          .filter((palabra) => palabra.length >= LARGO_MIN_TRIGRAMAS),
      ),
    ].slice(0, 6);
    if (palabras.length === 0) return [];
    const filas = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT p."id" FROM "Producto" p, unnest(${palabras}::text[]) AS palabra
      WHERE p."userId" = ${userId} AND p."activo"
        AND (${categoria}::text IS NULL OR lower(p."categoria") = lower(${categoria}::text))
      GROUP BY p."id"
      HAVING max(word_similarity(palabra, p."textoBusqueda")) >= ${UMBRAL_TRIGRAMAS}
      ORDER BY sum(CASE WHEN word_similarity(palabra, p."textoBusqueda") >= ${UMBRAL_TRIGRAMAS}
                        THEN word_similarity(palabra, p."textoBusqueda") ELSE 0 END) DESC, p."id"
      LIMIT ${CANDIDATOS}
    `;
    return filas.map((fila) => fila.id);
  }

  private async vectoriales(userId: string, texto: string, categoria: string | null): Promise<string[]> {
    if (!this.embeddings.configurado) return [];
    let vector: number[];
    try {
      vector = await this.embeddings.embeberConsulta(texto);
    } catch (error) {
      this.logger.warn(`Búsqueda sin embeddings (sigue por texto): ${(error as Error).message}`);
      return [];
    }
    // Exacta y no por índice: el catálogo de una cuenta es chico, y un índice
    // aproximado global filtrado después por userId devolvería de menos.
    const filas = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT p."id" FROM "Producto" p
      WHERE p."userId" = ${userId} AND p."activo" AND p."embedding" IS NOT NULL
        AND (${categoria}::text IS NULL OR lower(p."categoria") = lower(${categoria}::text))
        AND (p."embedding" <=> ${literalVector(vector)}::vector) <= ${DISTANCIA_MAXIMA}
      ORDER BY p."embedding" <=> ${literalVector(vector)}::vector, p."id"
      LIMIT ${CANDIDATOS}
    `;
    return filas.map((fila) => fila.id);
  }

  /** Carga los productos en el orden de la fusión, con su precio y el stock visible. */
  private async cargar(
    userId: string,
    ids: string[],
    reservadasDadas?: Map<string, number>,
  ): Promise<ProductoEncontrado[]> {
    if (ids.length === 0) return [];
    const [productos, descuentos, configPreguntas, promocionesCuotas] = await Promise.all([
      this.prisma.producto.findMany({
        where: { id: { in: ids }, userId, activo: true },
        // Sólo si existe: los bytes nunca vienen en una búsqueda.
        include: { _count: { select: { imagenes: true } } },
      }),
      descuentosActivos(this.prisma, userId, ids),
      this.prisma.configuracionPreguntas.findUnique({ where: { userId }, select: { preguntas: true } }),
      cuotasPromocionesActivas(this.prisma, userId),
    ]);
    const todasLasPreguntas = leerPreguntas(configPreguntas?.preguntas);
    const ahora = new Date();
    const porId = new Map(productos.map((producto) => [producto.id, producto]));
    const reservadas =
      reservadasDadas ??
      (await reservadasPorProducto(
        this.prisma,
        productos.map((producto) => producto.id),
      ));

    return ids.flatMap((id) => {
      const producto = porId.get(id);
      if (!producto) return [];
      const reservadasProducto = reservadas.get(producto.id) ?? 0;
      // A una suscripción no le tocan ni las promos ni las cuotas de todo el catálogo.
      const suscripcion = producto.suscripcion === null ? null : leerSuscripcion(producto.suscripcion);
      const descuento = suscripcion ? null : mejorDescuento(descuentos, producto, producto.precioCentavos, ahora);
      return [
        {
          productoId: producto.id,
          codigo: producto.codigo,
          nombre: producto.nombre,
          categoria: producto.categoria,
          descripcion: producto.descripcion,
          moneda: monedaDe(producto.moneda),
          tieneImagen: producto._count.imagenes > 0,
          fotosDeDetalle: Math.max(0, producto._count.imagenes - 1),
          precioCentavos: producto.precioCentavos,
          precioFinalCentavos: descuento?.precioFinalCentavos ?? producto.precioCentavos,
          descuento,
          suscripcion,
          cuotas: suscripcion ? null : cuotasEfectivas(producto, promocionesCuotas),
          preguntas: describirPreguntas(preguntasDe(todasLasPreguntas, producto.id), todasLasPreguntas) || null,
          hayStock: hayStock(producto, 1, reservadasProducto),
          stock: describirStock(producto, reservadasProducto),
          unidades: unidadesDisponibles(producto, reservadasProducto),
          reservadas: reservadasProducto,
          stockMinimo: producto.stockMinimo,
          plazoEntregaDias: producto.plazoEntregaDias,
        },
      ];
    });
  }
}
