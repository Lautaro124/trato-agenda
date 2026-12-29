import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { CoberturaController } from './cobertura.controller.js';
import { CoberturaService } from './cobertura.service.js';

/** Cobertura de las cuentas de servicios. Exporta el servicio para el grafo de ventas. */
@Module({
  // JwtAuthGuard necesita AuthModuleOptions de PassportModule en el árbol de DI.
  imports: [PassportModule.register({ session: false })],
  controllers: [CoberturaController],
  providers: [CoberturaService],
  exports: [CoberturaService],
})
export class CoberturaModule {}
