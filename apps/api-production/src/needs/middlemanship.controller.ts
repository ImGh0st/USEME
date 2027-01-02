import {
  Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards
} from '@nestjs/common';
import { AuthenticatedUser, CurrentUser } from '../common/http/current-user.decorator.js';
import { Roles } from '../common/http/roles.decorator.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import {
  AddProviderAssignmentDto, ProviderAssignmentResponseDto, TransitionMiddlemanshipCaseDto
} from './needs.dto.js';
import { MiddlemanshipService } from './middlemanship.service.js';

@Controller('middlemanship')
@UseGuards(SessionGuard, RolesGuard)
export class MiddlemanshipController {
  constructor(private readonly middlemanship: MiddlemanshipService) {}

  @Get('cases')
  @Roles('customer', 'worker', 'admin')
  async list(@CurrentUser() user: AuthenticatedUser) {
    return { cases: await this.middlemanship.listForUser(user.userId, user.roles.includes('admin')) };
  }

  @Get('cases/:caseId')
  @Roles('customer', 'worker', 'admin')
  async detail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('caseId', new ParseUUIDPipe()) caseId: string
  ) {
    return {
      case: await this.middlemanship.getById(
        user.userId, caseId, user.roles.includes('admin')
      )
    };
  }

  // Assignment is a platform-operated matching action, not a customer or provider self-service
  // operation. The service also checks worker availability, skill, category and partner authority.
  @Post('cases/:caseId/assignments')
  @Roles('admin')
  async assignProvider(
    @CurrentUser() user: AuthenticatedUser,
    @Param('caseId', new ParseUUIDPipe()) caseId: string,
    @Body() body: AddProviderAssignmentDto
  ) {
    return {
      assignment: await this.middlemanship.addAssignment(user.userId, caseId, body)
    };
  }

  @Patch('assignments/:assignmentId/respond')
  @Roles('worker')
  async respondToAssignment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('assignmentId', new ParseUUIDPipe()) assignmentId: string,
    @Body() body: ProviderAssignmentResponseDto
  ) {
    return {
      assignment: await this.middlemanship.respondToAssignment(user.userId, assignmentId, body)
    };
  }

  // Case-level state transitions and audit inspection are reserved for authorized staff.
  @Patch('cases/:caseId/status')
  @Roles('admin')
  async transition(
    @CurrentUser() user: AuthenticatedUser,
    @Param('caseId', new ParseUUIDPipe()) caseId: string,
    @Body() body: TransitionMiddlemanshipCaseDto
  ) {
    return {
      transition: await this.middlemanship.transitionCase(user.userId, caseId, body)
    };
  }

  @Get('cases/:caseId/audit')
  @Roles('admin')
  async audit(@Param('caseId', new ParseUUIDPipe()) caseId: string) {
    return { events: await this.middlemanship.auditEvents(caseId) };
  }
}
