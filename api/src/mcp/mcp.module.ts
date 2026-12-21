import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ComercioModule } from '../comercio/comercio.module.js';
import { AprobacionesMcpController } from './aprobaciones.controller.js';
import { AprobacionesService } from './aprobaciones.service.js';
import { ConexionesIaController } from './conexiones-ia.controller.js';
import { McpController } from './mcp.controller.js';
import { OAuthController } from './oauth.controller.js';
import { OAuthService } from './oauth.service.js';

/**
 * Conexión de ChatGPT, Claude y otras apps de IA por MCP: el servidor OAuth
 * que las autoriza y el endpoint `/mcp` con las herramientas del catálogo.
 */
@Module({
  imports: [AuthModule, ComercioModule],
  controllers: [OAuthController, McpController, ConexionesIaController, AprobacionesMcpController],
  providers: [OAuthService, AprobacionesService],
})
export class McpModule {}
