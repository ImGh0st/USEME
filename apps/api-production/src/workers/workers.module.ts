import { Module } from '@nestjs/common';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { WorkersController } from './workers.controller.js';
import { WorkersService } from './workers.service.js';

@Module({
  controllers: [WorkersController],
  providers: [WorkersService, SessionGuard, RolesGuard],
  exports: [WorkersService]
})
export class WorkersModule {}
