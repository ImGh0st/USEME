import { Module } from '@nestjs/common';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { ContentRightsController, AdminContentRightsController } from './content-rights.controller.js';
import { ContentRightsService } from './content-rights.service.js';

@Module({
  controllers: [ContentRightsController, AdminContentRightsController],
  providers: [ContentRightsService, SessionGuard, RolesGuard],
  exports: [ContentRightsService]
})
export class ContentRightsModule {}
