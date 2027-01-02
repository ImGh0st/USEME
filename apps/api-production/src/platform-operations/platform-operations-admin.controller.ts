import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { Roles } from '../common/http/roles.decorator.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import {
  PartnerReviewDto,
  PrivacyReviewDto,
  SafetyReviewDto,
  SupportMessageDto,
  SupportReviewDto,
  VerificationDecisionDto
} from './platform-operations.dto.js';
import { PlatformOperationsService } from './platform-operations.service.js';

@Controller('admin/platform')
@UseGuards(SessionGuard, RolesGuard)
@Roles('admin')
export class PlatformOperationsAdminController {
  constructor(private readonly operations: PlatformOperationsService) {}

  @Get('partners')
  async listPartners() {
    return { partners: await this.operations.adminListPartners() };
  }

  @Patch('partners/:id')
  async reviewPartner(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: PartnerReviewDto
  ) {
    return { partner: await this.operations.adminReviewPartner(user.userId, id, body) };
  }

  @Get('verification-cases')
  async listVerifications() {
    return { verifications: await this.operations.adminListVerifications() };
  }

  @Patch('verification-cases/:id')
  async reviewVerification(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: VerificationDecisionDto
  ) {
    return { verification: await this.operations.adminReviewVerification(user.userId, id, body) };
  }

  @Get('support-cases')
  async listSupportCases() {
    return { supportCases: await this.operations.adminListSupportCases() };
  }

  @Get('support-cases/:id')
  async getSupportCase(@Param('id', new ParseUUIDPipe()) id: string) {
    return { supportCase: await this.operations.adminGetSupportCase(id) };
  }

  @Post('support-cases/:id/messages')
  async addSupportMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: SupportMessageDto
  ) {
    return { supportCase: await this.operations.adminAddSupportMessage(user.userId, id, body) };
  }

  @Patch('support-cases/:id')
  async updateSupportCase(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: SupportReviewDto
  ) {
    return { supportCase: await this.operations.adminUpdateSupportCase(user.userId, id, body) };
  }

  @Get('safety-incidents')
  async listSafetyIncidents() {
    return { incidents: await this.operations.adminListSafetyIncidents() };
  }

  @Get('safety-incidents/:id')
  async getSafetyIncident(@Param('id', new ParseUUIDPipe()) id: string) {
    return { incident: await this.operations.adminGetSafetyIncident(id) };
  }

  @Patch('safety-incidents/:id')
  async updateSafetyIncident(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: SafetyReviewDto
  ) {
    return { incident: await this.operations.adminUpdateSafetyIncident(user.userId, id, body) };
  }

  @Get('privacy-requests')
  async listPrivacyRequests() {
    return { requests: await this.operations.adminListPrivacyRequests() };
  }

  @Patch('privacy-requests/:id')
  async reviewPrivacyRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: PrivacyReviewDto
  ) {
    return { request: await this.operations.adminReviewPrivacyRequest(user.userId, id, body) };
  }
}
