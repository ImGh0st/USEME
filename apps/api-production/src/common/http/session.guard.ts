import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuthenticatedRequest } from './current-user.decorator.js';

function readToken(request: AuthenticatedRequest): string | null {
  const authorization = request.headers.authorization;
  if (authorization?.startsWith('Bearer ')) {
    const value = authorization.slice(7).trim();
    return value || null;
  }
  const cookieValue = request.cookies?.useme_session;
  return typeof cookieValue === 'string' && cookieValue.length >= 32 ? cookieValue : null;
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = readToken(request);
    if (!token) throw new UnauthorizedException('Authentication is required.');

    const tokenHash = createHash('sha256').update(token).digest();
    const session = await this.prisma.userSession.findUnique({
      where: { tokenHash },
      include: { user: { include: { roles: true } } }
    });
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt.getTime() <= Date.now() ||
      session.user.status !== 'ACTIVE'
    ) {
      throw new UnauthorizedException('Your session is no longer valid. Sign in again.');
    }

    const lastSeen = session.lastSeenAt?.getTime() ?? 0;
    if (Date.now() - lastSeen > 5 * 60_000) {
      void this.prisma.userSession.update({
        where: { id: session.id },
        data: { lastSeenAt: new Date() }
      }).catch(() => undefined);
    }

    request.authenticatedUser = {
      userId: session.userId,
      sessionId: session.id,
      activeRole: session.user.activeRole,
      roles: session.user.roles.map((item) => item.role),
      email: session.user.email
    };
    return true;
  }
}
