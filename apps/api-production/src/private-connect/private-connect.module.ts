import { Module } from '@nestjs/common';
import { SessionGuard } from '../common/http/session.guard.js';
import { PhoneVerificationController, PrivateConnectController } from './private-connect.controller.js';
import { PrivateConnectService } from './private-connect.service.js';

@Module({
  controllers: [PhoneVerificationController, PrivateConnectController],
  providers: [PrivateConnectService, SessionGuard],
  exports: [PrivateConnectService]
})
export class PrivateConnectModule {}
