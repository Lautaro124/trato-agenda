import { describe, expect, it } from 'vitest';
import type { ProductoEncontrado } from '../../../comercio/busqueda.service.js';
import { fotosDeBusqueda } from './catalogo.node.js';

function producto(productoId: string, nombre: string, extra: Partial<ProductoEncontrado> = {}): ProductoEncontrado {
  return {
    productoId,
    codigo: productoId.toUpperCase(),
    nombre,
    categoria: 'Cocción',
    descripcion: '',
    tieneImagen: true,
    fotosDeDetalle: 0,
    precioCentavos: 1_000_000,
    precioFinalCentavos: 1_000_000,
    descuento: null,
    hayStock: true,
    stock: 'hay',
    unidades: 5,
    reservadas: 0,
    stockMinimo: 1,
    ...extra,
  };
}

const SARTEN = producto('sarten', 'Sartén negra');
const BATIDOR = producto('batidor', 'Batidor de alambre');
const TAZA = producto('taza', 'Taza de aluminio negra');

describe('fotosDeBusqueda', () => {
  it('manda las fotos de lo que coincide, sin los parecidos', () => {
    const fotos = fotosDeBusqueda([SARTEN, { ...BATIDOR, soloParecido: true }, TAZA], new Set());

    expect(fotos.map((foto) => foto.productoId)).toEqual(['sarten', 'taza']);
  });

  it('si el mejor resultado ya le llegó en foto, no manda las de los siguientes', () => {
    // "Me gusta la sartén negra" después del listado: no van la taza ni el batidor.
    const fotos = fotosDeBusqueda([SARTEN, BATIDOR, TAZA], new Set(['sarten']));

    expect(fotos).toEqual([]);
  });

  it('si ya le llegó otro que no es el mejor, sólo saltea ése', () => {
    const fotos = fotosDeBusqueda([SARTEN, BATIDOR, TAZA], new Set(['batidor']));

    expect(fotos.map((foto) => foto.productoId)).toEqual(['sarten', 'taza']);
  });

  it('el mejor es el primero que coincide, aunque antes venga un parecido', () => {
    const fotos = fotosDeBusqueda([{ ...BATIDOR, soloParecido: true }, SARTEN, TAZA], new Set(['sarten']));

    expect(fotos).toEqual([]);
  });
});
