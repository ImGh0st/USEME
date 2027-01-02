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

  async ping(): Promise<boolean> {
    if (!this.isReady()) return false;
    return (await this.client.ping()) === 'PONG';
  }
}
