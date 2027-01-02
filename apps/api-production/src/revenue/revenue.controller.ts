import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { Roles } from '../common/http/roles.decorator.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { UpdateRevenueRuleDto } from './revenue.dto.js';
import { RevenueService } from './revenue.service.js';

@Controller('revenue')
export class RevenueController {
  constructor(private readonly revenue: RevenueService) {}

  @Get('rules')
  async publicRules() {
    return { rules: await this.revenue.listPublic() };
  }

  @Get('admin/rules')
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('admin')
  async adminRules() {
    return { rules: await this.revenue.listAdmin() };
  }

  @Patch('admin/rules/:division')
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('admin')
  async updateRule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('division') division: string,
    @Body() body: UpdateRevenueRuleDto
  ) {
    return { rule: await this.revenue.update(user.userId, division, body) };
  }
}
