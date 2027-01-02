import { Module } from '@nestjs/common';
import { SessionGuard } from '../common/http/session.guard.js';
import { AccountsController } from './accounts.controller.js';
import { AccountsService } from './accounts.service.js';

@Module({
  controllers: [AccountsController],
  providers: [AccountsService, SessionGuard],
  exports: [AccountsService]
})
export class AccountsModule {}
