import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { Roles } from '../common/http/roles.decorator.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import {
  CreatePrivacyRequestDto,
  CreateSafetyIncidentDto,
  CreateSupportCaseDto,
  PartnerApplicationDto,
  SetConsentDto,
  SupportMessageDto,
  VerificationRequestDto
} from './platform-operations.dto.js';
import { PlatformOperationsService } from './platform-operations.service.js';

@Controller()
@UseGuards(SessionGuard, RolesGuard)
export class PlatformOperationsController {
  constructor(private readonly operations: PlatformOperationsService) {}

  @Post('partners')
  @Roles('business')
  async applyPartner(@CurrentUser() user: AuthenticatedUser, @Body() body: PartnerApplicationDto) {
    return { partner: await this.operations.applyPartner(user.userId, body) };
  }

  @Get('partners')
  @Roles('business')
  async listMyPartners(@CurrentUser() user: AuthenticatedUser) {
    return { partners: await this.operations.listMyPartners(user.userId) };
  }

  @Post('verification/cases')
  async requestVerification(@CurrentUser() user: AuthenticatedUser, @Body() body: VerificationRequestDto) {
    return { verification: await this.operations.requestVerification(user.userId, body) };
  }

  @Get('verification/cases')
  async listMyVerifications(@CurrentUser() user: AuthenticatedUser) {
    return { verifications: await this.operations.listMyVerifications(user.userId) };
  }

  @Post('support/cases')
  async createSupportCase(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateSupportCaseDto) {
    return { supportCase: await this.operations.createSupportCase(user.userId, body) };
  }

  @Get('support/cases')
  async listMySupportCases(@CurrentUser() user: AuthenticatedUser) {
    return { supportCases: await this.operations.listMySupportCases(user.userId) };
  }

  @Get('support/cases/:id')
  async getMySupportCase(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return { supportCase: await this.operations.getMySupportCase(user.userId, id) };
  }

  @Post('support/cases/:id/messages')
  async addSupportMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: SupportMessageDto
  ) {
    return { supportCase: await this.operations.addUserSupportMessage(user.userId, id, body) };
  }

  @Post('safety/incidents')
  async createSafetyIncident(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateSafetyIncidentDto) {
    return { incident: await this.operations.createSafetyIncident(user.userId, body) };
  }

  @Get('safety/incidents')
  async listMySafetyIncidents(@CurrentUser() user: AuthenticatedUser) {
    return { incidents: await this.operations.listMySafetyIncidents(user.userId) };
  }

  @Get('privacy/consents')
  async listConsents(@CurrentUser() user: AuthenticatedUser) {
    return { consents: await this.operations.listConsents(user.userId) };
  }

  @Post('privacy/consents/:purpose')
  async setConsent(
    @CurrentUser() user: AuthenticatedUser,
    @Param('purpose') purpose: string,
    @Body() body: SetConsentDto
  ) {
    return { consent: await this.operations.setConsent(user.userId, purpose, body) };
  }

  @Get('privacy/requests')
  async listMyPrivacyRequests(@CurrentUser() user: AuthenticatedUser) {
    return { requests: await this.operations.listMyPrivacyRequests(user.userId) };
  }

  @Post('privacy/requests')
  async createPrivacyRequest(@CurrentUser() user: AuthenticatedUser, @Body() body: CreatePrivacyRequestDto) {
    return { request: await this.operations.createPrivacyRequest(user.userId, body) };
  }

  @Get('privacy/export')
  async getPrivacyExport(@CurrentUser() user: AuthenticatedUser) {
    return { export: await this.operations.getPrivacyExport(user.userId) };
  }
}
