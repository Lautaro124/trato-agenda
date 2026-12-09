import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { AuthModule } from '../auth/auth.module.js';
import { EmailModule } from '../email/email.module.js';
import { AccesoEquipoController, EquipoController } from './equipo.controller.js';
import { EquipoService } from './equipo.service.js';

/** Empleados de una cuenta con roles y permisos por sección. Ver permisos.ts. */
@Module({
  // JwtAuthGuard necesita AuthModuleOptions de PassportModule en el árbol de DI.
  imports: [PassportModule.register({ session: false }), AuthModule, EmailModule],
  controllers: [EquipoController, AccesoEquipoController],
  providers: [EquipoService],
})
export class EquipoModule {}
