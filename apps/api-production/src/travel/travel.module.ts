import { Module } from '@nestjs/common';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { TravelController, AdminTravelController } from './travel.controller.js';
import { TravelService } from './travel.service.js';

@Module({
  controllers: [TravelController, AdminTravelController],
  providers: [TravelService, SessionGuard, RolesGuard],
  exports: [TravelService]
})
export class TravelModule {}
