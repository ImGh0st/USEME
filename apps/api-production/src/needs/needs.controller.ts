import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { AuthenticatedUser, CurrentUser } from '../common/http/current-user.decorator.js';
import { Roles } from '../common/http/roles.decorator.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { CreateNeedDto } from './needs.dto.js';
import { NeedsService } from './needs.service.js';
import { MiddlemanshipService } from './middlemanship.service.js';

@Controller('needs')
@UseGuards(SessionGuard, RolesGuard)
export class NeedsController {
  constructor(
    private readonly needs: NeedsService,
    private readonly middlemanship: MiddlemanshipService
  ) {}

  @Post()
  @Roles('customer')
  async create(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateNeedDto) {
    return { need: await this.needs.create(user.userId, body) };
  }

  @Get()
  @Roles('customer')
  async list(@CurrentUser() user: AuthenticatedUser) {
    return { needs: await this.needs.listForCustomer(user.userId) };
  }

  @Get(':id')
  @Roles('customer', 'admin')
  async detail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string
  ) {
    return {
      need: await this.needs.getById(user.userId, id, user.roles.includes('admin'))
    };
  }

  @Post(':id/cases')
  @Roles('customer')
  async createMiddlemanshipCase(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string
  ) {
    return { case: await this.middlemanship.createCase(user.userId, id) };
  }
}
