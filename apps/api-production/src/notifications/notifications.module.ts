import { Module } from '@nestjs/common';
import { SessionGuard } from '../common/http/session.guard.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';

@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, SessionGuard],
  exports: [NotificationsService]
})
export class NotificationsModule {}
