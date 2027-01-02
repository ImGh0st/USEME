import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
  ServiceUnavailableException, UnauthorizedException
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { RazorpayGateway } from './razorpay.gateway.js';
import { CreateRazorpayOrderDto } from './payments.dto.js';

const MAX_SAFE_MINOR_UNITS = BigInt(Number.MAX_SAFE_INTEGER);

type RazorpayWebhookEvent = {
  event?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: unknown;
        order_id?: unknown;
        amount?: unknown;
        currency?: unknown;
      };
    };
  };
};

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly razorpay: RazorpayGateway
  ) {}

  async createRazorpayOrder(userId: string, bookingId: string, input: CreateRazorpayOrderDto) {
    if (!this.razorpay.isOrderCreationConfigured()) {
      throw new ServiceUnavailableException('Online payments are not enabled. Razorpay credentials and merchant activation are required.');
    }

    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true, customerUserId: true, workerUserId: true, status: true,
        agreedAmountMinor: true, currency: true
      }
    });
    if (!booking || booking.customerUserId !== userId) throw new NotFoundException('Booking not found.');
    if (!booking.workerUserId || !booking.agreedAmountMinor || booking.agreedAmountMinor <= 0n) {
      throw new ConflictException('A worker must be assigned and a final approved amount must exist before payment.');
    }
    if (booking.status === 'CANCELLED') throw new ConflictException('Cancelled bookings cannot be paid.');
    if (booking.currency !== 'INR') {
      throw new BadRequestException('This Razorpay integration currently supports INR bookings only. No currency conversion is performed.');
    }
    const captured = await this.prisma.payment.aggregate({
      where: { bookingId: booking.id, provider: 'RAZORPAY', status: 'CAPTURED' },
      _sum: { amountMinor: true }
    });
    const capturedMinor = captured._sum.amountMinor ?? 0n;
    const amountDueMinor = booking.agreedAmountMinor - capturedMinor;
    if (amountDueMinor <= 0n) {
      throw new ConflictException('The approved booking amount is already fully paid.');
    }
    if (amountDueMinor > MAX_SAFE_MINOR_UNITS) {
      throw new BadRequestException('The remaining payment amount exceeds the provider safe-integer limit.');
    }

    const existing = await this.prisma.payment.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) {
      if (existing.bookingId !== booking.id || existing.payerUserId !== userId
        || existing.amountMinor !== amountDueMinor || existing.currency !== booking.currency
        || existing.provider !== 'RAZORPAY') {
        throw new ConflictException('The idempotency key was already used for a different payment request.');
      }
      if (existing.status === 'AUTHORIZED') {
        throw new ConflictException('Checkout signature is verified. Wait for the provider capture webhook before retrying.');
      }
      if (existing.providerOrderId && ['ORDER_CREATED', 'CAPTURED'].includes(existing.status)) {
        return this.presentOrder(existing.id, existing.providerOrderId, existing.amountMinor, existing.currency, existing.status);
      }
      throw new ConflictException('This payment request is already being processed or failed. Use a new idempotency key after checking the booking payment status.');
    }

    const activePayment = await this.prisma.payment.findFirst({
      where: { bookingId: booking.id, status: { in: ['ORDER_CREATING', 'ORDER_CREATED', 'AUTHORIZED'] } }
    });
    if (activePayment) {
      if (activePayment.status === 'ORDER_CREATED' && activePayment.providerOrderId) {
        return this.presentOrder(activePayment.id, activePayment.providerOrderId, activePayment.amountMinor, activePayment.currency, activePayment.status);
      }
      if (activePayment.status === 'AUTHORIZED') {
        throw new ConflictException('Checkout signature is verified. Wait for the provider capture webhook before retrying.');
      }
      throw new ConflictException('A payment order is already being created. Refresh payment status before retrying.');
    }

    let payment;
    try {
      payment = await this.prisma.payment.create({
        data: {
          bookingId: booking.id,
          payerUserId: userId,
          provider: 'RAZORPAY',
          amountMinor: amountDueMinor,
          currency: booking.currency,
          status: 'ORDER_CREATING',
          idempotencyKey: input.idempotencyKey
        }
      });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        throw new ConflictException('A payment order is already being created for this booking. Refresh payment status before retrying.');
      }
      throw error;
    }

    try {
      const order = await this.razorpay.createOrder({
        amount: Number(amountDueMinor),
        currency: 'INR',
        receipt: payment.id,
        notes: { useme_payment_id: payment.id, useme_booking_id: booking.id }
      });
      const saved = await this.prisma.payment.update({
        where: { id: payment.id },
        data: { providerOrderId: order.id, status: 'ORDER_CREATED' }
      });
      return this.presentOrder(saved.id, order.id, saved.amountMinor, saved.currency);
    } catch {
      await this.prisma.payment.updateMany({
        where: { id: payment.id, status: 'ORDER_CREATING' },
        data: { status: 'ORDER_FAILED' }
      }).catch(() => undefined);
      throw new ServiceUnavailableException('Razorpay order creation could not be completed. No payment was confirmed. Check the booking before retrying.');
    }
  }

  private presentOrder(id: string, orderId: string, amountMinor: bigint, currency: string, status = 'ORDER_CREATED') {
    return {
      paymentId: id,
      orderId,
      keyId: this.razorpay.publicKeyId(),
      amountMinor: amountMinor.toString(),
      amount: Number(amountMinor),
      currency,
      status,
      provider: 'RAZORPAY'
    };
  }

  async verifyRazorpayCheckout(userId: string, bookingId: string, input: { paymentId: string; signature: string }) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: { id: true, customerUserId: true }
    });
    if (!booking || booking.customerUserId !== userId) throw new NotFoundException('Booking not found.');

    const payment = await this.prisma.payment.findFirst({
      where: {
        bookingId,
        payerUserId: userId,
        provider: 'RAZORPAY',
        status: { in: ['ORDER_CREATED', 'AUTHORIZED', 'CAPTURED'] }
      },
      orderBy: { createdAt: 'desc' }
    });
    if (!payment || !payment.providerOrderId) throw new NotFoundException('A matching Razorpay order was not found.');
    if (!this.razorpay.verifyCheckoutSignature(payment.providerOrderId, input.paymentId, input.signature)) {
      throw new UnauthorizedException('Razorpay checkout signature is invalid.');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const current = await tx.payment.findUnique({ where: { id: payment.id } });
      if (!current || current.providerOrderId !== payment.providerOrderId
        || !['ORDER_CREATED', 'AUTHORIZED', 'CAPTURED'].includes(current.status)) {
        throw new ConflictException('The payment order is no longer available for checkout verification.');
      }
      if (current.providerPaymentId && current.providerPaymentId !== input.paymentId) {
        throw new ConflictException('A different provider payment is already associated with this order.');
      }
      const nextStatus = current.status === 'ORDER_CREATED' ? 'AUTHORIZED' : current.status;
      const updated = await tx.payment.update({
        where: { id: current.id },
        data: {
          providerPaymentId: input.paymentId,
          checkoutVerifiedAt: current.checkoutVerifiedAt ?? new Date(),
          status: nextStatus
        }
      });
      return { status: updated.status, verifiedAt: updated.checkoutVerifiedAt };
    });

    return {
      verified: true,
      paymentId: payment.id,
      providerPaymentId: input.paymentId,
      status: result.status,
      captured: result.status === 'CAPTURED',
      verifiedAt: result.verifiedAt
    };
  }

  async listBookingPayments(userId: string, bookingId: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: { id: true, customerUserId: true, workerUserId: true }
    });
    if (!booking || (booking.customerUserId !== userId && booking.workerUserId !== userId)) {
      throw new NotFoundException('Booking not found.');
    }
    const payments = await this.prisma.payment.findMany({
      where: { bookingId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, amountMinor: true, currency: true, status: true, provider: true, createdAt: true, updatedAt: true }
    });
    return {
      payments: payments.map((item) => ({
        id: item.id,
        amountMinor: item.amountMinor.toString(),
        currency: item.currency,
        status: item.status,
        provider: item.provider,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt
      }))
    };
  }

  async handleRazorpayWebhook(rawBody: Buffer, signature: string | undefined) {
    if (!this.razorpay.isWebhookConfigured()) {
      throw new ServiceUnavailableException('Razorpay webhook verification is not configured.');
    }
    if (!this.razorpay.verifyWebhookSignature(rawBody, signature)) {
      throw new UnauthorizedException('Razorpay webhook signature is invalid.');
    }

    let event: RazorpayWebhookEvent;
    try {
      event = JSON.parse(rawBody.toString('utf8')) as RazorpayWebhookEvent;
    } catch {
      throw new BadRequestException('Razorpay webhook body is not valid JSON.');
    }

    // A failed attempt does not close a Razorpay order. Checkout can retry the same order;
    // only a verified capture is terminal. Do not create a second payable order on payment.failed.
    if (event.event === 'payment.failed') return { received: true, ignored: true, retrySameOrder: true };
    if (event.event !== 'payment.captured') return { received: true, ignored: true };

    const entity = event.payload?.payment?.entity;
    const orderId = typeof entity?.order_id === 'string' ? entity.order_id : '';
    const providerPaymentId = typeof entity?.id === 'string' ? entity.id : '';
    const amount = typeof entity?.amount === 'number' ? entity.amount : Number.NaN;
    const currency = typeof entity?.currency === 'string' ? entity.currency : '';
    if (!orderId || !providerPaymentId || !Number.isSafeInteger(amount) || amount <= 0 || currency !== 'INR') {
      throw new BadRequestException('Razorpay payment event is missing required order, payment or amount fields.');
    }

    const payment = await this.prisma.payment.findFirst({
      where: { provider: 'RAZORPAY', providerOrderId: orderId }
    });
    if (!payment) return { received: true, matched: false };
    if (payment.amountMinor !== BigInt(amount) || payment.currency !== currency) {
      throw new ConflictException('Razorpay webhook amount or currency does not match the stored payment order.');
    }

    const nextStatus = event.event === 'payment.captured' ? 'CAPTURED' : 'FAILED';
    const result = await this.prisma.$transaction(async (tx) => {
      const current = await tx.payment.findUnique({ where: { id: payment.id } });
      if (!current) return { updated: false, status: 'MISSING' };
      if (current.status === 'CAPTURED') return { updated: false, status: 'CAPTURED' };
      if (current.status === 'FAILED' && nextStatus === 'FAILED') return { updated: false, status: 'FAILED' };
      if (current.providerPaymentId && current.providerPaymentId !== providerPaymentId) {
        throw new ConflictException('Razorpay captured payment does not match the checkout-verified payment.');
      }
      if (!['ORDER_CREATED', 'AUTHORIZED'].includes(current.status)) return { updated: false, status: current.status };

      await tx.payment.update({
        where: { id: current.id },
        data: {
          status: nextStatus,
          providerPaymentId,
          webhookVerifiedAt: new Date()
        }
      });
      await tx.bookingEvent.create({
        data: {
          bookingId: current.bookingId,
          actorUserId: null,
          eventType: nextStatus === 'CAPTURED' ? 'PAYMENT_CAPTURED' : 'PAYMENT_FAILED',
          note: nextStatus === 'CAPTURED' ? 'Payment provider confirmed capture.' : 'Payment provider reported a failed attempt.',
          metadata: {
            provider: 'RAZORPAY',
            paymentId: current.id,
            providerPaymentId,
            amountMinor: current.amountMinor.toString(),
            currency: current.currency
          }
        }
      });
      return { updated: true, status: nextStatus };
    });

    return { received: true, matched: true, updated: result.updated, status: result.status };
  }
}
