import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { AuthService } from './auth.service.js';
import { AddRoleDto, ChangePasswordDto, SwitchRoleDto } from './auth.dto.js';

@Controller('me')
@UseGuards(SessionGuard)
export class MeController {
  constructor(private readonly auth: AuthService) {}

  @Get()
  async me(@CurrentUser() user: AuthenticatedUser) {
    return { user: await this.auth.me(user.userId) };
  }

  @Post('roles')
  async addRole(@CurrentUser() user: AuthenticatedUser, @Body() body: AddRoleDto) {
    return { user: await this.auth.addRole(user.userId, body.role, body.businessName) };
  }

  @Post('active-role')
  @HttpCode(200)
  async activeRole(@CurrentUser() user: AuthenticatedUser, @Body() body: SwitchRoleDto) {
    return { user: await this.auth.switchRole(user.userId, body.role) };
  }

  @Patch('role')
  async switchRole(@CurrentUser() user: AuthenticatedUser, @Body() body: SwitchRoleDto) {
    return { user: await this.auth.switchRole(user.userId, body.role) };
  }

  @Patch('password')
  async changePassword(@CurrentUser() user: AuthenticatedUser, @Body() body: ChangePasswordDto) {
    return this.auth.changePassword(user.userId, body.currentPassword, body.newPassword, user.sessionId);
  }

  @Get('sessions')
  async sessions(@CurrentUser() user: AuthenticatedUser) {
    const sessions = await this.auth.listSessions(user.userId);
    return { sessions: sessions.map((session) => ({ ...session, isCurrent: session.id === user.sessionId })) };
  }

  @Post('sessions/:id/revoke')
  async revokeSession(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) sessionId: string) {
    return this.auth.revokeSession(user.userId, sessionId, user.sessionId);
  }
}
