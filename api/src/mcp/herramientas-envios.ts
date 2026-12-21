import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  ACCIONES_SIN_TARIFA,
  DIAS_DESPACHO,
  ESTADOS_ZONA,
  LARGO_MAX_INSTRUCCIONES,
  LARGO_MAX_NOMBRE_ZONA,
  MAX_COBERTURAS,
  MAX_DIAS_PLAZO,
  MAX_IMPORTE_CENTAVOS,
  MONEDAS_ENVIO,
  NIVELES,
  etiquetaDeCobertura,
  type Conflicto,
  type DatosZona,
} from '../envios/envios.rules.js';
import type { ConfiguracionEnviosVista, ZonaVista } from '../envios/envios.service.js';
import type { DependenciasHerramientas } from './herramientas.js';
import { aCentavos, capturar, error, ok } from './herramientas-comunes.js';

const id = z.string().min(1).max(64);
const ID_GEOREF = /^\d{2,12}$/;

function pesos(centavos: number | null): number | null {
  return centavos === null ? null : centavos / 100;
}

function centavos(unidades: number | null | undefined): number | null {
  return unidades === null || unidades === undefined ? null : aCentavos(unidades);
}

export function zonaParaIA(zona: ZonaVista) {
  return {
    id: zona.id,
    nombre: zona.nombre,
    activa: zona.activa,
    estado: zona.estado,
    domicilio: zona.domicilio,
    sucursal: zona.sucursal,
    tarifa_domicilio: pesos(zona.tarifaDomicilioCentavos),
    tarifa_sucursal: pesos(zona.tarifaSucursalCentavos),
    gratis_desde: pesos(zona.gratisDesdeCentavos),
    preparacion_dias: zona.preparacionDias,
    transporte_desde_dias: zona.transporteDesdeDias,
    transporte_hasta_dias: zona.transporteHastaDias,
    dias_despacho: zona.diasDespacho,
    instrucciones: zona.instrucciones,
    coberturas: zona.coberturas.map((c) => ({
      nivel: c.nivel,
      provincia_id: c.provinciaId,
      localidad_id: c.localidadId,
      cp: c.cp,
      lugar: etiquetaDeCobertura(c),
    })),
  };
}

function configuracionParaIA(c: ConfiguracionEnviosVista) {
  return {
    activo: c.activo,
    pais: c.pais,
    moneda: c.moneda,
    sin_tarifa: c.sinTarifa,
    hace_envios: c.haceEnvios,
    retiro_en_local: c.retiroEnLocal,
  };
}

function conflictosParaIA(conflictos: Conflicto[]) {
  return conflictos.map((c) => ({ lugar: c.lugar, modalidad: c.modalidad, zonas: c.zonas }));
}

/** Lo que devuelve crear, editar o activar: si chocó con otra zona, quedó pausada y se explica. */
function resultadoZona({ zona, conflictos }: { zona: ZonaVista; conflictos: Conflicto[] }) {
  return {
    zona: zonaParaIA(zona),
    ...(conflictos.length > 0
      ? {
          conflictos: conflictosParaIA(conflictos),
          aviso: 'La zona quedó pausada porque cubre el mismo lugar y modalidad que otra activa. Pausá o cambiá una de las dos.',
        }
      : {}),
  };
}

const importe = z
  .number()
  .finite()
  .min(0)
  .max(MAX_IMPORTE_CENTAVOS / 100)
  .nullable()
  .optional();
const diasPlazo = z.number().int().min(0).max(MAX_DIAS_PLAZO).nullable().optional();

const cobertura = z.object({
  nivel: z.enum(NIVELES).describe('cp, localidad, provincia o pais (todo el país).'),
  provincia_id: z.string().regex(ID_GEOREF).nullable().optional().describe('Id de provincia de buscar_ubicacion.'),
  localidad_id: z.string().regex(ID_GEOREF).nullable().optional().describe('Id de localidad de buscar_ubicacion.'),
  cp: z.string().regex(/^\d{4}$/).nullable().optional().describe('Código postal de 4 dígitos.'),
});

const camposZona = {
  nombre: z.string().min(1).max(LARGO_MAX_NOMBRE_ZONA),
  activa: z.boolean().optional().describe('true por defecto. Si choca con otra zona activa, queda pausada.'),
  estado: z
    .enum(ESTADOS_ZONA)
    .describe('tarifa: precio fijo. cotizacion: se cotiza aparte. sin_cobertura: no se envía a esos lugares.'),
  domicilio: z.boolean().describe('Envío a domicilio.'),
  sucursal: z.boolean().describe('Envío a sucursal del correo.'),
  tarifa_domicilio: importe.describe('En unidades de la moneda de envíos (no centavos).'),
  tarifa_sucursal: importe.describe('En unidades de la moneda de envíos (no centavos).'),
  gratis_desde: importe.describe('Compra mínima para envío gratis, en unidades de la moneda. null = nunca gratis.'),
  preparacion_dias: diasPlazo,
  transporte_desde_dias: diasPlazo,
  transporte_hasta_dias: diasPlazo,
  dias_despacho: z.array(z.enum(DIAS_DESPACHO)).max(DIAS_DESPACHO.length).optional(),
  instrucciones: z.string().max(LARGO_MAX_INSTRUCCIONES).nullable().optional().describe('Lo que el asistente le aclara al cliente.'),
  coberturas: z
    .array(cobertura)
    .min(1)
    .max(MAX_COBERTURAS)
    .describe('Los lugares que cubre. Los ids salen de buscar_ubicacion.'),
};
const esquemaZona = z.object(camposZona);
type ZonaEntrada = z.infer<typeof esquemaZona>;

/** Lo que se mandó o, si no vino, lo guardado. null en lo que se manda borra el valor. */
function elegir<T>(nuevo: T | null | undefined, guardado: T | null | undefined): T | null {
  return nuevo !== undefined ? nuevo : (guardado ?? null);
}

function aDatosZona(entrada: Partial<ZonaEntrada>, base?: ZonaVista): DatosZona {
  const monto = (nuevo: number | null | undefined, guardado: number | null | undefined) =>
    nuevo !== undefined ? centavos(nuevo) : (guardado ?? null);
  return {
    nombre: entrada.nombre ?? base?.nombre ?? '',
    activa: entrada.activa ?? base?.activa ?? true,
    estado: entrada.estado ?? base?.estado ?? 'tarifa',
    domicilio: entrada.domicilio ?? base?.domicilio ?? false,
    sucursal: entrada.sucursal ?? base?.sucursal ?? false,
    tarifaDomicilioCentavos: monto(entrada.tarifa_domicilio, base?.tarifaDomicilioCentavos),
    tarifaSucursalCentavos: monto(entrada.tarifa_sucursal, base?.tarifaSucursalCentavos),
    gratisDesdeCentavos: monto(entrada.gratis_desde, base?.gratisDesdeCentavos),
    preparacionDias: elegir(entrada.preparacion_dias, base?.preparacionDias),
    transporteDesdeDias: elegir(entrada.transporte_desde_dias, base?.transporteDesdeDias),
    transporteHastaDias: elegir(entrada.transporte_hasta_dias, base?.transporteHastaDias),
    diasDespacho: entrada.dias_despacho ?? base?.diasDespacho ?? [],
    instrucciones: elegir(entrada.instrucciones, base?.instrucciones),
    coberturas: entrada.coberturas
      ? entrada.coberturas.map((c) => ({
          nivel: c.nivel,
          provinciaId: c.provincia_id ?? null,
          localidadId: c.localidad_id ?? null,
          cp: c.cp ?? null,
        }))
      : (base?.coberturas.map(({ nivel, provinciaId, localidadId, cp }) => ({ nivel, provinciaId, localidadId, cp })) ?? []),
  };
}

/** Configuración de envíos y zonas (LAU-102), con las mismas validaciones que la web (validarZona en el servicio). */
export function registrarEnvios(servidor: McpServer, deps: DependenciasHerramientas, userId: string): void {
  const { envios } = deps;

  async function zonaPropia(zonaId: string): Promise<ZonaVista | null> {
    return (await envios.listarZonas(userId)).find((z) => z.id === zonaId) ?? null;
  }

  servidor.registerTool(
    'ver_envios',
    {
      title: 'Ver envíos',
      description:
        'La configuración de envíos (si el asistente cotiza envíos, moneda, qué hace con un destino sin tarifa) y todas ' +
        'las zonas con sus tarifas, plazos y lugares. Los montos van en unidades de la moneda.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      capturar(async () => {
        const [configuracion, zonas, conflictos] = await Promise.all([
          envios.configuracion(userId),
          envios.listarZonas(userId),
          envios.conflictos(userId),
        ]);
        return ok({
          configuracion: configuracionParaIA(configuracion),
          zonas: zonas.map(zonaParaIA),
          conflictos: conflictosParaIA(conflictos),
        });
      }),
  );

  servidor.registerTool(
    'buscar_ubicacion',
    {
      title: 'Buscar una provincia, localidad o código postal',
      description: 'Busca lugares de Argentina para cargar en las coberturas de una zona. Devuelve sus ids.',
      inputSchema: z.object({ texto: z.string().min(2).max(80) }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    // Busca en el catálogo de lugares en memoria: no toca la base ni datos de la cuenta.
    ({ texto }) =>
      ok(
        envios.ubicaciones(texto).map((u) => ({
          nivel: u.nivel,
          provincia_id: u.provinciaId,
          localidad_id: u.localidadId,
          cp: u.cp,
          lugar: u.etiqueta,
        })),
      ),
  );

  servidor.registerTool(
    'configurar_envios',
    {
      title: 'Configurar envíos',
      description: 'Cambia sólo lo que se mande de la configuración general de envíos.',
      inputSchema: z.object({
        activo: z.boolean().optional().describe('true: el asistente cotiza envíos con las zonas.'),
        moneda: z.enum(MONEDAS_ENVIO).optional().describe('Moneda de las tarifas.'),
        sin_tarifa: z
          .enum(ACCIONES_SIN_TARIFA)
          .optional()
          .describe('Qué hace con un destino sin tarifa: cotizar_aparte o derivar al dueño.'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        if (entrada.activo === undefined && entrada.moneda === undefined && entrada.sin_tarifa === undefined) {
          return error('Mandá algo para cambiar: activo, moneda o sin_tarifa.');
        }
        const guardada = await envios.guardarConfiguracion(userId, {
          activo: entrada.activo,
          moneda: entrada.moneda,
          sinTarifa: entrada.sin_tarifa,
        });
        return ok(configuracionParaIA(guardada));
      }),
  );

  servidor.registerTool(
    'crear_zona_envio',
    {
      title: 'Crear una zona de envío',
      description:
        'Una zona con sus lugares, modalidades, tarifas y plazos. Si cubre el mismo lugar y modalidad que otra activa, ' +
        'se guarda pausada y se devuelven los conflictos.',
      inputSchema: esquemaZona,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (entrada) => capturar(async () => ok(resultadoZona(await envios.guardarZona(userId, null, aDatosZona(entrada))))),
  );

  servidor.registerTool(
    'editar_zona_envio',
    {
      title: 'Editar una zona de envío',
      description:
        'Cambia sólo los campos que se manden (los ids salen de ver_envios). coberturas reemplaza la lista entera de lugares.',
      inputSchema: esquemaZona.partial().extend({ id }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        const { id: zonaId, ...cambios } = entrada;
        const actual = await zonaPropia(zonaId);
        if (!actual) return error('No existe esa zona.');
        return ok(resultadoZona(await envios.guardarZona(userId, zonaId, aDatosZona(cambios, actual))));
      }),
  );

  servidor.registerTool(
    'activar_zona_envio',
    {
      title: 'Pausar o reactivar una zona de envío',
      description: 'activa false la pausa sin borrarla; true la vuelve a usar si no choca con otra activa.',
      inputSchema: z.object({ id, activa: z.boolean() }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (entrada) => capturar(async () => ok(resultadoZona(await envios.cambiarActiva(userId, entrada.id, entrada.activa)))),
  );

  servidor.registerTool(
    'eliminar_zona_envio',
    {
      title: 'Borrar una zona de envío',
      description: 'Borra una zona y sus lugares. Para dejarla de usar sin perderla, usá activar_zona_envio.',
      inputSchema: z.object({ id }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (entrada) =>
      capturar(async () => {
        const actual = await zonaPropia(entrada.id);
        if (!actual) return error('No existe esa zona.');
        await envios.eliminarZona(userId, entrada.id);
        return ok({ eliminada: true, id: entrada.id, nombre: actual.nombre });
      }),
  );
}
