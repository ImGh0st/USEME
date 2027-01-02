import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { AuthenticatedRequest } from './current-user.decorator.js';

@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) return true;
    // Telephony callbacks are authenticated by the provider HMAC signature in the callback controller.
    const webhookPath = request.originalUrl.split('?')[0];
    if (webhookPath === '/api/webhooks/telephony' || webhookPath === '/api/webhooks/razorpay') return true;

    const client = request.headers['x-useme-client'];
    if (client !== 'web' && client !== 'mobile') {
      throw new ForbiddenException('Missing or invalid USEME client request header.');
    }

    if (client === 'mobile') {
      if (request.cookies?.useme_session) {
        throw new ForbiddenException('Mobile mutations must use bearer-token authentication, not browser session cookies.');
      }
      return true;
    }

    const origin = request.headers.origin;
    const host = request.get('host');
    if (!origin || !host) {
      throw new ForbiddenException('A browser Origin header is required for cookie-authenticated mutations.');
    }
    let originHost: string;
    try {
      const parsed = new URL(origin);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('unsupported origin scheme');
      originHost = parsed.host;
    } catch {
      throw new ForbiddenException('The browser Origin header is invalid.');
    }
    if (originHost.toLowerCase() !== host.toLowerCase()) {
      throw new ForbiddenException('Cross-origin browser mutations are not allowed.');
    }
    return true;
  }
}
