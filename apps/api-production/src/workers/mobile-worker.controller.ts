import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { Roles } from '../common/http/roles.decorator.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { BookingsService } from '../bookings/bookings.service.js';
import { UpdateWorkerProfileDto } from './workers.dto.js';
import { WorkersService } from './workers.service.js';

@Controller('worker')
@UseGuards(SessionGuard, RolesGuard)
@Roles('worker')
export class MobileWorkerController {
  constructor(
    private readonly workers: WorkersService,
    private readonly bookings: BookingsService
  ) {}

  @Get('opportunities')
  async opportunities(@CurrentUser() user: AuthenticatedUser) {
    return this.bookings.opportunities(user.userId);
  }

  @Put('profile')
  async updateProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: UpdateWorkerProfileDto
  ) {
    return { profile: await this.workers.updateProfile(user.userId, body) };
  }
}
