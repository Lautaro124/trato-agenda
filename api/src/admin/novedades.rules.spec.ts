import { describe, expect, it } from 'vitest';
import { ContenidoInvalidoError, faltantes, LIMITES, normalizarContenido } from './novedades.rules.js';

const API = 'https://api.tratoagenda.com';
const IMAGEN = `${API}/novedades/imagenes/ckimagen1`;

const COMPLETA = {
  asunto: ' Novedades ',
  preheader: 'Resumen',
  titulo: 'Título',
  intro: 'Hola\r\n\r\nque tal',
  novedades: [
    {
      titulo: 'Etiquetas',
      descripcion: 'Texto',
      imagen: { url: IMAGEN, alt: 'Captura' },
      enlace: { texto: 'Ver', url: 'https://tratoagenda.com/chats' },
    },
  ],
  boton: { texto: 'Abrir Trato', url: 'https://tratoagenda.com/inicio' },
};

describe('normalizarContenido', () => {
  it('recorta, normaliza saltos de línea y conserva imagen, link y botón', () => {
    const c = normalizarContenido(COMPLETA, API);
    expect(c.asunto).toBe('Novedades');
    expect(c.intro).toBe('Hola\n\nque tal');
    expect(c.novedades[0]?.imagen?.url).toBe(IMAGEN);
    expect(c.boton?.url).toBe('https://tratoagenda.com/inicio');
    expect(faltantes(c)).toEqual([]);
  });

  it('acepta un borrador vacío y dice qué le falta', () => {
    const c = normalizarContenido({}, API);
    expect(c.novedades).toEqual([]);
    expect(faltantes(c)).toEqual(['el asunto', 'el resumen', 'el título', 'la introducción', 'al menos una novedad']);
  });

  it('rechaza links no https, capturas de otro lado y textos o listas de más', () => {
    const con = (cambio: object) => () => normalizarContenido({ ...COMPLETA, ...cambio }, API);

    expect(con({ boton: { texto: 'x', url: 'javascript:alert(1)' } })).toThrow(ContenidoInvalidoError);
    expect(con({ boton: { texto: 'x', url: 'http://tratoagenda.com' } })).toThrow(/https/);
    expect(con({ novedades: [{ titulo: 't', descripcion: 'd', imagen: { url: 'https://otro.com/a.png', alt: 'a' } }] })).toThrow(
      /panel/,
    );
    expect(con({ novedades: [{ titulo: 't', descripcion: 'd', imagen: { url: `${API}/novedades/imagenes/ck%2F..%2Fx`, alt: 'a' } }] })).toThrow();
    expect(con({ asunto: 'a'.repeat(LIMITES.asunto + 1) })).toThrow(/máximo/);
    // En local la API es http: la captura sigue el esquema de API_PUBLIC_URL, no otro.
    const local = 'http://localhost:4000';
    const captura = (url: string) => ({ ...COMPLETA, novedades: [{ titulo: 't', descripcion: 'd', imagen: { url, alt: 'a' } }] });
    expect(normalizarContenido(captura(`${local}/novedades/imagenes/ck1`), local).novedades[0].imagen?.url).toBe(
      `${local}/novedades/imagenes/ck1`,
    );
    expect(() => normalizarContenido(captura('http://api.tratoagenda.com/novedades/imagenes/ck1'), API)).toThrow(/panel/);
    expect(con({ novedades: Array.from({ length: LIMITES.novedades + 1 }, () => ({ titulo: 't', descripcion: 'd' })) })).toThrow(
      /Hasta/,
    );
    expect(con({ titulo: 42 })).toThrow(/texto/);
    expect(() => normalizarContenido(null, API)).toThrow(ContenidoInvalidoError);
  });

  it('marca como faltante un link o un botón a medias y una captura sin texto', () => {
    const c = normalizarContenido(
      {
        ...COMPLETA,
        novedades: [{ titulo: 't', descripcion: 'd', imagen: { url: IMAGEN, alt: '' }, enlace: { texto: 'Ver', url: '' } }],
        boton: { texto: '', url: 'https://tratoagenda.com' },
      },
      API,
    );
    expect(faltantes(c)).toEqual([
      'el texto de la captura de la novedad 1',
      'el texto y el link de la novedad 1',
      'el texto y el link del botón',
    ]);
  });
});
