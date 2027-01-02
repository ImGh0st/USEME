import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';

const TEMPLATES = new Set([
  'BOOKING_CREATED',
  'BOOKING_MESSAGE_RECEIVED',
  'BOOKING_QUOTE_RECEIVED',
  'BOOKING_QUOTE_ACCEPTED',
  'BOOKING_QUOTE_REJECTED',
  'BOOKING_STATUS_CHANGED',
  'BOOKING_CANCELLED'
]);
const SENSITIVE_KEYS = /phone|email|address|location|token|secret|password|document|evidence/i;

function safePayload(input: Record<string, unknown>): Prisma.InputJsonValue {
  const entries = Object.entries(input);
  if (entries.length > 12) throw new BadRequestException('Notification payload contains too many fields.');
  const output: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of entries) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key) || SENSITIVE_KEYS.test(key)) {
      throw new BadRequestException('Notification payload contains an unsupported field.');
    }
    if (value === null || typeof value === 'boolean') output[key] = value;
    else if (typeof value === 'string' && value.length <= 240) output[key] = value;
    else if (typeof value === 'number' && Number.isFinite(value)) output[key] = value;
    else throw new BadRequestException('Notification payload values must be short scalar values.');
  }
  return output as Prisma.InputJsonValue;
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService, private readonly redis: RedisService) {}

  async createInApp(userId: string, templateInput: string, payload: Record<string, unknown>, dedupeKey: string) {
    const templateKey = String(templateInput ?? '').trim().toUpperCase();
    if (!TEMPLATES.has(templateKey)) throw new BadRequestException('Unsupported notification template.');
    const key = String(dedupeKey ?? '').trim();
    if (!key || key.length > 160) throw new BadRequestException('A bounded idempotency key is required.');
    const data = safePayload(payload);
    let row;
    try {
      row = await this.prisma.notification.create({
        data: {
          userId, channel: 'IN_APP', templateKey, payload: data,
          status: 'DELIVERED', sentAt: new Date(), dedupeKey: key
        }
      });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        const existing = await this.prisma.notification.findUnique({ where: { dedupeKey: key } });
        if (existing && existing.userId === userId) return this.present(existing);
      }
      throw error;
    }
    const event = { id: row.id, templateKey: row.templateKey, createdAt: row.scheduledAt.toISOString() };
    await this.redis.publishUserNotification(userId, event).catch(() => false);
    return this.present(row);
  }

  private present(row: {
    id: string; channel: string; templateKey: string; payload: Prisma.JsonValue;
    status: string; scheduledAt: Date; sentAt: Date | null; readAt: Date | null;
  }) {
    return {
      id: row.id, channel: row.channel, templateKey: row.templateKey,
      payload: row.payload, status: row.status, createdAt: row.scheduledAt,
      deliveredAt: row.sentAt, readAt: row.readAt
    };
  }

  async listMine(userId: string, unreadOnly = false, limitInput = '50') {
    const limit = Number(limitInput);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('Notification page size must be between 1 and 100.');
    }
    const rows = await this.prisma.notification.findMany({
      where: { userId, channel: 'IN_APP', ...(unreadOnly ? { readAt: null } : {}) },
      orderBy: [{ scheduledAt: 'desc' }, { id: 'desc' }],
      take: limit
    });
    return rows.map((row) => this.present(row));
  }

  unreadCount(userId: string) {
    return this.prisma.notification.count({
      where: { userId, channel: 'IN_APP', readAt: null, status: 'DELIVERED' }
    });
  }

  async markRead(userId: string, id: string) {
    const changed = await this.prisma.notification.updateMany({
      where: { id, userId, channel: 'IN_APP', readAt: null },
      data: { readAt: new Date() }
    });
    const row = await this.prisma.notification.findFirst({ where: { id, userId, channel: 'IN_APP' } });
    if (!row) throw new NotFoundException('Notification not found.');
    return { notification: this.present(row), changed: changed.count === 1 };
  }

  async markAllRead(userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { userId, channel: 'IN_APP', readAt: null, status: 'DELIVERED' },
      data: { readAt: new Date() }
    });
    return { updated: result.count, unreadCount: await this.unreadCount(userId) };
  }

  async subscribe(userId: string, onMessage: (message: string) => void) {
    try {
      return await this.redis.subscribeUserNotifications(userId, onMessage);
    } catch {
      throw new ServiceUnavailableException('Realtime notification streaming is temporarily unavailable. Refresh the inbox to retrieve stored notifications.');
    }
  }
}
