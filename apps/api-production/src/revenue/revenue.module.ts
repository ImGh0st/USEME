import { Module } from '@nestjs/common';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { RevenueController } from './revenue.controller.js';
import { RevenueService } from './revenue.service.js';

@Module({
  controllers: [RevenueController],
  providers: [RevenueService, SessionGuard, RolesGuard],
  exports: [RevenueService]
})
export class RevenueModule {}
