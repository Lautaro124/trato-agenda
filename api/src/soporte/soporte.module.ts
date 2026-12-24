import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { SoporteController } from './soporte.controller.js';
import { SoporteService } from './soporte.service.js';

@Module({
  // JwtAuthGuard necesita AuthModuleOptions de PassportModule en el árbol de DI.
  imports: [PassportModule.register({ session: false })],
  controllers: [SoporteController],
  providers: [SoporteService],
  exports: [SoporteService],
})
export class SoporteModule {}
