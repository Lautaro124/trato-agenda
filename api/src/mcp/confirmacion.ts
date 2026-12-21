/**
 * Toda herramienta que crea, cambia o borra algo le pide permiso al usuario
 * antes de hacerlo, y lo pide el servidor, no la IA: el pedido viaja como
 * elicitation (`inputRequired`, protocolo MCP 2026-07-28) y la app de IA le
 * muestra al usuario un formulario que el modelo no puede contestar por él.
 *
 * - Si la app no sabe preguntar (no declara `elicitation`, o es Codex), se pide
 *   por un link de Trato (aprobaciones.service.ts). Nunca se cambia algo sin
 *   confirmación.
 * - La confirmación vale sólo para la misma cuenta, la misma herramienta y los
 *   mismos argumentos: `requestState` lleva un HMAC de eso (con una subclave de
 *   TOKEN_ENCRYPTION_KEY) y vuelve por la app, así que se trata como dato del
 *   atacante. Vence a los VIGENCIA_CONFIRMACION_MS y se usa una sola vez (la
 *   API corre con una réplica: el registro de usadas vive en memoria).
 * - Si la firma no cierra (cambiaron los argumentos, venció o ya se usó), se
 *   vuelve a preguntar; si el usuario dice que no, no se hace nada.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  acceptedContent,
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  inputRequired,
  inputResponse,
  type ClientCapabilities,
  type InputRequiredResult,
  type ServerContext,
} from '@modelcontextprotocol/server';
import { z } from 'zod';

export const VIGENCIA_CONFIRMACION_MS = 10 * 60 * 1000;

/** Tope de confirmaciones usadas que se recuerdan; las vencidas se limpian antes. */
const MAX_USADAS = 10_000;

/** La clave del pedido dentro de `inputRequests` / `inputResponses`. */
export const CLAVE_CONFIRMACION = 'confirmar';

/** Largo máximo del texto que ve el usuario en el formulario de confirmación. */
export const LARGO_MAX_MENSAJE = 900;

export const RECHAZADA = 'El usuario no lo confirmó: no hice ningún cambio. No lo vuelvas a intentar salvo que te lo pida.';

const respuestaSchema = z.object({ confirmar: z.boolean() });

const FORMULARIO = {
  type: 'object' as const,
  properties: {
    confirmar: {
      type: 'boolean' as const,
      title: 'Sí, hacelo',
      description: 'Marcalo para que Trato haga este cambio.',
      default: false,
    },
  },
  required: ['confirmar'],
};

export type Revision = 'confirmada' | 'rechazada' | 'sin_soporte' | 'preguntar';

/** JSON con las claves ordenadas: los mismos argumentos firman igual aunque lleguen en otro orden. */
export function canonico(valor: unknown): string {
  if (valor === undefined) return 'null';
  if (valor === null || typeof valor !== 'object') return JSON.stringify(valor);
  if (Array.isArray(valor)) return `[${valor.map((v) => (v === undefined ? 'null' : canonico(v))).join(',')}]`;
  const objeto = valor as Record<string, unknown>;
  const pares = Object.keys(objeto)
    .filter((clave) => objeto[clave] !== undefined)
    .sort(compararPorCodigo)
    .map((clave) => JSON.stringify(clave) + ':' + canonico(objeto[clave]));
  return `{${pares.join(',')}}`;
}

/**
 * Orden por código de unidad UTF-16, igual en cualquier máquina. No se usa
 * `localeCompare`: depende del idioma del servidor y la firma tiene que dar
 * siempre lo mismo.
 */
function compararPorCodigo(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/** Si la app declaró que puede mostrarle un formulario al usuario en este pedido. */
export function puedePreguntar(ctx: Pick<ServerContext, 'mcpReq'>): boolean {
  const envelope = ctx.mcpReq.envelope as Record<string, unknown> | undefined;
  const capacidades = envelope?.[CLIENT_CAPABILITIES_META_KEY] as ClientCapabilities | undefined;
  const elicitation = capacidades?.elicitation as Record<string, unknown> | undefined;
  if (!elicitation || typeof elicitation !== 'object') return false;
  // Un `elicitation: {}` pelado cuenta como formulario (la regla de antes de los modos).
  return Object.keys(elicitation).length === 0 || elicitation.form !== undefined;
}

/**
 * Cómo se le pide la confirmación al usuario:
 * - `nativo`: formulario de la app (elicitation, protocolo 2026-07-28).
 * - `enlace`: un link de aprobación en Trato, con la sesión del dueño. Para
 *   las apps que no declaran elicitation y para Codex, que aunque la declare
 *   no la muestra en todas sus políticas de aprobación.
 *
 * Esto sólo elige el camino: los dos exigen que el usuario confirme. Una app
 * que dice ser Codex sin serlo sólo consigue el camino del link, que también
 * pide confirmación; nunca se saltea.
 */
export type ModoConfirmacion = 'nativo' | 'enlace';

/** "codex-mcp-client", "Codex", "codex-cli/0.179"…: así se presenta Codex. */
const PATRON_CODEX = /(^|[^a-z0-9])codex([^a-z0-9]|$)/i;

export type SenalesCliente = {
  /** `client_name` que registró la app por OAuth (RFC 7591). */
  nombreOAuth?: string | null;
  /** `clientInfo.name` del pedido MCP, si lo trae. */
  clientInfo?: string | null;
  userAgent?: string | null;
};

export function esCodex(senales: SenalesCliente): boolean {
  return [senales.nombreOAuth, senales.clientInfo, senales.userAgent].some(
    (valor) => typeof valor === 'string' && PATRON_CODEX.test(valor.slice(0, 200)),
  );
}

/** Las señales que trae un pedido MCP: `clientInfo` del envelope (2026-07-28) y el User-Agent. */
export function senalesDelPedido(ctx: Pick<ServerContext, 'mcpReq'> & { http?: { req?: Request } }): SenalesCliente {
  const envelope = ctx.mcpReq.envelope as Record<string, unknown> | undefined;
  const info = envelope?.[CLIENT_INFO_META_KEY] as { name?: unknown } | undefined;
  return {
    clientInfo: typeof info?.name === 'string' ? info.name : null,
    userAgent: ctx.http?.req?.headers.get('user-agent') ?? null,
  };
}

export function modoDeConfirmacion(
  ctx: Pick<ServerContext, 'mcpReq'> & { http?: { req?: Request } },
  nombreOAuth: string | null | undefined,
): ModoConfirmacion {
  if (esCodex({ ...senalesDelPedido(ctx), nombreOAuth })) return 'enlace';
  return puedePreguntar(ctx) ? 'nativo' : 'enlace';
}

export function recortar(texto: string): string {
  return texto.length <= LARGO_MAX_MENSAJE ? texto : `${texto.slice(0, LARGO_MAX_MENSAJE - 1)}…`;
}

export class Confirmaciones {
  private readonly clave: Buffer;
  private readonly usadas = new Map<string, number>();

  constructor(
    claveHex: string,
    private readonly reloj: () => number = Date.now,
  ) {
    this.clave = createHmac('sha256', Buffer.from(claveHex, 'hex')).update('trato/mcp-confirmacion/v1').digest();
  }

  /** `<emitida>.<hmac>` atado a la cuenta, la herramienta y los argumentos. */
  firmar(userId: string, herramienta: string, args: unknown): string {
    const emitida = this.reloj();
    return `${emitida}.${this.hmac(userId, herramienta, args, emitida)}`;
  }

  /** Si el estado es de esta cuenta, herramienta y argumentos, y todavía vale. No lo consume. */
  valida(estado: string, userId: string, herramienta: string, args: unknown): boolean {
    const partes = /^(\d{1,15})\.([A-Za-z0-9_-]{43})$/.exec(estado);
    if (!partes) return false;
    const emitida = Number(partes[1]);
    const ahora = this.reloj();
    if (emitida > ahora + 60_000 || ahora - emitida > VIGENCIA_CONFIRMACION_MS) return false;
    const esperada = Buffer.from(this.hmac(userId, herramienta, args, emitida));
    const recibida = Buffer.from(partes[2]);
    return esperada.length === recibida.length && timingSafeEqual(esperada, recibida);
  }

  /** Marca el estado como usado; false si ya se había usado. */
  consumir(estado: string): boolean {
    const ahora = this.reloj();
    for (const [usado, vence] of this.usadas) {
      if (vence <= ahora || this.usadas.size >= MAX_USADAS) this.usadas.delete(usado);
      else break;
    }
    if (this.usadas.has(estado)) return false;
    this.usadas.set(estado, ahora + VIGENCIA_CONFIRMACION_MS + 60_000);
    return true;
  }

  /** En qué punto está la confirmación de este llamado. */
  revisar(ctx: Pick<ServerContext, 'mcpReq'>, userId: string, herramienta: string, args: unknown): Revision {
    const respuesta = inputResponse(ctx.mcpReq.inputResponses, CLAVE_CONFIRMACION);
    if (respuesta.kind === 'elicit') {
      if (respuesta.action !== 'accept') return 'rechazada';
      const contenido = acceptedContent(ctx.mcpReq.inputResponses, CLAVE_CONFIRMACION, respuestaSchema);
      if (contenido?.confirmar !== true) return 'rechazada';
      const estado = ctx.mcpReq.requestState<unknown>();
      if (typeof estado === 'string' && this.valida(estado, userId, herramienta, args) && this.consumir(estado)) {
        return 'confirmada';
      }
      // Firma vencida, de otros argumentos o ya usada: se pregunta de nuevo.
    }
    return puedePreguntar(ctx) ? 'preguntar' : 'sin_soporte';
  }

  /** El pedido de confirmación que la app le muestra al usuario. */
  pedido(userId: string, herramienta: string, args: unknown, mensaje: string): InputRequiredResult {
    return inputRequired({
      inputRequests: {
        [CLAVE_CONFIRMACION]: inputRequired.elicit({
          message: recortar(`Trato: ${mensaje}`),
          requestedSchema: FORMULARIO,
        }),
      },
      requestState: this.firmar(userId, herramienta, args),
    });
  }

  private hmac(userId: string, herramienta: string, args: unknown, emitida: number): string {
    return createHmac('sha256', this.clave)
      .update(JSON.stringify([userId, herramienta, canonico(args), emitida]))
      .digest('base64url');
  }
}
