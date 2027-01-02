import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateNeedDto } from './needs.dto.js';
import { classifyNeed } from './need-classifier.js';

@Injectable()
export class NeedsService {
  constructor(private readonly prisma: PrismaService) {}

  private present(row: {
    id: string; reference: string; customerUserId: string; description: string; category: string;
    matchedCategories: Prisma.JsonValue; location: Prisma.JsonValue | null; budgetMinor: bigint | null;
    currency: string | null; urgency: string; status: string; originalLanguage: string | null;
    classificationMethod: string; requiresClarification: boolean; requiresHumanReview: boolean;
    metadata: Prisma.JsonValue; createdAt: Date; updatedAt: Date;
  }) {
    return {
      id: row.id, reference: row.reference, customerId: row.customerUserId,
      description: row.description, category: row.category, matchedCategories: row.matchedCategories,
      location: row.location, budgetMinor: row.budgetMinor?.toString() ?? null, currency: row.currency,
      urgency: row.urgency, status: row.status, originalLanguage: row.originalLanguage,
      classificationMethod: row.classificationMethod, requiresClarification: row.requiresClarification,
      requiresHumanReview: row.requiresHumanReview, metadata: row.metadata,
      createdAt: row.createdAt, updatedAt: row.updatedAt
    };
  }

  async create(customerUserId: string, input: CreateNeedDto) {
    if (input.budgetMinor !== undefined && !input.currency) {
      throw new BadRequestException('A currency code is required when a budget is provided.');
    }
    const classification = classifyNeed(input.description);
    const reference = `USEME-${randomReference()}`;
    const budgetMinor = input.budgetMinor === undefined ? null : BigInt(input.budgetMinor);
    const status = classification.requiresClarification ? 'CLARIFICATION_REQUIRED' : 'REQUESTED';
    const metadata = {
      classificationMethod: classification.classificationMethod,
      requiresHumanReview: true
    } satisfies Prisma.InputJsonValue;

    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.universalNeed.create({
        data: {
          reference, customerUserId, description: classification.originalDescription,
          category: classification.category,
          matchedCategories: classification.matchedCategories as Prisma.InputJsonValue,
          location: input.location as Prisma.InputJsonValue | undefined,
          budgetMinor, currency: input.currency ?? null, urgency: input.urgency ?? 'NORMAL',
          status, originalLanguage: input.originalLanguage ?? null,
          classificationMethod: classification.classificationMethod,
          requiresClarification: classification.requiresClarification,
          requiresHumanReview: true, metadata
        }
      });
      await tx.universalAuditEvent.create({
        data: {
          aggregateType: 'UNIVERSAL_NEED', aggregateId: row.id, actorId: customerUserId,
          eventType: 'NEED_CREATED',
          eventJson: { reference: row.reference, category: row.category, status: row.status }
        }
      });
      return row;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return this.present(created);
  }

  async listForCustomer(customerUserId: string, limit = 50) {
    const safeLimit = Number.isInteger(limit) ? Math.min(100, Math.max(1, limit)) : 50;
    const rows = await this.prisma.universalNeed.findMany({
      where: { customerUserId }, orderBy: { createdAt: 'desc' }, take: safeLimit
    });
    return rows.map((row) => this.present(row));
  }

  async getById(userId: string, needId: string, isAdmin: boolean) {
    const row = await this.prisma.universalNeed.findUnique({ where: { id: needId } });
    if (!row || (!isAdmin && row.customerUserId !== userId)) {
      throw new NotFoundException('Need not found.');
    }
    return this.present(row);
  }
}

function randomReference(): string {
  return randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase();
}
