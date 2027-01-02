import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

function createAdapter(): PrismaPg {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error('DATABASE_URL is required by the PostgreSQL API.');
  if (!/^postgres(?:ql)?:\/\//i.test(connectionString)) {
    throw new Error('The production API requires PostgreSQL. SQLite is supported only by the legacy development API.');
  }
  return new PrismaPg({ connectionString });
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({ adapter: createAdapter() });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  async readiness(): Promise<boolean> {
    await this.$queryRaw`SELECT 1`;
    return true;
  }
}
