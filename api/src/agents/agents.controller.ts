import { Body, Controller, Get, Post, Put, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { User } from '../generated/prisma/client.js';
import { AgentsService } from './agents.service.js';
import { AsistentesService, type PanelAsistentes } from './asistentes.service.js';
import {
  aAgentPublico,
  ActualizarAsistentesDto,
  ActualizarDatosClienteDto,
  ActualizarLocalDto,
  ActualizarMensajesDto,
  ActualizarTiposEventoDto,
  GenerarAgenteVentasDto,
  GenerateAgentDto,
  type AgentPublico,
} from './agents.types.js';
import { LECTURA_COMUN, Seccion } from '../equipo/permisos.js';

@Controller('agents')
@UseGuards(JwtAuthGuard)
export class AgentsController {
  constructor(
    private readonly agentsService: AgentsService,
    private readonly asistentes: AsistentesService,
  ) {}

  /** Le permite al front saber si este usuario ya completó el onboarding. */
  @Seccion(LECTURA_COMUN)
  @Get('me')
  async me(@CurrentUser() user: User): Promise<AgentPublico | null> {
    const agent = await this.agentsService.findByUserId(user.id);
    return agent ? aAgentPublico(agent) : null;
  }

  /** «Tus asistentes»: cuáles atienden en el WhatsApp de la cuenta y qué le falta a cada uno. */
  @Seccion('asistente')
  @Get('me/asistentes')
  panelDeAsistentes(@CurrentUser() user: User): Promise<PanelAsistentes> {
    return this.asistentes.panel(user.id);
  }

  @Seccion('asistente')
  @Put('me/asistentes')
  actualizarAsistentes(@CurrentUser() user: User, @Body() dto: ActualizarAsistentesDto): Promise<PanelAsistentes> {
    return this.asistentes.guardar(user.id, dto.asistentes, dto.porDefecto ?? null);
  }

  @Post('generate')
  async generate(@CurrentUser() user: User, @Body() dto: GenerateAgentDto): Promise<AgentPublico> {
    const agent = await this.agentsService.generate(user.id, dto);
    return aAgentPublico(agent);
  }

  /** Onboarding del asistente de ventas (catálogo de productos en vez de agenda). */
  @Post('generate-ventas')
  async generarVentas(@CurrentUser() user: User, @Body() dto: GenerarAgenteVentasDto): Promise<AgentPublico> {
    const agent = await this.agentsService.generarVentas(user.id, dto);
    return aAgentPublico(agent);
  }

  /** Edita reuniones (nombre, duración, precio) sin repetir el onboarding. */
  @Seccion('agenda')
  @Put('me/tipos-evento')
  async actualizarTiposEvento(
    @CurrentUser() user: User,
    @Body() dto: ActualizarTiposEventoDto,
  ): Promise<AgentPublico> {
    const agent = await this.agentsService.actualizarTiposEvento(user.id, dto.tiposEvento, dto);
    return aAgentPublico(agent);
  }

  /** Qué datos le pide el asistente de ventas al cliente (envío, email, campos propios). */
  @Put('me/datos-cliente')
  async actualizarDatosCliente(
    @CurrentUser() user: User,
    @Body() dto: ActualizarDatosClienteDto,
  ): Promise<AgentPublico> {
    const agent = await this.agentsService.actualizarDatosCliente(user.id, dto);
    return aAgentPublico(agent);
  }

  /** Dónde se atiende: el local de un comercio o el lugar de los turnos (LAU-17). */
  @Put('me/local')
  async actualizarLocal(@CurrentUser() user: User, @Body() dto: ActualizarLocalDto): Promise<AgentPublico> {
    const agent = await this.agentsService.actualizarLocal(user.id, dto.local);
    return aAgentPublico(agent);
  }

  /** Los mensajes que el dueño escribe a mano en /asistente (saludo, link de pago, etc.). */
  @Seccion('asistente')
  @Put('me/mensajes')
  async actualizarMensajes(@CurrentUser() user: User, @Body() dto: ActualizarMensajesDto): Promise<AgentPublico> {
    const agent = await this.agentsService.actualizarMensajes(user.id, dto);
    return aAgentPublico(agent);
  }
}
