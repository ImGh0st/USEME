import { Body, Controller, Get, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { Roles } from '../common/http/roles.decorator.js';
import { RolesGuard } from '../common/http/roles.guard.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { AddWorkerSkillDto, UpdateWorkerProfileDto, WorkerAvailabilityDto } from './workers.dto.js';
import { WorkersService } from './workers.service.js';

@Controller('workers/me')
@UseGuards(SessionGuard, RolesGuard)
@Roles('worker')
export class WorkersController {
  constructor(private readonly workers: WorkersService) {}

  @Get('skills')
  async skills(@CurrentUser() user: AuthenticatedUser) {
    return { skills: await this.workers.listMySkills(user.userId) };
  }

  @Post('skills')
  async addSkill(@CurrentUser() user: AuthenticatedUser, @Body() body: AddWorkerSkillDto) {
    return { skill: await this.workers.addSkill(user.userId, body) };
  }

  @Patch('availability')
  async availability(@CurrentUser() user: AuthenticatedUser, @Body() body: WorkerAvailabilityDto) {
    return { profile: await this.workers.updateAvailability(user.userId, body) };
  }
}


// Existing Expo profile route, isolated from the canonical /workers/me endpoints.
@Controller()
@UseGuards(SessionGuard, RolesGuard)
@Roles('worker')
export class MobileWorkerProfileController {
  constructor(private readonly workers: WorkersService) {}

  @Put('worker/profile')
  async updateProfile(@CurrentUser() user: AuthenticatedUser, @Body() body: UpdateWorkerProfileDto) {
    return { profile: await this.workers.updateProfile(user.userId, body) };
  }
}
