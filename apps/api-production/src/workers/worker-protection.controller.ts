import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { Roles } from '../common/http/roles.decorator.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { WorkerIncidentDto, WorkerIncidentReviewDto, WorkerProtectionInterestDto, WorkerSupportRequestDto, WorkerSupportReviewDto } from './worker-protection.dto.js';
import { WorkerProtectionService } from './worker-protection.service.js';

@Controller('worker/protection')
@UseGuards(SessionGuard, RolesGuard)
@Roles('worker')
export class WorkerProtectionController {
  constructor(private readonly protection: WorkerProtectionService) {}
  @Get('options') options() { return { options: this.protection.options() }; }
  @Get() async mine(@CurrentUser() user: AuthenticatedUser) { return this.protection.listForWorker(user.userId); }
  @Post('interests') async interest(@CurrentUser() user: AuthenticatedUser, @Body() body: WorkerProtectionInterestDto) { return { interest: await this.protection.expressInterest(user.userId, body) }; }
  @Post('incidents') async incident(@CurrentUser() user: AuthenticatedUser, @Body() body: WorkerIncidentDto) { return { incident: await this.protection.reportIncident(user.userId, body) }; }
  @Post('incidents/:id/support') async support(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: WorkerSupportRequestDto) { return { supportCase: await this.protection.requestSupport(user.userId, id, body) }; }
}

@Controller('admin/worker-protection')
@UseGuards(SessionGuard, RolesGuard)
@Roles('admin')
export class AdminWorkerProtectionController {
  constructor(private readonly protection: WorkerProtectionService) {}
  @Get('incidents') async incidents() { return { incidents: await this.protection.adminListIncidents() }; }
  @Patch('incidents/:id') async reviewIncident(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: WorkerIncidentReviewDto) { return { incident: await this.protection.adminReviewIncident(user.userId, id, body) }; }
  @Get('support-cases') async supportCases() { return { supportCases: await this.protection.adminListSupportCases() }; }
  @Patch('support-cases/:id') async reviewSupport(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: WorkerSupportReviewDto) { return { supportCase: await this.protection.adminReviewSupportCase(user.userId, id, body) }; }
}