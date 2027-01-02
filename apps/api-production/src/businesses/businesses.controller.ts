import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { Roles } from '../common/http/roles.decorator.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { CreateBusinessDto, UpdateBusinessDto } from './businesses.dto.js';
import { BusinessesService } from './businesses.service.js';

@Controller('businesses')
@UseGuards(SessionGuard, RolesGuard)
@Roles('business')
export class BusinessesController {
  constructor(private readonly businesses: BusinessesService) {}

  @Get()
  async list(@CurrentUser() user: AuthenticatedUser) {
    return { businesses: await this.businesses.listForUser(user.userId) };
  }

  @Post()
  async create(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateBusinessDto) {
    return this.businesses.create(user.userId, body);
  }

  @Get(':id')
  async detail(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return { business: await this.businesses.detail(user.userId, id) };
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdateBusinessDto
  ) {
    return { business: await this.businesses.update(user.userId, id, body) };
  }
}
