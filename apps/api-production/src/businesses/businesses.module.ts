import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { BusinessesController } from './businesses.controller.js';
import { BusinessesService } from './businesses.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [BusinessesController],
  providers: [BusinessesService, SessionGuard, RolesGuard]
})
export class BusinessesModule {}
