import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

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
