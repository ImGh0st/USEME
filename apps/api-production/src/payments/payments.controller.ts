import {
  BadRequestException, Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, ParseUUIDPipe,
  Post, RawBodyRequest, Req, UseGuards
} from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { CreateRazorpayOrderDto, VerifyRazorpayCheckoutDto } from './payments.dto.js';
import { PaymentsService } from './payments.service.js';

@Controller('bookings/:bookingId/payments')
@UseGuards(SessionGuard)
export class BookingPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  async listPayments(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string
  ) {
    return this.payments.listBookingPayments(user.userId, bookingId);
  }

  @Post('razorpay/verify')
  async verifyRazorpayCheckout(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @Body() body: VerifyRazorpayCheckoutDto
  ) {
    return this.payments.verifyRazorpayCheckout(user.userId, bookingId, body);
  }

  @Post('razorpay-order')
  async createRazorpayOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @Body() body: CreateRazorpayOrderDto
  ) {
    return { order: await this.payments.createRazorpayOrder(user.userId, bookingId, body) };
  }
}

@Controller('webhooks')
export class PaymentWebhooksController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('razorpay')
  @HttpCode(HttpStatus.OK)
  async razorpay(@Req() request: RawBodyRequest<Request>, @Headers('x-razorpay-signature') signature?: string) {
    const rawBody = request.rawBody;
    if (!rawBody || rawBody.length === 0) {
      throw new BadRequestException('Raw webhook body is unavailable for signature verification.');
    }
    return this.payments.handleRazorpayWebhook(rawBody, signature);
  }
}
