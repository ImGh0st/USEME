import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { WorkersController } from './workers.controller.js';
import { MobileWorkerController } from './mobile-worker.controller.js';
import { WorkersService } from './workers.service.js';
import { WorkerProtectionService } from './worker-protection.service.js';
import { WorkerProtectionController, AdminWorkerProtectionController } from './worker-protection.controller.js';

@Module({
  imports: [BookingsModule],
  controllers: [WorkersController, MobileWorkerController, WorkerProtectionController, AdminWorkerProtectionController],
  providers: [WorkersService, WorkerProtectionService, SessionGuard, RolesGuard],
  exports: [WorkersService]
})
export class WorkersModule {}
