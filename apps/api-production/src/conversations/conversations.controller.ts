import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Sse, UseGuards } from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import { Observable } from 'rxjs';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { ConversationListQueryDto, SendConversationMessageDto } from './conversations.dto.js';
import { ConversationsService } from './conversations.service.js';

@Controller('bookings/:bookingId/conversation')
@UseGuards(SessionGuard)
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get()
  async open(@CurrentUser() user: AuthenticatedUser, @Param('bookingId', new ParseUUIDPipe()) bookingId: string) {
    return { conversation: await this.conversations.openForBooking(bookingId, user.userId) };
  }

  @Get('messages')
  async messages(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @Query('limit') limit = '50',
    @Query('before') before?: string
  ) {
    return this.conversations.listMessages(bookingId, user.userId, { limit, before });
  }

  @Post('messages')
  async send(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @Body() body: SendConversationMessageDto
  ) {
    return this.conversations.sendMessage(bookingId, user.userId, body);
  }

  @Patch('read')
  async markRead(@CurrentUser() user: AuthenticatedUser, @Param('bookingId', new ParseUUIDPipe()) bookingId: string) {
    return this.conversations.markRead(bookingId, user.userId);
  }

  @Sse('stream')
  stream(@CurrentUser() user: AuthenticatedUser, @Param('bookingId', new ParseUUIDPipe()) bookingId: string): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      let closed = false;
      let stop: (() => Promise<void>) | undefined;
      void this.conversations.subscribe(bookingId, user.userId, (message) => {
        try { subscriber.next({ data: JSON.parse(message) as Record<string, unknown> }); }
        catch { /* Persisted message history remains authoritative. */ }
      }).then(async (unsubscribe) => {
        if (closed) {
          await unsubscribe();
        } else {
          stop = unsubscribe;
          // Signal readiness only after the per-booking Redis subscription is active.
          subscriber.next({ type: 'ready', data: { ready: true } });
        }
      }).catch((error: unknown) => subscriber.error(error));
      return () => { closed = true; if (stop) void stop(); };
    });
  }
}
