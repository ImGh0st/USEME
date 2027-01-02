import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [AdminController],
  providers: [AdminService, SessionGuard, RolesGuard]
})
export class AdminModule {}
