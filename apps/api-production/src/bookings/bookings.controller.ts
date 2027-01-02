import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { Roles } from '../common/http/roles.decorator.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { BookingTransitionDto, CreateBookingDto, CreateQuoteDto, SelectQuoteDto } from './bookings.dto.js';
import { BookingsService } from './bookings.service.js';

@Controller('bookings')
@UseGuards(SessionGuard, RolesGuard)
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Post()
  @Roles('customer')
  async create(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateBookingDto) {
    return { booking: await this.bookings.create(user.userId, body) };
  }

  @Get()
  async list(@CurrentUser() user: AuthenticatedUser) {
    return { bookings: await this.bookings.listForUser(user.userId) };
  }

  @Get('opportunities')
  @Roles('worker')
  async opportunities(@CurrentUser() user: AuthenticatedUser) {
    return this.bookings.opportunities(user.userId);
  }

  @Get(':id')
  async detail(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return { booking: await this.bookings.detail(user.userId, id) };
  }

  @Post(':id/offers')
  @Roles('worker')
  async submitQuote(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: CreateQuoteDto
  ) {
    return { offer: await this.bookings.submitQuote(user.userId, id, body) };
  }

  @Post(':id/select-offer')
  @Roles('customer')
  async selectQuote(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: SelectQuoteDto
  ) {
    return { selection: await this.bookings.selectQuote(user.userId, id, body.offerId) };
  }

  @Patch(':id/status')
  async transition(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: BookingTransitionDto
  ) {
    return { transition: await this.bookings.transition(user.userId, id, body) };
  }
}


// Existing Expo route alias; keep the canonical /bookings/opportunities endpoint too.
@Controller()
@UseGuards(SessionGuard, RolesGuard)
export class MobileWorkerOpportunitiesController {
  constructor(private readonly bookings: BookingsService) {}

  @Get('worker/opportunities')
  @Roles('worker')
  async opportunities(@CurrentUser() user: AuthenticatedUser) {
    const result = await this.bookings.opportunities(user.userId);
    return {
      opportunities: result.opportunities.map((item) => ({
        id: item.id,
        title: item.title,
        description: item.description,
        urgency: item.urgency,
        categoryName: item.categoryName,
        offerCount: item.offerCount,
        currency: item.currency
      }))
    };
  }
}
