import { Module } from '@nestjs/common';
import { SessionGuard } from '../common/http/session.guard.js';
import { AttachmentsController } from './attachments.controller.js';
import { AttachmentsService } from './attachments.service.js';

@Module({
  controllers: [AttachmentsController],
  providers: [AttachmentsService, SessionGuard],
  exports: [AttachmentsService]
})
export class AttachmentsModule {}
