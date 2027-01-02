import { Module } from '@nestjs/common';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { BookingsController, MobileWorkerOpportunitiesController } from './bookings.controller.js';
import { BookingsService } from './bookings.service.js';

@Module({
  controllers: [BookingsController, MobileWorkerOpportunitiesController],
  providers: [BookingsService, SessionGuard, RolesGuard],
  exports: [BookingsService]
})
export class BookingsModule {}
