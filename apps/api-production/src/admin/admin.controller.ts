import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { Roles } from '../common/http/roles.decorator.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import {
  CreateCategoryDto,
  SetCategoryActiveDto,
  SetCategoryLaunchStatusDto,
  SetReviewStatusDto,
  UpdateCategoryInterestDto
} from './admin.dto.js';
import { AdminService } from './admin.service.js';

@Controller('admin')
@UseGuards(SessionGuard, RolesGuard)
@Roles('admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('overview')
  overview() {
    return this.admin.overview();
  }

  @Get('users')
  async users() {
    return { users: await this.admin.listUsers() };
  }

  @Get('bookings')
  async bookings() {
    return { bookings: await this.admin.listBookings() };
  }

  @Get('categories')
  async categories() {
    return { categories: await this.admin.listCategories() };
  }

  @Post('categories')
  async createCategory(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateCategoryDto) {
    return { category: await this.admin.createCategory(user.userId, body) };
  }

  @Patch('categories/:id')
  async setCategoryActive(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: SetCategoryActiveDto
  ) {
    return { category: await this.admin.setCategoryActive(user.userId, id, body.active) };
  }

  @Patch('categories/:id/launch-status')
  async setCategoryLaunchStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: SetCategoryLaunchStatusDto
  ) {
    return { category: await this.admin.setCategoryLaunchStatus(user.userId, id, body) };
  }

  @Get('category-interests')
  async categoryInterests() {
    return { interests: await this.admin.listCategoryInterests() };
  }

  @Patch('category-interests/:id')
  async updateCategoryInterest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdateCategoryInterestDto
  ) {
    return { interest: await this.admin.updateCategoryInterest(user.userId, id, body) };
  }

  @Get('reviews')
  async reviews() {
    return { reviews: await this.admin.listReviews() };
  }

  @Patch('reviews/:id')
  async setReviewStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: SetReviewStatusDto
  ) {
    return { review: await this.admin.setReviewStatus(user.userId, id, body.status) };
  }
}
