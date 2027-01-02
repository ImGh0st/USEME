import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { Roles } from '../common/http/roles.decorator.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import {
  ConfirmExternalBookingDto, CreateTravelRequestDto, CreateTravelSupportCaseDto,
  RegisterTravelAgencyDto, SelectTravelOfferDto, SubmitTravelOfferDto,
  UpdateTravelPartnerDto, UpdateTravelSupportCaseDto, VerifyTravelAgencyDto
} from './travel.dto.js';
import { TravelService } from './travel.service.js';

@Controller('travel')
export class TravelController {
  constructor(private readonly travel: TravelService) {}

  @Get('partners')
  async partners() { return { partners: await this.travel.listPartners() }; }

  @Post('requests')
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('customer')
  async createRequest(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateTravelRequestDto) {
    return { request: await this.travel.createRequest(user.userId, body) };
  }

  @Get('requests')
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('customer')
  async myRequests(@CurrentUser() user: AuthenticatedUser) {
    return { requests: await this.travel.listForUser(user.userId) };
  }

  @Get('requests/:id')
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('customer')
  async detail(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return { request: await this.travel.getRequestForUser(id, user.userId) };
  }

  @Post('agencies')
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('business')
  async registerAgency(@CurrentUser() user: AuthenticatedUser, @Body() body: RegisterTravelAgencyDto) {
    return { agency: await this.travel.registerAgency(user.userId, body) };
  }

  @Get('agent/requests')
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('business')
  async agentRequests(@CurrentUser() user: AuthenticatedUser) {
    return { requests: await this.travel.listAgentRequests(user.userId) };
  }

  @Post('requests/:id/offers')
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('business')
  async submitOffer(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: SubmitTravelOfferDto) {
    return { offer: await this.travel.submitOffer(user.userId, id, body) };
  }

  @Post('requests/:id/select-offer')
  @HttpCode(200)
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('customer')
  async selectOffer(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: SelectTravelOfferDto) {
    return { request: await this.travel.selectOffer(user.userId, id, body) };
  }

  @Post('requests/:id/confirm-booking')
  @HttpCode(200)
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('business')
  async confirmBooking(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: ConfirmExternalBookingDto) {
    return { booking: await this.travel.confirmExternalBooking(user.userId, id, body) };
  }

  @Post('requests/:id/support')
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('customer')
  async openSupport(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: CreateTravelSupportCaseDto) {
    return { supportCase: await this.travel.openSupportCase(user.userId, id, body) };
  }
}

@Controller('admin/travel')
@UseGuards(SessionGuard, RolesGuard)
@Roles('admin')
export class AdminTravelController {
  constructor(private readonly travel: TravelService) {}

  @Get('agencies')
  async agencies() { return { agencies: await this.travel.adminListAgencies() }; }

  @Patch('agencies/:id')
  async verifyAgency(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: VerifyTravelAgencyDto) {
    return { agency: await this.travel.adminVerifyAgency(user.userId, id, body) };
  }

  @Get('partners')
  async partners() { return { partners: await this.travel.listPartners() }; }

  @Patch('partners/:code')
  async updatePartner(@CurrentUser() user: AuthenticatedUser, @Param('code') code: string, @Body() body: UpdateTravelPartnerDto) {
    return { partner: await this.travel.adminUpdatePartner(user.userId, code, body) };
  }

  @Get('support-cases')
  async supportCases() { return { supportCases: await this.travel.adminListSupportCases() }; }

  @Patch('support-cases/:id')
  async updateSupport(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: UpdateTravelSupportCaseDto) {
    return { supportCase: await this.travel.adminUpdateSupportCase(user.userId, id, body) };
  }
}
