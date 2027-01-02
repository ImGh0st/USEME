import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { PlatformOperationsController } from './platform-operations.controller.js';
import { PlatformOperationsAdminController } from './platform-operations-admin.controller.js';
import { PlatformOperationsService } from './platform-operations.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [PlatformOperationsController, PlatformOperationsAdminController],
  providers: [PlatformOperationsService, SessionGuard, RolesGuard]
})
export class PlatformOperationsModule {}
