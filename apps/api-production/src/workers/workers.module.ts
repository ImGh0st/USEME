import { Module } from '@nestjs/common';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { MobileWorkerProfileController, WorkersController } from './workers.controller.js';
import { WorkersService } from './workers.service.js';

@Module({
  controllers: [WorkersController, MobileWorkerProfileController],
  providers: [WorkersService, SessionGuard, RolesGuard],
  exports: [WorkersService]
})
export class WorkersModule {}
