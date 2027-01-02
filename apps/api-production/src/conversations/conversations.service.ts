import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
  ServiceUnavailableException
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { openSensitiveText, sealSensitiveText } from '../security/sensitive-encryption.js';
import { ConversationListQueryDto, SendConversationMessageDto } from './conversations.dto.js';

type BookingContext = {
  id: string;
  customerUserId: string;
  workerUserId: string | null;
  status: string;
};

@Injectable()
export class ConversationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly notifications: NotificationsService
  ) {}

  private async bookingForParticipant(bookingId: string, userId: string): Promise<BookingContext> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: { id: true, customerUserId: true, workerUserId: true, status: true }
    });
    if (!booking || (booking.customerUserId !== userId && booking.workerUserId !== userId)) {
      throw new NotFoundException('Booking not found.');
    }
    if (!booking.workerUserId) throw new ConflictException('Private booking messages become available after a worker is assigned.');
    return booking;
  }

  private async ensureConversation(booking: BookingContext) {
    let conversation = await this.prisma.bookingConversation.findUnique({ where: { bookingId: booking.id } });
    if (!conversation) {
      try {
        conversation = await this.prisma.bookingConversation.create({ data: { bookingId: booking.id } });
      } catch (error: unknown) {
        if (!(typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002')) throw error;
        conversation = await this.prisma.bookingConversation.findUnique({ where: { bookingId: booking.id } });
      }
    }
    if (!conversation) throw new ServiceUnavailableException('Booking conversation could not be opened.');
    await this.prisma.conversationMember.createMany({
      data: [
        { conversationId: conversation.id, userId: booking.customerUserId },
        { conversationId: conversation.id, userId: booking.workerUserId! }
      ],
      skipDuplicates: true
    });
    return conversation;
  }

  private async ensureParticipant(conversationId: string, userId: string) {
    const member = await this.prisma.conversationMember.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
      select: { conversationId: true, userId: true }
    });
    if (!member) throw new NotFoundException('Conversation not found.');
  }

  private present(row: {
    id: string;
    conversationId: string;
    senderUserId: string;
    bodyEncrypted: string;
    createdAt: Date;
    sender?: { displayName: string };
  }) {
    return {
      id: row.id,
      conversationId: row.conversationId,
      senderUserId: row.senderUserId,
      senderName: row.sender?.displayName ?? 'USEME user',
      body: openSensitiveText(row.bodyEncrypted),
      createdAt: row.createdAt
    };
  }

  async openForBooking(bookingId: string, userId: string) {
    const booking = await this.bookingForParticipant(bookingId, userId);
    const conversation = await this.ensureConversation(booking);
    const members = await this.prisma.conversationMember.findMany({
      where: { conversationId: conversation.id },
      include: { user: { select: { id: true, displayName: true } } }
    });
    return {
      id: conversation.id,
      bookingId,
      status: booking.status,
      members: members.map((member) => ({
        userId: member.userId,
        displayName: member.user.displayName,
        lastReadAt: member.lastReadAt
      })),
      lastMessageAt: conversation.lastMessageAt
    };
  }

  async listMessages(bookingId: string, userId: string, input: ConversationListQueryDto) {
    const booking = await this.bookingForParticipant(bookingId, userId);
    const conversation = await this.ensureConversation(booking);
    const limit = Number(input.limit ?? '50');
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new BadRequestException('Message page size must be between 1 and 100.');
    let before: Date | undefined;
    if (input.before) {
      before = new Date(input.before);
      if (!Number.isFinite(before.getTime())) throw new BadRequestException('Message cursor must be a valid ISO date-time.');
    }
    const rows = await this.prisma.conversationMessage.findMany({
      where: { conversationId: conversation.id, ...(before ? { createdAt: { lt: before } } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: { sender: { select: { displayName: true } } }
    });
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit).reverse();
    return {
      conversationId: conversation.id,
      messages: page.map((row) => this.present(row)),
      hasMore,
      nextBefore: hasMore && page.length ? page[0].createdAt.toISOString() : null
    };
  }

  async sendMessage(bookingId: string, userId: string, input: SendConversationMessageDto) {
    const booking = await this.bookingForParticipant(bookingId, userId);
    if (booking.status === 'CANCELLED') throw new ConflictException('Messages cannot be sent in a cancelled booking.');
    const body = String(input.body ?? '').trim();
    if (!body) throw new BadRequestException('Message text cannot be empty.');
    const conversation = await this.ensureConversation(booking);
    if (input.dedupeKey) {
      const existing = await this.prisma.conversationMessage.findFirst({
        where: { conversationId: conversation.id, dedupeKey: input.dedupeKey },
        include: { sender: { select: { displayName: true } } }
      });
      if (existing) {
        if (existing.senderUserId !== userId) throw new ConflictException('Message idempotency key is already used.');
        return { message: this.present(existing), duplicate: true };
      }
    }
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const message = await tx.conversationMessage.create({
          data: {
            conversationId: conversation.id,
            senderUserId: userId,
            bodyEncrypted: sealSensitiveText(body),
            dedupeKey: input.dedupeKey ?? null
          },
          include: { sender: { select: { displayName: true } } }
        });
        await tx.bookingConversation.update({
          where: { id: conversation.id },
          data: { lastMessageAt: message.createdAt }
        });
        return message;
      });
      const recipientId = booking.customerUserId === userId ? booking.workerUserId! : booking.customerUserId;
      const event = {
        conversationId: conversation.id,
        bookingId,
        messageId: created.id,
        senderUserId: userId,
        createdAt: created.createdAt.toISOString()
      };
      await this.redis.publishConversationMessage(bookingId, event).catch(() => false);
      await this.notifications.createInApp(
        recipientId,
        'BOOKING_MESSAGE_RECEIVED',
        { bookingId, conversationId: conversation.id, messageId: created.id },
        'booking-message:' + created.id + ':' + recipientId
      ).catch(() => undefined);
      return { message: this.present(created), duplicate: false };
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002' && input.dedupeKey) {
        const existing = await this.prisma.conversationMessage.findFirst({
          where: { conversationId: conversation.id, dedupeKey: input.dedupeKey },
          include: { sender: { select: { displayName: true } } }
        });
        if (existing?.senderUserId === userId) return { message: this.present(existing), duplicate: true };
        throw new ConflictException('Message idempotency key is already used.');
      }
      throw error;
    }
  }

  async markRead(bookingId: string, userId: string) {
    const booking = await this.bookingForParticipant(bookingId, userId);
    const conversation = await this.ensureConversation(booking);
    await this.prisma.conversationMember.update({
      where: { conversationId_userId: { conversationId: conversation.id, userId } },
      data: { lastReadAt: new Date() }
    });
    return { conversationId: conversation.id, readAt: new Date() };
  }

  async subscribe(bookingId: string, userId: string, onMessage: (message: string) => void) {
    const booking = await this.bookingForParticipant(bookingId, userId);
    await this.ensureConversation(booking);
    try {
      return await this.redis.subscribeConversationMessages(bookingId, onMessage);
    } catch {
      throw new ServiceUnavailableException('Realtime chat is temporarily unavailable. Refresh message history to retrieve stored messages.');
    }
  }
}
