import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { AuthenticatedRequest } from './current-user.decorator.js';

@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) return true;
    const client = request.headers['x-useme-client'];
    if (client !== 'web' && client !== 'mobile') {
      throw new ForbiddenException('Missing or invalid USEME client request header.');
    }
    if (client === 'web' && request.cookies?.useme_session && !request.headers.origin) {
      throw new ForbiddenException('A browser Origin header is required for cookie-authenticated mutations.');
    }
    return true;
  }
}
