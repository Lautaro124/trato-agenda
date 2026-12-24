import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { AdminNovedadesController } from '../admin/admin-novedades.controller.js';
import { AgentsController } from '../agents/agents.controller.js';
import { AuthController } from '../auth/auth.controller.js';
import { ChatsController } from '../chats/chats.controller.js';
import { MercadoPagoController } from '../comercio/mercadopago.controller.js';
import { PreferenciasEmailController } from '../notificaciones/preferencias-email.controller.js';
import { ProductosController } from '../comercio/productos.controller.js';
import { PerformanceController } from '../performance/performance.controller.js';
import { SubscriptionController } from '../subscription/subscription.controller.js';
import { WhatsappController } from '../whatsapp/whatsapp.controller.js';
import { EquipoController } from './equipo.controller.js';
import { ACCESO_MIEMBROS, CUALQUIER_MIEMBRO, LECTURA_COMUN, type AccesoMiembros } from './permisos.js';

const reflector = new Reflector();

/** Lo mismo que lee JwtAuthGuard: la marca del handler pisa la de la clase. */
function acceso(clase: abstract new (...args: never[]) => unknown, metodo: string): AccesoMiembros | undefined {
  const handler = (clase.prototype as Record<string, () => unknown>)[metodo];
  if (!handler) throw new Error(`${clase.name}.${metodo} no existe`);
  return reflector.getAllAndOverride<AccesoMiembros | undefined>(ACCESO_MIEMBROS, [handler, clase]);
}

describe('qué endpoints abren a los miembros del equipo', () => {
  it('lo de la cuenta, el plan, los pagos, WhatsApp, el equipo y el admin quedan sólo para el dueño', () => {
    expect(acceso(AuthController, 'eliminarCuenta')).toBeUndefined();
    expect(acceso(AuthController, 'cambiarPassword')).toBeUndefined();
    expect(acceso(AuthController, 'solicitarEmailRecuperacion')).toBeUndefined();
    expect(acceso(SubscriptionController, 'checkout')).toBeUndefined();
    expect(acceso(SubscriptionController, 'cancelar')).toBeUndefined();
    expect(acceso(MercadoPagoController, 'conectar')).toBeUndefined();
    expect(acceso(WhatsappController, 'unlink')).toBeUndefined();
    expect(acceso(AgentsController, 'generate')).toBeUndefined();
    expect(acceso(EquipoController, 'invitar')).toBeUndefined();
    expect(acceso(EquipoController, 'guardarRol')).toBeUndefined();
    expect(acceso(AdminNovedadesController, 'listar')).toBeUndefined();
    expect(acceso(PreferenciasEmailController, 'leer')).toBeUndefined();
    expect(acceso(PreferenciasEmailController, 'actualizar')).toBeUndefined();
  });

  it('las lecturas que usa toda la app quedan abiertas sólo para leer', () => {
    expect(acceso(SubscriptionController, 'estado')).toBe(LECTURA_COMUN);
    expect(acceso(WhatsappController, 'status')).toBe(LECTURA_COMUN);
    expect(acceso(MercadoPagoController, 'estado')).toBe(LECTURA_COMUN);
    expect(acceso(AgentsController, 'me')).toBe(LECTURA_COMUN);
    expect(acceso(AuthController, 'me')).toBe(CUALQUIER_MIEMBRO);
  });

  it('las secciones del panel dependen del rol', () => {
    expect(acceso(ChatsController, 'listar')).toBe('chats');
    expect(acceso(ProductosController, 'listar')).toBe('catalogo');
    // Guardar el panel es un PUT: un miembro con "ver" en Rendimiento lo lee, pero no lo cambia.
    expect(acceso(PerformanceController, 'leerPanel')).toBe('rendimiento');
    expect(acceso(PerformanceController, 'guardarPanel')).toBe('rendimiento');
  });
});
