import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { EmailModule } from '../email/email.module.js';
import { NovedadesModule } from '../novedades/novedades.module.js';
import { AdminGuard } from './admin.guard.js';
import { AdminNovedadesController } from './admin-novedades.controller.js';
import { AdminNovedadesService } from './admin-novedades.service.js';
import { NovedadesEnvioService } from './novedades-envio.service.js';

/** Panel de administrador (ADMIN_EMAILS): por ahora, los emails de novedades. */
@Module({
  // JwtAuthGuard necesita AuthModuleOptions de PassportModule en el árbol de DI.
  imports: [PassportModule.register({ session: false }), EmailModule, NovedadesModule],
  controllers: [AdminNovedadesController],
  providers: [AdminGuard, AdminNovedadesService, NovedadesEnvioService],
})
export class AdminModule {}
