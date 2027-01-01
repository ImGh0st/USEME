import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { MeController } from './me.controller.js';
import { SessionGuard } from '../common/http/session.guard.js';

@Module({
  controllers: [AuthController, MeController],
  providers: [AuthService, SessionGuard],
  exports: [AuthService, SessionGuard]
})
export class AuthModule {}
