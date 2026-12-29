/**
 * Retención de suscripciones: cuando un cliente pide la baja, el asistente
 * pregunta el motivo y ofrece rebajas de a un escalón, de la más chica a la
 * más grande. Funciones puras: el catálogo de motivos, cómo se lee y valida
 * lo que guarda el dueño y qué oferta corresponde en cada momento. Los topes
 * se aplican acá, no en el prompt.
 */

export const MOTIVOS_RETENCION = ['competencia', 'precio', 'uso', 'problemas', 'mudanza', 'temporal', 'otro'] as const;
export type MotivoRetencion = (typeof MOTIVOS_RETENCION)[number];

export function esMotivoRetencion(valor: unknown): valor is MotivoRetencion {
  return typeof valor === 'string' && (MOTIVOS_RETENCION as readonly string[]).includes(valor);
}

/** Qué averigua el asistente antes de ofrecer y qué tiene en cuenta según el motivo. Sale del código, no del dueño. */
export const CATALOGO_MOTIVOS: Record<MotivoRetencion, { nombre: string; preguntas: string[]; regla?: string }> = {
  competencia: {
    nombre: 'Se pasa a otro proveedor',
    preguntas: ['¿Con quién te estás por pasar?', '¿Cuánto te cobran y por cuánto tiempo es ese precio?'],
    regla: 'Si lo que le cobra la competencia ya es más que lo que pagaría con la oferta, no subas: recordale que con la oferta paga menos.',
  },
  precio: {
    nombre: 'Le resulta caro',
    preguntas: ['¿Qué precio te parecería razonable?', '¿Es algo de estos meses o en general?'],
  },
  uso: {
    nombre: 'No lo usa',
    preguntas: ['¿Qué parte del servicio dejaste de usar?'],
  },
  problemas: {
    nombre: 'Problemas con el servicio',
    preguntas: ['¿Qué te pasó y cuándo?', '¿Ya lo hablaste con nosotros?'],
    regla: 'Antes de ofrecer una rebaja, preguntale si quiere que el equipo le resuelva el problema.',
  },
  mudanza: {
    nombre: 'Se muda',
    preguntas: ['¿A qué zona te mudás?'],
    regla: 'Si en la nueva zona también se presta el servicio, decile que puede seguir igual antes de ofrecer una rebaja.',
  },
  temporal: {
    nombre: 'Es por un tiempo',
    preguntas: ['¿Por cuánto tiempo pensás que no lo vas a usar?'],
  },
  otro: {
    nombre: 'Otro motivo',
    preguntas: ['¿Qué te hizo pensar en darla de baja?'],
  },
};

export const MAX_ESCALONES = 3;
/** Mercado Pago no cobra $0: una rebaja del 100% no existe. */
export const MAX_PORCENTAJE = 90;
export const MAX_COBROS = 12;
export const MAX_MESES_ENTRE_RETENCIONES = 36;
export const MAX_COBROS_MINIMOS = 24;
/** Un pedido de baja sin respuesta del cliente por más de esto se empieza de cero. */
export const DIAS_INTENTO_ABIERTO = 7;

export type EscalonRetencion = { porcentaje: number; cobros: number };
export type MotivoConfigurado = { activo: boolean; escalones: EscalonRetencion[] };

export type ConfigRetencion = {
  activa: boolean;
  topePorcentaje: number;
  topeCobros: number;
  mesesEntreRetenciones: number;
  cobrosMinimos: number;
  motivos: Record<MotivoRetencion, MotivoConfigurado>;
};

/** Lo que ve una cuenta que todavía no configuró nada: el punto de partida de la pantalla. */
export const MOTIVOS_POR_DEFECTO: Record<MotivoRetencion, MotivoConfigurado> = {
  competencia: { activo: true, escalones: [{ porcentaje: 15, cobros: 3 }, { porcentaje: 25, cobros: 6 }, { porcentaje: 40, cobros: 6 }] },
  precio: { activo: true, escalones: [{ porcentaje: 10, cobros: 3 }, { porcentaje: 20, cobros: 3 }, { porcentaje: 30, cobros: 6 }] },
  uso: { activo: true, escalones: [{ porcentaje: 10, cobros: 2 }, { porcentaje: 20, cobros: 3 }, { porcentaje: 30, cobros: 3 }] },
  problemas: { activo: true, escalones: [{ porcentaje: 15, cobros: 2 }, { porcentaje: 25, cobros: 3 }, { porcentaje: 30, cobros: 3 }] },
  mudanza: { activo: true, escalones: [{ porcentaje: 10, cobros: 2 }] },
  temporal: { activo: true, escalones: [{ porcentaje: 20, cobros: 2 }, { porcentaje: 30, cobros: 3 }] },
  otro: { activo: true, escalones: [{ porcentaje: 10, cobros: 2 }, { porcentaje: 20, cobros: 3 }] },
};

export const CONFIG_POR_DEFECTO: ConfigRetencion = {
  activa: false,
  topePorcentaje: 50,
  topeCobros: 6,
  mesesEntreRetenciones: 12,
  cobrosMinimos: 2,
  motivos: MOTIVOS_POR_DEFECTO,
};

const entero = (valor: unknown): number | null => (typeof valor === 'number' && Number.isInteger(valor) ? valor : null);

/**
 * Valida lo que manda el dueño. Cada escalón tiene que dar al menos lo mismo
 * que el anterior: si no, insistir le empeoraría la oferta al cliente.
 */
export function normalizarConfigRetencion(entrada: unknown): { ok: true; config: ConfigRetencion } | { ok: false; error: string } {
  if (!entrada || typeof entrada !== 'object') return { ok: false, error: 'La configuración no es válida.' };
  const crudo = entrada as Record<string, unknown>;
  if (typeof crudo.activa !== 'boolean') return { ok: false, error: 'Falta si la retención está prendida.' };
  const topePorcentaje = entero(crudo.topePorcentaje);
  if (topePorcentaje === null || topePorcentaje < 1 || topePorcentaje > MAX_PORCENTAJE) {
    return { ok: false, error: `El descuento máximo tiene que ser entre 1% y ${MAX_PORCENTAJE}%.` };
  }
  const topeCobros = entero(crudo.topeCobros);
  if (topeCobros === null || topeCobros < 1 || topeCobros > MAX_COBROS) {
    return { ok: false, error: `La duración máxima tiene que ser entre 1 y ${MAX_COBROS} cobros.` };
  }
  const mesesEntreRetenciones = entero(crudo.mesesEntreRetenciones);
  if (mesesEntreRetenciones === null || mesesEntreRetenciones < 0 || mesesEntreRetenciones > MAX_MESES_ENTRE_RETENCIONES) {
    return { ok: false, error: `El plazo entre rebajas tiene que ser entre 0 y ${MAX_MESES_ENTRE_RETENCIONES} meses.` };
  }
  const cobrosMinimos = entero(crudo.cobrosMinimos);
  if (cobrosMinimos === null || cobrosMinimos < 0 || cobrosMinimos > MAX_COBROS_MINIMOS) {
    return { ok: false, error: `Los cobros mínimos tienen que ser entre 0 y ${MAX_COBROS_MINIMOS}.` };
  }
  const motivosCrudos = crudo.motivos;
  if (!motivosCrudos || typeof motivosCrudos !== 'object') return { ok: false, error: 'Faltan los motivos.' };
  const motivos = {} as Record<MotivoRetencion, MotivoConfigurado>;
  for (const motivo of MOTIVOS_RETENCION) {
    const nombre = CATALOGO_MOTIVOS[motivo].nombre;
    const item = (motivosCrudos as Record<string, unknown>)[motivo];
    if (!item || typeof item !== 'object') return { ok: false, error: `Falta el motivo «${nombre}».` };
    const { activo, escalones } = item as { activo?: unknown; escalones?: unknown };
    if (typeof activo !== 'boolean' || !Array.isArray(escalones) || escalones.length > MAX_ESCALONES) {
      return { ok: false, error: `«${nombre}» puede tener hasta ${MAX_ESCALONES} escalones.` };
    }
    if (activo && escalones.length === 0) return { ok: false, error: `«${nombre}» está prendido pero no tiene escalones.` };
    const leidos: EscalonRetencion[] = [];
    for (const [indice, escalon] of escalones.entries()) {
      const porcentaje = entero((escalon as { porcentaje?: unknown } | null)?.porcentaje);
      const cobros = entero((escalon as { cobros?: unknown } | null)?.cobros);
      const cual = `«${nombre}», escalón ${indice + 1}`;
      if (porcentaje === null || porcentaje < 1 || porcentaje > topePorcentaje) {
        return { ok: false, error: `${cual}: el descuento tiene que ser entre 1% y ${topePorcentaje}% (el máximo de la cuenta).` };
      }
      if (cobros === null || cobros < 1 || cobros > topeCobros) {
        return { ok: false, error: `${cual}: tiene que durar entre 1 y ${topeCobros} cobros (el máximo de la cuenta).` };
      }
      const anterior = leidos.at(-1);
      if (anterior && (porcentaje < anterior.porcentaje || porcentaje * cobros < anterior.porcentaje * anterior.cobros)) {
        return { ok: false, error: `${cual}: tiene que dar al menos lo mismo que el escalón anterior.` };
      }
      leidos.push({ porcentaje, cobros });
    }
    motivos[motivo] = { activo, escalones: leidos };
  }
  return { ok: true, config: { activa: crudo.activa, topePorcentaje, topeCobros, mesesEntreRetenciones, cobrosMinimos, motivos } };
}

/**
 * Lo guardado en la base, con lo que falte completado con lo de por defecto.
 * Un motivo mal guardado no rompe la conversación: queda el de por defecto.
 */
export function leerConfigRetencion(
  fila: { activa: boolean; topePorcentaje: number; topeCobros: number; mesesEntreRetenciones: number; cobrosMinimos: number; motivos: unknown } | null,
): ConfigRetencion {
  if (!fila) return CONFIG_POR_DEFECTO;
  const guardados = fila.motivos && typeof fila.motivos === 'object' ? (fila.motivos as Record<string, unknown>) : {};
  const motivos = {} as Record<MotivoRetencion, MotivoConfigurado>;
  for (const motivo of MOTIVOS_RETENCION) {
    const item = guardados[motivo] as { activo?: unknown; escalones?: unknown } | undefined;
    const escalones = Array.isArray(item?.escalones)
      ? item.escalones.filter(
          (escalon): escalon is EscalonRetencion =>
            entero((escalon as EscalonRetencion | null)?.porcentaje) !== null && entero((escalon as EscalonRetencion | null)?.cobros) !== null,
        )
      : null;
    motivos[motivo] =
      item && typeof item.activo === 'boolean' && escalones ? { activo: item.activo, escalones: escalones.slice(0, MAX_ESCALONES) } : MOTIVOS_POR_DEFECTO[motivo];
  }
  const { activa, topePorcentaje, topeCobros, mesesEntreRetenciones, cobrosMinimos } = fila;
  return { activa, topePorcentaje, topeCobros, mesesEntreRetenciones, cobrosMinimos, motivos };
}

/** El escalón tal como se puede ofrecer: con los topes de la cuenta aplicados aunque lo guardado diga otra cosa. */
export function conTopes(escalon: EscalonRetencion, config: Pick<ConfigRetencion, 'topePorcentaje' | 'topeCobros'>): EscalonRetencion {
  return {
    porcentaje: Math.max(1, Math.min(escalon.porcentaje, config.topePorcentaje, MAX_PORCENTAJE)),
    cobros: Math.max(1, Math.min(escalon.cobros, config.topeCobros, MAX_COBROS)),
  };
}

/** El precio con la rebaja, en centavos, redondeado a pesos enteros y nunca menos de $1. */
export function precioRebajado(precioCentavos: number, porcentaje: number): number {
  const rebajado = Math.round((precioCentavos * (100 - porcentaje)) / 100 / 100) * 100;
  return Math.max(100, Math.min(rebajado, precioCentavos));
}

/** Por qué no corresponde ofrecerle nada a este cliente, o null si se puede. */
export function motivoSinOferta(
  config: ConfigRetencion,
  datos: { estado: string; cobrosHechos: number; ultimaAceptadaAt: Date | null; rebajaVigente: boolean },
  ahora: Date,
): string | null {
  if (!config.activa) return 'apagada';
  if (datos.estado !== 'activa') return 'no_activa';
  if (datos.rebajaVigente) return 'rebaja_vigente';
  if (datos.cobrosHechos < config.cobrosMinimos) return 'pocos_cobros';
  if (datos.ultimaAceptadaAt) {
    const desde = new Date(ahora);
    desde.setMonth(desde.getMonth() - config.mesesEntreRetenciones);
    if (datos.ultimaAceptadaAt > desde) return 'rebaja_reciente';
  }
  return null;
}

/** Los escalones que se pueden ofrecer para un motivo: los de "otro" si ése está apagado o vacío. */
export function escalonesPara(config: ConfigRetencion, motivo: MotivoRetencion): EscalonRetencion[] {
  const propio = config.motivos[motivo];
  if (propio.activo && propio.escalones.length > 0) return propio.escalones;
  const otro = config.motivos.otro;
  return otro.activo ? otro.escalones : [];
}

/** Las preguntas y la regla del motivo, para el prompt. */
export function guiaDelMotivo(motivo: MotivoRetencion): string {
  const { preguntas, regla } = CATALOGO_MOTIVOS[motivo];
  return `Podés preguntarle: ${preguntas.map((pregunta) => `«${pregunta}»`).join(' ')}${regla ? ` ${regla}` : ''}`;
}
