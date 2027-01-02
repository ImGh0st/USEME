import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { ComputeRouteDto } from './maps.dto.js';
import { GoogleMapsRoutesService } from './google-maps-routes.service.js';

@Controller('maps')
@UseGuards(SessionGuard)
export class MapsController {
  constructor(private readonly routes: GoogleMapsRoutesService) {}

  @Get('capabilities')
  capabilities(@CurrentUser() _user: AuthenticatedUser) {
    return this.routes.capabilities();
  }

  @Post('routes/compute')
  compute(@CurrentUser() _user: AuthenticatedUser, @Body() body: ComputeRouteDto) {
    return this.routes.computeRoute(body);
  }
}
