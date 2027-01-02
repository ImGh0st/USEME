import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { Roles } from '../common/http/roles.decorator.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { CreateCategoryInterestDto } from './catalog.dto.js';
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

  @Post('marketplace/category-interest')
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('customer')
  async createInterest(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateCategoryInterestDto) {
    return { interest: await this.catalog.createCategoryInterest(user.userId, body) };
  }

  // Compatibility alias for the existing web/PWA client.
  @Get('categories')
  async legacyCategories() {
    return { categories: await this.catalog.categories() };
  }
}
