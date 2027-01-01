import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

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
      const parent = item.parentId ? byId.get(item.parentId) : null;
      if (parent) parent.children.push(item);
      else roots.push(item);
    }
    return roots;
  }
}
