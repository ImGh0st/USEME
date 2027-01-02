import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService
  ) {}

  @Get('live')
  live() {
    return { status: 'ok', service: 'useme-api-production' };
  }

  @Get('ready')
  async ready() {
    try {
      const [postgresReady, redisReady] = await Promise.all([this.prisma.readiness(), this.redis.ping()]);
      if (!postgresReady || !redisReady) throw new Error('A dependency is not ready.');
      return { status: 'ready', service: 'useme-api-production', dependencies: { postgres: 'ready', redis: 'ready' } };
    } catch {
      throw new ServiceUnavailableException('A required service dependency is not ready.');
    }
  }
}
