import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module.js';
import { RedisModule } from './redis/redis.module.js';
import { HealthModule } from './health/health.module.js';

@Module({
  imports: [PrismaModule, RedisModule, HealthModule]
})
export class AppModule {}
