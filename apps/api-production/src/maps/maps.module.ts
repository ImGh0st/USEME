import { Module } from '@nestjs/common';
import { MapsController } from './maps.controller.js';
import { GoogleMapsRoutesService } from './google-maps-routes.service.js';

@Module({
  controllers: [MapsController],
  providers: [
    {
      provide: GoogleMapsRoutesService,
      useFactory: () => new GoogleMapsRoutesService(globalThis.fetch)
    }
  ]
})
export class MapsModule {}
