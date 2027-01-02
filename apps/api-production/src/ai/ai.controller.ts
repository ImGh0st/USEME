import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { AiAssistDto } from './ai.dto.js';
import { AiAssistantService } from './ai.service.js';

@Controller('ai')
@UseGuards(SessionGuard)
export class AiController {
  constructor(private readonly ai: AiAssistantService) {}

  @Get('capabilities')
  capabilities() {
    return this.ai.capabilities();
  }

  @Post('assist')
  async assist(@CurrentUser() user: AuthenticatedUser, @Body() body: AiAssistDto) {
    return { assistance: await this.ai.assist(user.userId, body) };
  }
}
