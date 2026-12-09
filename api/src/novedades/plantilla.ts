/**
 * Plantilla del email de novedades: lo que cambió en Trato con cada versión
 * que sube a producción, con capturas.
 *
 * Es una función pura, sin imports relativos, para que el script de vista
 * previa (`scripts/novedades-preview.mjs`) la corra con Node directo.
 *
 * El HTML sigue las reglas de los clientes de correo y no las de la web: tablas
 * de 600 px, estilos en línea, sin SVG ni fuentes propias (Gmail y Outlook no
 * los muestran). Todo texto se escapa y toda URL tiene que ser https: el
 * contenido es nuestro, pero el nombre del destinatario no.
 */

/** Paleta de `web/src/app/globals.css`. Sincronizar si cambian los tokens. */
const COLOR = {
  primario: '#d85a30',
  primarioSuave: '#fbede7',
  texto: '#2c2c2a',
  textoSecundario: '#625c52',
  textoApagado: '#837c70',
  enlace: '#b8481f',
  pagina: '#fbf7f2',
  tarjeta: '#ffffff',
  borde: '#e4dccf',
} as const;

/** Copia de `web/src/lib/contacto.ts`: el pie identifica al responsable (Ley 25.326 y Meta). */
export const RESPONSABLE = 'LAUTARO GABRIEL GONZALEZ';
export const CUIT = '20-42672267-5';
export const EMAIL_SOPORTE = 'lautarogonzalez@tratoagenda.com';
export const URL_SITIO = 'https://tratoagenda.com';

const FUENTE = "'Helvetica Neue', Helvetica, Arial, sans-serif";

export type Imagen = {
  /** URL https de la captura, publicada en `web/public/novedades/`. */
  url: string;
  /** Texto alternativo: lo ven quienes tienen las imágenes bloqueadas. */
  alt: string;
};

export type Novedad = {
  titulo: string;
  /** Párrafos separados por una línea en blanco. */
  descripcion: string;
  imagen?: Imagen;
  enlace?: { texto: string; url: string };
};

export type EdicionNovedades = {
  asunto: string;
  /** Resumen que muestran las bandejas al lado del asunto. */
  preheader: string;
  titulo: string;
  intro: string;
  novedades: Novedad[];
  /** Botón final; por defecto, abrir Trato. */
  boton?: { texto: string; url: string };
};

export type Destinatario = {
  /** Primer nombre para el saludo; sin él, "Hola". */
  nombre?: string | null;
  /** Link firmado para darse de baja de las novedades. */
  urlBaja: string;
};

export type EmailRenderizado = { asunto: string; html: string; texto: string };

export type OpcionesPlantilla = {
  /**
   * Sólo para la vista previa: cambia la URL (ya validada) de cada imagen por
   * otra, para verlas antes de publicarlas. En un envío real no se pasa.
   */
  resolverImagen?: (url: string) => string;
  /**
   * Orígenes propios que se aceptan aunque sean http (la API y la web en local
   * y e2e). Nunca se pasa en producción: ver NovedadesService.origenesHttp.
   */
  origenesHttp?: readonly string[];
  /**
   * El logo del encabezado. Lo sirve la web de cada entorno (FRONTEND_URL):
   * con la de producción fija, develop mostraba la imagen rota mientras el
   * archivo no estaba publicado ahí. Sin él, va el de producción.
   */
  urlLogo?: string;
};

function escapar(texto: string): string {
  return texto
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Sólo https: nunca `javascript:`, `data:` ni http (salvo un origen propio en local). */
function urlSegura(url: string, origenesHttp: readonly string[] = []): string {
  let parseada: URL;
  try {
    parseada = new URL(url);
  } catch {
    throw new Error(`URL inválida en el email de novedades: ${url}`);
  }
  const httpPropio = parseada.protocol === 'http:' && origenesHttp.includes(parseada.origin);
  if (parseada.protocol !== 'https:' && !httpPropio) throw new Error(`El email de novedades sólo acepta URLs https: ${url}`);
  return escapar(parseada.href);
}

function parrafos(texto: string): string[] {
  return texto
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function htmlParrafos(texto: string, estilo: string): string {
  return parrafos(texto)
    .map((p) => `<p style="${estilo}">${escapar(p).replaceAll('\n', '<br>')}</p>`)
    .join('');
}

function boton(texto: string, url: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;">
  <tr><td align="center" bgcolor="${COLOR.primario}" style="border-radius:10px;">
    <a href="${urlSegura(url)}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:${FUENTE};font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:10px;">${escapar(texto)}</a>
  </td></tr>
</table>`;
}

function htmlNovedad(novedad: Novedad, indice: number, imagenSrc: (url: string) => string): string {
  const imagen = novedad.imagen
    ? `<tr><td style="padding:0 0 18px 0;">
      <img src="${imagenSrc(novedad.imagen.url)}" alt="${escapar(novedad.imagen.alt)}" width="520" style="display:block;width:100%;max-width:520px;height:auto;border:1px solid ${COLOR.borde};border-radius:12px;">
    </td></tr>`
    : '';
  const enlace = novedad.enlace
    ? `<p style="margin:0;font-family:${FUENTE};font-size:15px;line-height:1.6;"><a href="${urlSegura(novedad.enlace.url)}" target="_blank" style="color:${COLOR.enlace};font-weight:bold;text-decoration:none;">${escapar(novedad.enlace.texto)} &rarr;</a></p>`
    : '';
  return `<tr><td style="padding:${indice === 0 ? '8px' : '28px'} 40px 0 40px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr><td style="padding:0 0 10px 0;">
      <span style="display:inline-block;padding:4px 10px;background:${COLOR.primarioSuave};color:${COLOR.enlace};font-family:${FUENTE};font-size:12px;font-weight:bold;letter-spacing:0.04em;text-transform:uppercase;border-radius:999px;">Novedad ${indice + 1}</span>
    </td></tr>
    <tr><td style="padding:0 0 10px 0;font-family:${FUENTE};font-size:20px;line-height:1.3;font-weight:bold;color:${COLOR.texto};">${escapar(novedad.titulo)}</td></tr>
    <tr><td style="padding:0 0 14px 0;">${htmlParrafos(novedad.descripcion, `margin:0 0 12px 0;font-family:${FUENTE};font-size:15px;line-height:1.6;color:${COLOR.textoSecundario};`)}${enlace}</td></tr>
    ${imagen}
  </table>
</td></tr>`;
}

function textoPlano(edicion: EdicionNovedades, destinatario: Destinatario, saludo: string): string {
  const accion = edicion.boton ?? { texto: 'Abrir Trato', url: `${URL_SITIO}/inicio` };
  const bloques = edicion.novedades.map((n, i) =>
    [
      `${i + 1}. ${n.titulo}`,
      ...parrafos(n.descripcion),
      ...(n.enlace ? [`${n.enlace.texto}: ${n.enlace.url}`] : []),
    ].join('\n\n'),
  );
  return [
    saludo,
    edicion.titulo,
    ...parrafos(edicion.intro),
    ...bloques,
    `${accion.texto}: ${accion.url}`,
    '--',
    'Recibís este email porque tenés una cuenta en Trato.',
    `Darte de baja de las novedades: ${destinatario.urlBaja}`,
    `Política de privacidad: ${URL_SITIO}/privacidad`,
    `Trato es un servicio de ${RESPONSABLE} · CUIT ${CUIT} · República Argentina · ${EMAIL_SOPORTE}`,
  ].join('\n\n');
}

/**
 * Arma el email de una edición para un destinatario. Lanza si una URL no es
 * https o si la edición no trae novedades: mejor frenar el envío que mandar
 * algo roto a todos.
 */
export function renderNovedades(
  edicion: EdicionNovedades,
  destinatario: Destinatario,
  opciones: OpcionesPlantilla = {},
): EmailRenderizado {
  if (edicion.novedades.length === 0) throw new Error('La edición de novedades no trae ninguna novedad.');
  const imagenSrc = (url: string): string => {
    const segura = urlSegura(url, opciones.origenesHttp);
    return opciones.resolverImagen ? escapar(opciones.resolverImagen(new URL(url).href)) : segura;
  };
  const nombre = destinatario.nombre?.trim().split(/\s+/)[0];
  const saludo = nombre ? `Hola, ${nombre}:` : 'Hola:';
  const botonFinal = edicion.boton ?? { texto: 'Abrir Trato', url: `${URL_SITIO}/inicio` };
  const urlBaja = urlSegura(destinatario.urlBaja, opciones.origenesHttp);

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapar(edicion.asunto)}</title>
</head>
<body style="margin:0;padding:0;background:${COLOR.pagina};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapar(edicion.preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.pagina}" style="background:${COLOR.pagina};">
<tr><td align="center" style="padding:32px 12px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
    <tr><td style="padding:0 8px 20px 8px;">
      <a href="${URL_SITIO}" target="_blank" style="text-decoration:none;"><img src="${imagenSrc(opciones.urlLogo ?? `${URL_SITIO}/email/logo-trato.png`)}" width="84" height="29" alt="Trato" style="display:block;border:0;font-family:${FUENTE};font-size:20px;font-weight:bold;color:${COLOR.texto};"></a>
    </td></tr>
    <tr><td bgcolor="${COLOR.tarjeta}" style="background:${COLOR.tarjeta};border:1px solid ${COLOR.borde};border-radius:16px;overflow:hidden;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr><td bgcolor="${COLOR.primario}" style="background:${COLOR.primario};padding:36px 40px;">
          <p style="margin:0 0 8px 0;font-family:${FUENTE};font-size:13px;font-weight:bold;letter-spacing:0.06em;text-transform:uppercase;color:#ffffff;opacity:0.85;">Novedades de Trato</p>
          <h1 style="margin:0;font-family:${FUENTE};font-size:28px;line-height:1.25;font-weight:bold;color:#ffffff;">${escapar(edicion.titulo)}</h1>
        </td></tr>
        <tr><td style="padding:32px 40px 8px 40px;">
          <p style="margin:0 0 12px 0;font-family:${FUENTE};font-size:16px;line-height:1.6;color:${COLOR.texto};font-weight:bold;">${escapar(saludo)}</p>
          ${htmlParrafos(edicion.intro, `margin:0 0 12px 0;font-family:${FUENTE};font-size:15px;line-height:1.6;color:${COLOR.textoSecundario};`)}
        </td></tr>
        ${edicion.novedades.map((n, i) => htmlNovedad(n, i, imagenSrc)).join('\n')}
        <tr><td style="padding:24px 40px 40px 40px;">${boton(botonFinal.texto, botonFinal.url)}</td></tr>
      </table>
    </td></tr>
    <tr><td style="padding:24px 24px 0 24px;font-family:${FUENTE};font-size:12px;line-height:1.6;color:${COLOR.textoApagado};text-align:center;">
      <p style="margin:0 0 8px 0;">Recibís este email porque tenés una cuenta en Trato. ¿Dudas? Respondé este mail o escribinos a <a href="mailto:${EMAIL_SOPORTE}" style="color:${COLOR.textoApagado};">${EMAIL_SOPORTE}</a>.</p>
      <p style="margin:0 0 8px 0;"><a href="${urlBaja}" target="_blank" style="color:${COLOR.textoApagado};text-decoration:underline;">Darme de baja de las novedades</a> &nbsp;·&nbsp; <a href="${URL_SITIO}/privacidad" target="_blank" style="color:${COLOR.textoApagado};text-decoration:underline;">Política de privacidad</a></p>
      <p style="margin:0;">Trato es un servicio de ${escapar(RESPONSABLE)} · CUIT ${escapar(CUIT)} · República Argentina</p>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;

  return { asunto: edicion.asunto, html, texto: textoPlano(edicion, destinatario, saludo) };
}
