import { Module } from '@nestjs/common';
import { SessionGuard } from '../common/http/session.guard.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { RedisModule } from '../redis/redis.module.js';
import { ConversationsController } from './conversations.controller.js';
import { ConversationsService } from './conversations.service.js';

@Module({
  imports: [NotificationsModule, RedisModule],
  controllers: [ConversationsController],
  providers: [ConversationsService, SessionGuard],
  exports: [ConversationsService]
})
export class ConversationsModule {}
