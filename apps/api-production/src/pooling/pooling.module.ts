import { Module } from '@nestjs/common';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { AdminPoolController, PoolController } from './pooling.controller.js';
import { PoolingService } from './pooling.service.js';

@Module({
  controllers: [PoolController, AdminPoolController],
  providers: [PoolingService, SessionGuard, RolesGuard],
  exports: [PoolingService]
})
export class PoolingModule {}
