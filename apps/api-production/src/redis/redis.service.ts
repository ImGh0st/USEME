import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createClient, RedisClientType } from 'redis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: RedisClientType;
  private ready = false;

  constructor() {
    const url = process.env.REDIS_URL?.trim();
    if (!url) throw new Error('REDIS_URL is required by the production API.');
    this.client = createClient({ url });
    this.client.on('error', (error) => this.logger.error(`Redis connection error: ${error.message}`));
    this.client.on('ready', () => { this.ready = true; });
    this.client.on('end', () => { this.ready = false; });
  }

  async onModuleInit(): Promise<void> {
    await this.client.connect();
    this.ready = true;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client.isOpen) await this.client.quit();
    this.ready = false;
  }

  isReady(): boolean {
    return this.ready && this.client.isReady;
  }

  async incrementWindow(key: string, ttlSeconds: number): Promise<number> {
    if (!this.isReady()) throw new Error('Redis is not ready; request rate limiting cannot be bypassed.');
    const script = [
      'local current = redis.call("INCR", KEYS[1])',
      'if current == 1 then redis.call("EXPIRE", KEYS[1], ARGV[1]) end',
      'return current'
    ].join('\n');
    const value = await this.client.eval(script, {
      keys: [key],
      arguments: [String(ttlSeconds)]
    });
    return Number(value);
  }

  async publishUserNotification(userId: string, event: Record<string, unknown>): Promise<boolean> {
    if (!this.isReady()) return false;
    const channel = 'useme:user-notifications:' + userId;
    await this.client.publish(channel, JSON.stringify(event));
    return true;
  }

  async subscribeUserNotifications(userId: string, onMessage: (message: string) => void): Promise<() => Promise<void>> {
    if (!this.isReady()) throw new Error('Redis is not ready; realtime notifications cannot be streamed.');
    const channel = 'useme:user-notifications:' + userId;
    const subscriber = this.client.duplicate();
    subscriber.on('error', (error) => this.logger.error('Redis notification subscriber error: ' + error.message));
    await subscriber.connect();
    try {
      await subscriber.subscribe(channel, onMessage);
    } catch (error) {
      if (subscriber.isOpen) await subscriber.quit().catch(() => undefined);
      throw error;
    }
    return async () => {
      if (!subscriber.isOpen) return;
      await subscriber.unsubscribe(channel).catch(() => undefined);
      await subscriber.quit().catch(() => undefined);
    };
  }
  async publishConversationMessage(bookingId: string, event: Record<string, unknown>): Promise<boolean> {
    if (!this.isReady()) return false;
    await this.client.publish('useme:booking-conversation:' + bookingId, JSON.stringify(event));
    return true;
  }

  async subscribeConversationMessages(bookingId: string, onMessage: (message: string) => void): Promise<() => Promise<void>> {
    if (!this.isReady()) throw new Error('Redis is not ready; realtime conversation streaming cannot be enabled.');
    const channel = 'useme:booking-conversation:' + bookingId;
    const subscriber = this.client.duplicate();
    subscriber.on('error', (error) => this.logger.error('Redis conversation subscriber error: ' + error.message));
    await subscriber.connect();
    try {
      await subscriber.subscribe(channel, onMessage);
    } catch (error) {
      if (subscriber.isOpen) await subscriber.quit().catch(() => undefined);
      throw error;
    }
    return async () => {
      if (!subscriber.isOpen) return;
      await subscriber.unsubscribe(channel).catch(() => undefined);
      await subscriber.quit().catch(() => undefined);
    };
  }

  async ping(): Promise<boolean> {
    if (!this.isReady()) return false;
    return (await this.client.ping()) === 'PONG';
  }
}
