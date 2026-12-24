import { describe, expect, it } from 'vitest';
import type { Agent } from '../generated/prisma/client.js';
import { construirConfiguracionVentas } from './agent-template-ventas.js';
import { agentePara } from './agente-para.js';
import { asistentesDe, normalizarAsistentes, porDefectoDe, tieneAsistente } from './asistentes.rules.js';

describe('asistentes de la cuenta', () => {
  it('una cuenta de antes tiene sólo el principal', () => {
    expect(asistentesDe({ tipoAsistente: 'ventas' })).toEqual(['ventas']);
    expect(asistentesDe({ tipoAsistente: 'agenda', asistentes: [] })).toEqual(['agenda']);
    expect(tieneAsistente(null, 'ventas')).toBe(false);
  });

  it('ignora lo que no existe y ordena los prendidos', () => {
    expect(asistentesDe({ tipoAsistente: 'ventas', asistentes: ['soporte', 'otro', 'ventas'] })).toEqual(['ventas', 'soporte']);
  });

  it('por defecto atiende el elegido; si está apagado, el principal; si no, el primero', () => {
    const agent = { tipoAsistente: 'ventas', asistentes: ['ventas', 'soporte'] };
    expect(porDefectoDe({ ...agent, asistentePorDefecto: 'soporte' })).toBe('soporte');
    expect(porDefectoDe({ ...agent, asistentePorDefecto: 'agenda' })).toBe('ventas');
    expect(porDefectoDe({ tipoAsistente: 'ventas', asistentes: ['soporte', 'agenda'] })).toBe('soporte');
  });

  it('exige al menos uno y suelta el por defecto que se apagó', () => {
    expect(normalizarAsistentes([], null)).toHaveProperty('error');
    expect(normalizarAsistentes(['chistes'], null)).toHaveProperty('error');
    expect(normalizarAsistentes(['soporte', 'ventas', 'ventas'], 'agenda')).toEqual({
      asistentes: ['ventas', 'soporte'],
      asistentePorDefecto: null,
    });
  });
});

describe('agentePara', () => {
  const agent = {
    tipoAsistente: 'ventas',
    tipoUso: 'otro',
    tipoTitular: 'negocio',
    nombreTitular: 'Mates del Sur',
    nombreBot: 'Nina',
    ...construirConfiguracionVentas({ nombreTitular: 'Mates del Sur', nombreBot: 'Nina' }),
    tiposEvento: [{ nombre: 'Consulta', duracionMin: 30 }],
    horaDesde: '09:00',
    horaHasta: '18:00',
    local: { tieneLocal: false, horarios: [], retiroEnLocal: false },
  } as unknown as Agent;

  it('el principal va tal cual', () => {
    expect(agentePara(agent, 'ventas')).toBe(agent);
  });

  it('para el otro usa la plantilla y las acciones de su tipo, sin afirmar que no hay lugar', () => {
    const calendario = agentePara(agent, 'agenda');
    expect(calendario.tipoAsistente).toBe('agenda');
    expect(calendario.systemPrompt).not.toBe(agent.systemPrompt);
    expect(calendario.allowedActions).not.toContain('crear_pedido');
    expect(calendario.allowedActions.length).toBeGreaterThan(0);
    expect(calendario.local).toBeNull();
  });
});
