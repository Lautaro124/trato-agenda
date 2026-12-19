/**
 * El lugar donde se atiende, del lado de la pantalla: el local a la calle de
 * un comercio, o dónde da los turnos un asistente de agenda (LAU-17). La forma
 * es la de `LocalPresencial` en api/src/agents/local.ts, y los límites
 * también: si se superan, la API responde 400.
 */

export const DIAS_SEMANA = ["lun", "mar", "mie", "jue", "vie", "sab", "dom"] as const;
export type DiaSemana = (typeof DIAS_SEMANA)[number];

export const NOMBRE_DIA: Record<DiaSemana, string> = {
  lun: "Lunes",
  mar: "Martes",
  mie: "Miércoles",
  jue: "Jueves",
  vie: "Viernes",
  sab: "Sábado",
  dom: "Domingo",
};

export const LARGO_MIN_DIRECCION = 3;
export const LARGO_MAX_DIRECCION = 200;
export const LARGO_MAX_ENLACE = 500;

/** Cada media hora, de 06:00 a 23:30: el local no necesita la precisión de un turno. */
export const HORAS_LOCAL = Array.from({ length: 36 }, (_, i) => {
  const minutos = 6 * 60 + i * 30;
  return `${String(Math.floor(minutos / 60)).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}`;
});

export type FranjaLocal = { dia: DiaSemana; desde: string; hasta: string };

/** Sólo agenda: dónde da los turnos quien tiene un lugar fijo. */
export type TipoLugar = "local" | "casa";

/** Las tres respuestas del paso "¿Dónde atendés?": `ninguno` es `tieneLocal: false`. */
export type OpcionLugar = TipoLugar | "ninguno";

/** Lo que devuelve `GET /agents/me` en `local` y lo que manda `PUT /agents/me/local`. */
/** Cómo contactar al negocio fuera del chat (sólo ventas). Espejo de `ContactoNegocio` en la API. */
export type ContactoNegocio = {
  web?: string;
  /** Sin la arroba. */
  instagram?: string;
  telefono?: string;
  email?: string;
};

export type LocalPresencial = {
  tieneLocal: boolean;
  /** Sólo agenda. */
  lugar?: TipoLugar;
  direccion?: string;
  enlaceUbicacion?: string;
  horarios: FranjaLocal[];
  retiroEnLocal: boolean;
  /** Sólo ventas y con local: referencias para llegar. */
  comoLlegar?: string;
  /** Sólo ventas; tenga o no local. */
  contacto?: ContactoNegocio;
};

/** Un día en pantalla: si abre y sus franjas (una, o dos con el corte del mediodía). */
export type DiaEnPantalla = { abierto: boolean; franjas: Array<{ desde: string; hasta: string }> };
export type SemanaEnPantalla = Record<DiaSemana, DiaEnPantalla>;

/** Lunes a viernes de 09:00 a 18:00: con lo que arranca quien dice que tiene local. */
export function semanaInicial(): SemanaEnPantalla {
  return Object.fromEntries(
    DIAS_SEMANA.map((dia) => [
      dia,
      { abierto: dia !== "sab" && dia !== "dom", franjas: [{ desde: "09:00", hasta: "18:00" }] },
    ]),
  ) as SemanaEnPantalla;
}

/** Lo guardado, en la forma de la pantalla. Un local sin horarios arranca con la semana típica. */
export function semanaDesde(horarios: FranjaLocal[]): SemanaEnPantalla {
  if (horarios.length === 0) return semanaInicial();
  const semana = semanaInicial();
  for (const dia of DIAS_SEMANA) {
    const franjas = horarios
      .filter((franja) => franja.dia === dia)
      .map(({ desde, hasta }) => ({ desde, hasta }))
      .sort((a, b) => a.desde.localeCompare(b.desde));
    semana[dia] = franjas.length > 0 ? { abierto: true, franjas } : { ...semana[dia], abierto: false };
  }
  return semana;
}

export function horariosDe(semana: SemanaEnPantalla): FranjaLocal[] {
  return DIAS_SEMANA.flatMap((dia) =>
    semana[dia].abierto ? semana[dia].franjas.map(({ desde, hasta }) => ({ dia, desde, hasta })) : [],
  );
}

/** Una franja nocturna termina al día siguiente: de 19:00 a 07:00. Mismo criterio que la API. */
export function cruzaMedianoche(franja: { desde: string; hasta: string }): boolean {
  return franja.hasta < franja.desde;
}

/**
 * Por qué un día no se puede guardar, o null. Mismo criterio que
 * problemaDeHorarios en la API. Con `nocturnas` (sólo el horario de atención)
 * la última franja puede terminar al día siguiente, y `anterior`, el día de
 * antes, es para que su noche no se pise con la mañana de este.
 */
export function problemaDelDia(
  dia: DiaEnPantalla,
  { nocturnas = false, anterior }: { nocturnas?: boolean; anterior?: DiaEnPantalla } = {},
): string | null {
  if (!dia.abierto) return null;
  const [primera, segunda] = dia.franjas;
  const invertida = (franja: { desde: string; hasta: string }, puedeCruzar: boolean) =>
    franja.desde === franja.hasta || (cruzaMedianoche(franja) && !puedeCruzar);
  if (invertida(primera, nocturnas && !segunda) || (segunda && invertida(segunda, nocturnas))) {
    return "Tiene que cerrar después de abrir.";
  }
  if (segunda && segunda.desde < primera.hasta) return "La segunda franja tiene que empezar después de la primera.";
  const deLaNoche = nocturnas && anterior?.abierto ? anterior.franjas.at(-1) : undefined;
  if (deLaNoche && cruzaMedianoche(deLaNoche) && primera.desde < deLaNoche.hasta) {
    return "Empieza antes de que termine el horario de la noche anterior.";
  }
  return null;
}

export function problemaDelEnlace(enlace: string): string | null {
  const limpio = enlace.trim();
  if (!limpio) return null;
  try {
    if (new URL(limpio).protocol === "https:" && limpio.length <= LARGO_MAX_ENLACE) return null;
  } catch {
    // Cae al mensaje de abajo.
  }
  return "Pegá el link completo, que empiece con https://";
}

/** En turnos la dirección es obligatoria (es lo único que se carga); en ventas, no. */
export function problemaDeLaDireccion(direccion: string, obligatoria = false): string | null {
  const limpia = direccion.trim();
  if (!limpia) return obligatoria ? "Escribí la dirección." : null;
  return limpia.length < LARGO_MIN_DIRECCION ? "La dirección es demasiado corta." : null;
}

/** Mismos topes y formatos que normalizarContacto en la API (agents/local.ts). */
export const LARGO_MAX_COMO_LLEGAR = 200;
export const LARGO_MAX_WEB = 300;
export const LARGO_MAX_EMAIL = 254;
const INSTAGRAM = /^@?[A-Za-z0-9._]{1,30}$/;
const TELEFONO = /^\+?[0-9][0-9 ()-]{5,24}$/;
// El punto no entra en las partes del dominio: sin cuantificadores que se pisen, no hay retroceso.
const EMAIL = /^[^\s@"<>]+@[^\s@"<>.]+(?:\.[^\s@"<>.]+)+$/;

export type CamposContacto = { web: string; instagram: string; telefono: string; email: string };

/** Por qué cada dato de contacto no se puede guardar; lo vacío vale. */
export function problemasDeContacto(contacto: CamposContacto): Record<keyof CamposContacto, string | null> {
  const web = contacto.web.trim();
  const instagram = contacto.instagram.trim();
  const telefono = contacto.telefono.replace(/\s+/g, " ").trim();
  const email = contacto.email.trim();
  let webMal = false;
  if (web) {
    try {
      webMal = /\s/.test(web) || new URL(web).protocol !== "https:" || web.length > LARGO_MAX_WEB;
    } catch {
      webMal = true;
    }
  }
  return {
    web: webMal ? "Pegá la dirección completa, que empiece con https://" : null,
    instagram: instagram && !INSTAGRAM.test(instagram) ? "Escribí sólo el usuario, por ejemplo @tunegocio." : null,
    telefono: telefono && !TELEFONO.test(telefono) ? "Escribí sólo números, con la característica." : null,
    email: email && (email.length > LARGO_MAX_EMAIL || !EMAIL.test(email)) ? "Revisá el email." : null,
  };
}
