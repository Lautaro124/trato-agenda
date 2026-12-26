import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { ComercioModule } from '../comercio/comercio.module.js';
import { EnviosModule } from '../envios/envios.module.js';
import { SoporteModule } from '../soporte/soporte.module.js';
import { ConexionesIaController } from './conexiones-ia.controller.js';
import { McpController } from './mcp.controller.js';
import { OAuthController } from './oauth.controller.js';
import { OAuthService } from './oauth.service.js';

/**
 * Conexión de ChatGPT, Claude y otras apps de IA por MCP: el servidor OAuth
 * que las autoriza y el endpoint `/mcp` con las herramientas del catálogo y de Soporte.
 */
@Module({
  imports: [AgentsModule, AuthModule, ComercioModule, EnviosModule, SoporteModule],
  controllers: [OAuthController, McpController, ConexionesIaController],
  providers: [OAuthService],
})
export class McpModule {}
