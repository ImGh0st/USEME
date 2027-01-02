import { BadRequestException, Controller, Get, Param, ParseUUIDPipe, Patch, Query, Sse, UseGuards } from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import { Observable } from 'rxjs';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { NotificationsService } from './notifications.service.js';

@Controller('notifications')
@UseGuards(SessionGuard)
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('unreadOnly') unreadOnly = 'false',
    @Query('limit') limit = '50'
  ) {
    if (!['true', 'false'].includes(unreadOnly)) throw new BadRequestException('unreadOnly must be true or false.');
    return { notifications: await this.notifications.listMine(user.userId, unreadOnly === 'true', limit) };
  }

  @Get('unread-count')
  async unreadCount(@CurrentUser() user: AuthenticatedUser) {
    return { unreadCount: await this.notifications.unreadCount(user.userId) };
  }

  @Patch('read-all')
  async markAllRead(@CurrentUser() user: AuthenticatedUser) {
    return this.notifications.markAllRead(user.userId);
  }

  @Patch(':id/read')
  async markRead(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.notifications.markRead(user.userId, id);
  }

  @Sse('stream')
  stream(@CurrentUser() user: AuthenticatedUser): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      let closed = false;
      let stop: (() => Promise<void>) | undefined;
      void this.notifications.subscribe(user.userId, (message) => {
        try {
          subscriber.next({ data: JSON.parse(message) as Record<string, unknown> });
        } catch {
          // Persisted inbox remains authoritative if a malformed pub/sub frame arrives.
        }
      }).then(async (unsubscribe) => {
        if (closed) {
          await unsubscribe();
        } else {
          stop = unsubscribe;
          // Notify the client only after Redis has acknowledged the subscription.
          // This gives reconnecting clients a reliable point before publishing or replaying work.
          subscriber.next({ type: 'ready', data: { ready: true } });
        }
      }).catch((error: unknown) => subscriber.error(error));
      return () => {
        closed = true;
        if (stop) void stop();
      };
    });
  }
}
