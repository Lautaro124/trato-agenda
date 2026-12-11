import { describe, expect, it } from 'vitest';
import { CUIT, RESPONSABLE, renderNovedades, type EdicionNovedades } from './plantilla.js';

const EDICION: EdicionNovedades = {
  asunto: 'Novedades de Trato',
  preheader: 'Etiquetas en tus chats',
  titulo: 'Etiquetas en tus chats',
  intro: 'Subimos una versión nueva.\n\nTe contamos qué cambió.',
  novedades: [
    {
      titulo: 'Etiquetas <nuevas>',
      descripcion: 'Primer párrafo.\n\nSegundo párrafo.',
      imagen: { url: 'https://tratoagenda.com/novedades/v1/etiquetas.png', alt: 'Chats "con" etiquetas' },
      enlace: { texto: 'Ver tus chats', url: 'https://tratoagenda.com/chats' },
    },
    { titulo: 'Sin captura', descripcion: 'Sólo texto.' },
  ],
};

const DESTINATARIO = { nombre: 'Ana María López', urlBaja: 'https://api.tratoagenda.com/novedades/baja?t=abc' };

describe('renderNovedades', () => {
  it('usa el logo del entorno si se pasa y el de producción si no', () => {
    const urlLogo = 'https://develop.tratoagenda.com/email/logo-trato.png';
    expect(renderNovedades(EDICION, DESTINATARIO, { urlLogo }).html).toContain(`src="${urlLogo}"`);
    expect(renderNovedades(EDICION, DESTINATARIO).html).toContain('src="https://tratoagenda.com/email/logo-trato.png"');
    expect(() => renderNovedades(EDICION, DESTINATARIO, { urlLogo: 'javascript:alert(1)' })).toThrow();
  });

  it('arma el asunto, el saludo con el primer nombre y cada novedad con su captura', () => {
    const { asunto, html, texto } = renderNovedades(EDICION, DESTINATARIO);

    expect(asunto).toBe('Novedades de Trato');
    expect(html).toContain('Hola, Ana:');
    expect(html).toContain('Etiquetas &lt;nuevas&gt;');
    expect(html).toContain('src="https://tratoagenda.com/novedades/v1/etiquetas.png"');
    expect(html).toContain('alt="Chats &quot;con&quot; etiquetas"');
    expect(html).toContain('href="https://tratoagenda.com/chats"');
    expect(html).toContain('Novedad 2');
    expect(texto).toContain('1. Etiquetas <nuevas>');
    expect(texto).toContain('Ver tus chats: https://tratoagenda.com/chats');
  });

  it('el pie trae la baja, la privacidad y el responsable, en HTML y en texto', () => {
    const { html, texto } = renderNovedades(EDICION, DESTINATARIO);

    expect(html).toContain('href="https://api.tratoagenda.com/novedades/baja?t=abc"');
    expect(html).toContain('https://tratoagenda.com/privacidad');
    expect(html).toContain(`${RESPONSABLE} · CUIT ${CUIT}`);
    expect(texto).toContain('Darte de baja de las novedades: https://api.tratoagenda.com/novedades/baja?t=abc');
    expect(texto).toContain(`CUIT ${CUIT}`);
  });

  it('sin nombre saluda genérico y escapa un nombre con HTML', () => {
    expect(renderNovedades(EDICION, { urlBaja: DESTINATARIO.urlBaja }).html).toContain('Hola:');
    const { html } = renderNovedades(EDICION, { ...DESTINATARIO, nombre: '<script>x</script>' });
    expect(html).not.toContain('<script>');
    expect(html).toContain('Hola, &lt;script&gt;x&lt;/script&gt;:');
  });

  it('rechaza URLs que no son https y una edición vacía', () => {
    const conUrl = (url: string): EdicionNovedades => ({
      ...EDICION,
      novedades: [{ titulo: 't', descripcion: 'd', enlace: { texto: 'x', url } }],
    });
    expect(() => renderNovedades(conUrl('javascript:alert(1)'), DESTINATARIO)).toThrow(/https/);
    expect(() => renderNovedades(conUrl('http://tratoagenda.com'), DESTINATARIO)).toThrow(/https/);
    expect(() => renderNovedades(EDICION, { urlBaja: 'data:text/html,x' })).toThrow(/https/);
    expect(() => renderNovedades({ ...EDICION, novedades: [] }, DESTINATARIO)).toThrow(/ninguna novedad/);
  });

  it('acepta http sólo de los orígenes propios que se le pasan (local y e2e)', () => {
    const local = {
      ...EDICION,
      novedades: [{ titulo: 't', descripcion: 'd', imagen: { url: 'http://localhost:4000/novedades/imagenes/ck1', alt: 'a' } }],
    };
    const destinatario = { urlBaja: 'http://localhost:3000/novedades/baja?t=abc' };
    const opciones = { origenesHttp: ['http://localhost:4000', 'http://localhost:3000'] };
    const { html } = renderNovedades(local, destinatario, opciones);
    expect(html).toContain('src="http://localhost:4000/novedades/imagenes/ck1"');
    expect(() => renderNovedades(local, destinatario)).toThrow(/https/);
    // Un link escrito a mano sigue exigiendo https aunque sea del mismo origen.
    const link = { ...EDICION, novedades: [{ titulo: 't', descripcion: 'd', enlace: { texto: 'x', url: 'http://localhost:3000/x' } }] };
    expect(() => renderNovedades(link, destinatario, opciones)).toThrow(/https/);
  });

  it('la vista previa puede reemplazar las imágenes, pero sólo después de validarlas', () => {
    const { html } = renderNovedades(EDICION, DESTINATARIO, { resolverImagen: () => 'data:image/png;base64,AAAA' });
    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(html).not.toContain('src="https://tratoagenda.com/novedades/v1/etiquetas.png"');

    const insegura = { ...EDICION, novedades: [{ titulo: 't', descripcion: 'd', imagen: { url: 'http://x.com/a.png', alt: '' } }] };
    expect(() => renderNovedades(insegura, DESTINATARIO, { resolverImagen: (u) => u })).toThrow(/https/);
  });
});
