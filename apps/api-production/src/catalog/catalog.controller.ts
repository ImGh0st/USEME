import { Controller, Get } from '@nestjs/common';
import { CatalogService } from './catalog.service.js';

@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('services/categories')
  async categories() {
    return { categories: await this.catalog.categories() };
  }

  // Compatibility alias for the existing web/PWA client.
  @Get('categories')
  async legacyCategories() {
    return { categories: await this.catalog.categories() };
  }

  // Field-name compatibility for the current Expo marketplace client.
  @Get('marketplace/categories')
  async mobileCategories() {
    const flatten = (items: any[]): any[] => items.flatMap((item) => {
      const { children = [], ...category } = item;
      return [
        { ...category, availabilityStatus: category.launchStatus },
        ...flatten(children)
      ];
    });
    return { categories: flatten(await this.catalog.categories() as any[]) };
  }
}
