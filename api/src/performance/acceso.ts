import { ConflictException } from '@nestjs/common';
import { tieneAsistente, type ConAsistentes } from '../agents/asistentes.rules.js';

/** Rendimiento es de quien vende (los chats y productos) o tiene Soporte (los tickets): si no, 409. */
export function exigirRendimiento<T extends ConAsistentes>(agent: T | null): T {
  if (!agent || !(tieneAsistente(agent, 'ventas') || tieneAsistente(agent, 'soporte'))) {
    throw new ConflictException('El rendimiento es para las cuentas que venden o que tienen Soporte.');
  }
  return agent;
}
