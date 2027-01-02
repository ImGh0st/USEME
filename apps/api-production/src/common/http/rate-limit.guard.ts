import { CanActivate, ExecutionContext, Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { RedisService } from '../../redis/redis.service.js';
import { AuthenticatedRequest } from './current-user.decorator.js';

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(private readonly redis: RedisService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const pathOnly = request.originalUrl.split('?')[0];
    if (pathOnly.startsWith('/api/health/') || pathOnly.startsWith('/health/')) return true;
    const isAuth = /^\/api\/auth\/(?:native\/)?(?:login|register|refresh)$/.test(request.originalUrl.split('?')[0]);
    const limit = isAuth ? 10 : 120;
    const windowSeconds = isAuth ? 900 : 60;
    const address = request.ip || request.socket.remoteAddress || 'unknown';
    const actor = request.authenticatedUser?.userId ?? createHash('sha256').update(address).digest('hex');
    const path = request.route?.path ?? request.path;
    const key = `useme:ratelimit:v1:${isAuth ? 'auth' : 'api'}:${createHash('sha256').update(actor).digest('hex')}:${String(path).slice(0, 120)}`;
    const count = await this.redis.incrementWindow(key, windowSeconds);
    if (count > limit) {
      throw new HttpException('Request rate limit reached. Please try again later.', HttpStatus.TOO_MANY_REQUESTS);
    }
    return true;
  }
}
