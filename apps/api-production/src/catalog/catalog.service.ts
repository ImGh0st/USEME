import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async createCategoryInterest(userId: string, input: { categoryId: string; note?: string }) {
    const category = await this.prisma.serviceCategory.findFirst({
      where: {
        id: input.categoryId,
        active: true,
        OR: [
          { parentId: null },
          { parent: { is: { active: true } } }
        ]
      },
      select: { id: true, slug: true, name: true, launchStatus: true }
    });
    if (!category) throw new BadRequestException('Select an available catalogue service.');
    if (category.launchStatus === 'AVAILABLE') {
      throw new ConflictException('This service is available for booking. Select it from the service catalogue instead.');
    }
    if (category.launchStatus === 'CATEGORY') {
      throw new BadRequestException('Select a specific service within this division.');
    }

    const note = String(input.note ?? '').trim().slice(0, 500);
    return this.prisma.$transaction(async (tx) => {
      const interest = await tx.categoryInterestRequest.upsert({
        where: { userId_categoryId: { userId, categoryId: category.id } },
        create: { userId, categoryId: category.id, note, status: 'OPEN' },
        update: { note, status: 'OPEN' },
        select: { id: true, categoryId: true, status: true, createdAt: true }
      });
      await tx.universalAuditEvent.create({
        data: {
          aggregateType: 'SERVICE_CATALOG',
          aggregateId: category.id,
          actorId: userId,
          eventType: 'CATEGORY_INTEREST_REGISTERED',
          eventJson: {
            categorySlug: category.slug,
            launchStatus: category.launchStatus,
            interestId: interest.id
          }
        }
      });
      return { ...interest, categoryName: category.name };
    });
  }

  async marketplaceCategories() {
    const rows = await this.prisma.serviceCategory.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }]
    });
    const activeIds = new Set(rows.map((item) => item.id));
    return rows
      .filter((item) => item.parentId === null || activeIds.has(item.parentId))
      .map((item) => ({
        id: item.id, slug: item.slug, name: item.name, description: item.description, icon: item.icon,
        parentId: item.parentId, availabilityStatus: item.launchStatus, eligibilityNote: item.eligibilityNote
      }));
  }

  async categories() {
    const rows = await this.prisma.serviceCategory.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }]
    });
    const byId = new Map<string, Record<string, unknown> & { id: string; parentId: string | null; children: unknown[] }>();
    for (const item of rows) {
      byId.set(item.id, {
        id: item.id,
        slug: item.slug,
        name: item.name,
        description: item.description,
        icon: item.icon,
        parentId: item.parentId,
        active: item.active,
        sortOrder: item.sortOrder,
        launchStatus: item.launchStatus,
        eligibilityNote: item.eligibilityNote,
        searchKeywords: item.searchKeywords,
        children: []
      });
    }
    const roots: unknown[] = [];
    for (const item of byId.values()) {
      if (item.parentId === null) {
        roots.push(item);
        continue;
      }
      const parent = byId.get(item.parentId);
      // Never promote an active child to the root when its parent is inactive.
      if (parent) parent.children.push(item);
    }
    return roots;
  }
}
