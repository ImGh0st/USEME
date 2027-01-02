import { Body, Controller, Get, Ip, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { Roles } from '../common/http/roles.decorator.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { ReviewContentRightsReportDto, SubmitContentRightsReportDto } from './content-rights.dto.js';
import { ContentRightsService } from './content-rights.service.js';

@Controller('content-rights')
export class ContentRightsController {
  constructor(private readonly contentRights: ContentRightsService) {}

  @Post('reports')
  async submit(@Body() body: SubmitContentRightsReportDto, @Ip() ip: string) {
    return { report: await this.contentRights.submit(body, ip ?? 'unknown') };
  }

  @Get('reports/:referenceCode')
  async status(@Param('referenceCode') referenceCode: string) {
    return { report: await this.contentRights.publicStatus(referenceCode) };
  }
}

@Controller('admin/content-rights')
@UseGuards(SessionGuard, RolesGuard)
@Roles('admin')
export class AdminContentRightsController {
  constructor(private readonly contentRights: ContentRightsService) {}

  @Get('reports')
  async reports() { return { reports: await this.contentRights.adminListReports() }; }

  @Patch('reports/:id')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: ReviewContentRightsReportDto
  ) {
    return { report: await this.contentRights.adminUpdateReport(user.userId, id, body) };
  }
}
