import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { RedisModule } from '../redis/redis.module.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { AiController } from './ai.controller.js';
import { AiAssistantService } from './ai.service.js';

@Module({
  imports: [PrismaModule, RedisModule],
  controllers: [AiController],
  providers: [AiAssistantService, SessionGuard]
})
export class AiModule {}
