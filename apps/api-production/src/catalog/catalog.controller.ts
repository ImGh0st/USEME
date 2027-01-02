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
    const mapAvailability = (items: any[]): any[] => items.map((item) => ({
      ...item,
      availabilityStatus: item.launchStatus,
      children: mapAvailability(item.children ?? [])
    }));
    return { categories: mapAvailability(await this.catalog.categories() as any[]) };
  }
}
