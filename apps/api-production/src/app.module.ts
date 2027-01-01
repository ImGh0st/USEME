import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module.js';
import { RedisModule } from './redis/redis.module.js';
import { HealthModule } from './health/health.module.js';
import { CsrfGuard } from './common/http/csrf.guard.js';
import { RateLimitGuard } from './common/http/rate-limit.guard.js';

@Module({
  imports: [PrismaModule, RedisModule, HealthModule],
  providers: [CsrfGuard, RateLimitGuard]
})
export class AppModule {}
