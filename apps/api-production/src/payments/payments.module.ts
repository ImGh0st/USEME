import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { BookingPaymentsController, PaymentWebhooksController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { RazorpayGateway } from './razorpay.gateway.js';

@Module({
  imports: [PrismaModule],
  controllers: [BookingPaymentsController, PaymentWebhooksController],
  providers: [
    PaymentsService,
    { provide: RazorpayGateway, useFactory: () => new RazorpayGateway() }
  ]
})
export class PaymentsModule {}
