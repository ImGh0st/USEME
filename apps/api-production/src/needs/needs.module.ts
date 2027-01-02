import { Module } from '@nestjs/common';
import { NeedsController } from './needs.controller.js';
import { MiddlemanshipController } from './middlemanship.controller.js';
import { NeedsService } from './needs.service.js';
import { MiddlemanshipService } from './middlemanship.service.js';

@Module({
  controllers: [NeedsController, MiddlemanshipController],
  providers: [NeedsService, MiddlemanshipService]
})
export class NeedsModule {}
