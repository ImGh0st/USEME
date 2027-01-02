import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { Roles } from '../common/http/roles.decorator.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import {
  CancelPoolTripDto, CreatePoolTripDto, CreatePoolVehicleDto, JoinPoolTripDto,
  RespondPoolJoinRequestDto, ReviewPoolVehicleDocumentDto, SubmitPoolVehicleDocumentDto,
  UpdatePoolMarketRuleDto
} from './pooling.dto.js';
import { PoolingService } from './pooling.service.js';

@Controller('pool')
export class PoolController {
  constructor(private readonly pooling: PoolingService) {}

  @Get('rules')
  async rules(@Query('region') region = 'IN-AP') {
    return this.pooling.listRules(region);
  }

  @Get('trips')
  async search(
    @Query('origin') origin = '',
    @Query('destination') destination = '',
    @Query('date') date = '',
    @Query('kind') kind = '',
    @Query('region') region = 'IN-AP'
  ) {
    return { trips: await this.pooling.listTrips({ origin, destination, date, kind, regionCode: region }) };
  }

  @Post('vehicles')
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('worker')
  async createVehicle(@CurrentUser() user: AuthenticatedUser, @Body() body: CreatePoolVehicleDto) {
    return { vehicle: await this.pooling.createVehicle(user.userId, body) };
  }

  @Get('vehicles/me')
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('worker')
  async myVehicles(@CurrentUser() user: AuthenticatedUser) {
    return { vehicles: await this.pooling.listMyVehicles(user.userId) };
  }

  @Post('vehicles/:id/documents')
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('worker')
  async submitDocument(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: SubmitPoolVehicleDocumentDto
  ) {
    return { document: await this.pooling.submitVehicleDocument(user.userId, id, body) };
  }

  @Post('trips')
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('worker')
  async createTrip(@CurrentUser() user: AuthenticatedUser, @Body() body: CreatePoolTripDto) {
    return { trip: await this.pooling.createTrip(user.userId, body) };
  }

  @Get('trips/me')
  @UseGuards(SessionGuard)
  async myTrips(@CurrentUser() user: AuthenticatedUser) {
    return this.pooling.listMine(user.userId);
  }

  @Get('trips/:id')
  @UseGuards(SessionGuard)
  async trip(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return { trip: await this.pooling.getTrip(id, user.userId) };
  }

  @Post('trips/:id/requests')
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('customer')
  async requestJoin(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: JoinPoolTripDto
  ) {
    return { request: await this.pooling.requestJoin(user.userId, id, body) };
  }

  @Post('trips/:id/requests/:requestId/respond')
  @HttpCode(200)
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('worker')
  async respond(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Body() body: RespondPoolJoinRequestDto
  ) {
    return { trip: await this.pooling.respond(user.userId, id, requestId, body) };
  }

  @Post('trips/:id/cancel')
  @HttpCode(200)
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('worker')
  async cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: CancelPoolTripDto
  ) {
    return { trip: await this.pooling.cancel(user.userId, id, body) };
  }
}

@Controller('admin/pool')
@UseGuards(SessionGuard, RolesGuard)
@Roles('admin')
export class AdminPoolController {
  constructor(private readonly pooling: PoolingService) {}

  @Get('rules')
  async rules() { return { rules: await this.pooling.adminListRules() }; }

  @Patch('rules/:region/:kind/:vehicleClass')
  async updateRule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('region') region: string,
    @Param('kind') kind: string,
    @Param('vehicleClass') vehicleClass: string,
    @Body() body: UpdatePoolMarketRuleDto
  ) {
    return { rule: await this.pooling.adminUpdateRule(user.userId, region, kind, vehicleClass, body) };
  }

  @Get('vehicles')
  async vehicles() { return { vehicles: await this.pooling.adminListVehicles() }; }

  @Get('vehicles/:id/documents')
  async documents(@Param('id', new ParseUUIDPipe()) id: string) {
    return { documents: await this.pooling.adminListDocuments(id) };
  }

  @Patch('vehicles/:vehicleId/documents/:documentId')
  async reviewDocument(
    @CurrentUser() user: AuthenticatedUser,
    @Param('vehicleId', new ParseUUIDPipe()) vehicleId: string,
    @Param('documentId', new ParseUUIDPipe()) documentId: string,
    @Body() body: ReviewPoolVehicleDocumentDto
  ) {
    return { document: await this.pooling.adminReviewVehicleDocument(user.userId, vehicleId, documentId, body) };
  }
}
