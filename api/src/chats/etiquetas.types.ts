import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import {
  COLORES_ETIQUETA,
  ETIQUETAS_TRATO,
  type EtiquetaTrato,
  LARGO_MAX_DESCRIPCION_ETIQUETA,
  LARGO_MAX_NOMBRE_ETIQUETA,
  MAX_ETIQUETAS,
  type ColorEtiqueta,
} from './etiquetas.rules.js';

/** Una etiqueta como la ve la web, con cuántos chats la tienen. */
export type EtiquetaChatPublica = {
  id: string;
  nombre: string;
  descripcion: string | null;
  color: ColorEtiqueta;
  chats: number;
};

export class CrearEtiquetaDto {
  @IsString()
  @Length(1, LARGO_MAX_NOMBRE_ETIQUETA)
  nombre!: string;

  @IsOptional()
  @IsString()
  @MaxLength(LARGO_MAX_DESCRIPCION_ETIQUETA)
  descripcion?: string | null;

  @IsIn(COLORES_ETIQUETA)
  color!: ColorEtiqueta;
}

export class EditarEtiquetaDto {
  @IsOptional()
  @IsString()
  @Length(1, LARGO_MAX_NOMBRE_ETIQUETA)
  nombre?: string;

  @IsOptional()
  @IsString()
  @MaxLength(LARGO_MAX_DESCRIPCION_ETIQUETA)
  descripcion?: string | null;

  @IsOptional()
  @IsIn(COLORES_ETIQUETA)
  color?: ColorEtiqueta;
}

/** Las etiquetas que quedan en el chat: reemplaza las que tenía. */
export class EtiquetarChatDto {
  @IsArray()
  @ArrayMaxSize(MAX_ETIQUETAS)
  @IsString({ each: true })
  @Length(1, 64, { each: true })
  etiquetaIds!: string[];
}

/** Las etiquetas automáticas de Trato que quedan prendidas (las demás se apagan). */
export class EtiquetasTratoDto {
  @IsArray()
  @ArrayMaxSize(ETIQUETAS_TRATO.length)
  @IsIn(ETIQUETAS_TRATO, { each: true })
  activas!: EtiquetaTrato[];
}
