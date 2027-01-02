import { Controller, Get } from '@nestjs/common';
import { CatalogService } from './catalog.service.js';

@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('marketplace/categories')
  async marketplaceCategories() {
    return { categories: await this.catalog.marketplaceCategories() };
  }

  @Get('services/categories')
  async categories() {
    return { categories: await this.catalog.categories() };
  }

  // Compatibility alias for the existing web/PWA client.
  @Get('categories')
  async legacyCategories() {
    return { categories: await this.catalog.categories() };
  }
}
