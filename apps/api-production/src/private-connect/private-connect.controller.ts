import {
  Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe,
  Post, Req, UseGuards
} from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { ConfirmPhoneVerificationDto, StartPhoneVerificationDto } from './private-connect.dto.js';
import { PrivateConnectService } from './private-connect.service.js';

@Controller('me/phone-verification')
@UseGuards(SessionGuard)
export class PhoneVerificationController {
  constructor(private readonly privateConnect: PrivateConnectService) {}

  @Get()
  async status(@CurrentUser() user: AuthenticatedUser) {
    return this.privateConnect.phoneStatus(user.userId);
  }

  @Post('start')
  async start(@CurrentUser() user: AuthenticatedUser, @Body() body: StartPhoneVerificationDto) {
    return this.privateConnect.startPhoneVerification(user.userId, body);
  }

  @Post(':challengeId/confirm')
  async confirm(
    @CurrentUser() user: AuthenticatedUser,
    @Param('challengeId', new ParseUUIDPipe()) challengeId: string,
    @Body() body: ConfirmPhoneVerificationDto
  ) {
    return this.privateConnect.confirmPhoneVerification(user.userId, challengeId, body);
  }
}

@Controller()
export class PrivateConnectController {
  constructor(private readonly privateConnect: PrivateConnectService) {}

  @Post('bookings/:bookingId/private-connect')
  @UseGuards(SessionGuard)
  async startCall(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string
  ) {
    return { call: await this.privateConnect.startMaskedCall(user.userId, bookingId) };
  }

  @Post('webhooks/telephony')
  @HttpCode(200)
  async providerWebhook(
    @Req() request: Request & { rawBody?: Buffer },
    @Headers('x-useme-signature') signature?: string
  ) {
    return this.privateConnect.handleProviderWebhook(request.rawBody ?? Buffer.alloc(0), signature);
  }
}
