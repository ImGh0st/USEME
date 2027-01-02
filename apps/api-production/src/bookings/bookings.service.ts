import {
  BadRequestException, ConflictException, ForbiddenException,
  Injectable, NotFoundException
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { BookingTransitionDto, CreateBookingDto, CreateQuoteDto } from './bookings.dto.js';

const REQUEST_STATES = ['REQUESTED', 'MATCHING', 'OFFERS_RECEIVED'];
const CANCELABLE_STATES = [
  'REQUESTED', 'MATCHING', 'OFFERS_RECEIVED', 'CONFIRMED',
  'EN_ROUTE', 'ARRIVED', 'INSPECTION', 'AWAITING_APPROVAL', 'IN_PROGRESS'
];
const TRANSITIONS: Record<string, string[]> = {
  CONFIRMED: ['EN_ROUTE'],
  EN_ROUTE: ['ARRIVED'],
  ARRIVED: ['INSPECTION', 'IN_PROGRESS'],
  INSPECTION: ['AWAITING_APPROVAL', 'IN_PROGRESS'],
  IN_PROGRESS: ['COMPLETED']
};

@Injectable()
export class BookingsService {
  constructor(private readonly prisma: PrismaService, private readonly notifications: NotificationsService) {}

  async create(customerUserId: string, input: CreateBookingDto) {
    const title = input.title.trim();
    const description = (input.description ?? '').trim();
    const serviceAddress = input.serviceAddress.trim();
    const category = await this.prisma.serviceCategory.findFirst({
      where: {
        id: input.categoryId,
        active: true,
        launchStatus: 'AVAILABLE',
        OR: [
          { parentId: null },
          { parent: { is: { active: true } } }
        ]
      },
      select: { id: true, name: true }
    });
    if (!category) throw new ConflictException('This category is not open for bookings. Review eligibility information or register interest.');

    const preferences = await this.prisma.regionalPreference.findUnique({ where: { userId: customerUserId } });
    const currency = preferences?.currency?.trim() || 'INR';
    const created = await this.prisma.booking.create({
      data: {
        customerUserId,
        categoryId: category.id,
        title,
        description,
        serviceAddress,
        urgency: input.urgency ?? 'NORMAL',
        status: 'REQUESTED',
        currency,
        events: {
          create: {
            actorUserId: customerUserId,
            eventType: 'BOOKING_CREATED',
            toStatus: 'REQUESTED',
            note: 'Customer created a service request.'
          }
        }
      },
      select: {
        id: true, title: true, description: true, status: true, urgency: true,
        currency: true, createdAt: true,
        category: { select: { id: true, slug: true, name: true } }
      }
    });
    await this.notifications.createInApp(customerUserId, 'BOOKING_CREATED', {
      bookingId: created.id, title: created.title, categoryName: created.category.name, status: created.status
    }, 'booking-created:' + created.id).catch(() => undefined);
    return created;
  }

  async listForUser(userId: string) {
    const rows = await this.prisma.booking.findMany({
      where: {
        OR: [
          { customerUserId: userId },
          { workerUserId: userId },
          { offers: { some: { workerUserId: userId } } }
        ]
      },
      include: {
        category: { select: { id: true, slug: true, name: true } },
        customer: { select: { id: true, displayName: true } },
        worker: { select: { id: true, displayName: true } },
        offers: { where: { workerUserId: userId }, select: { id: true, status: true, amountMinor: true, currency: true } }
      },
      orderBy: { createdAt: 'desc' },
      take: 100
    });
    return rows.map((booking) => {
      const participant = booking.customerUserId === userId || booking.workerUserId === userId;
      return {
        id: booking.id,
        workerUserId: booking.workerUserId,
        customerUserId: participant ? booking.customerUserId : null,
        title: booking.title,
        description: booking.description,
        status: booking.status,
        urgency: booking.urgency,
        currency: booking.currency,
        createdAt: booking.createdAt,
        category: booking.category,
        categoryName: booking.category.name,
        relation: booking.customerUserId === userId ? 'CUSTOMER' : booking.workerUserId === userId ? 'WORKER' : 'QUOTED',
        serviceAddress: participant ? booking.serviceAddress : 'Exact location shared after provider assignment.',
        customerName: participant ? booking.customer.displayName : 'Customer',
        workerName: booking.worker?.displayName ?? null,
        relationship: booking.customerUserId === userId ? 'CUSTOMER' : booking.workerUserId === userId ? 'WORKER' : 'QUOTED',
        myOffers: booking.offers.map((offer) => ({
          id: offer.id, status: offer.status, amountMinor: offer.amountMinor.toString(), currency: offer.currency
        }))
      };
    });
  }

  async opportunities(workerUserId: string) {
    const profile = await this.prisma.workerProfile.findUnique({ where: { userId: workerUserId } });
    if (!profile) throw new NotFoundException('Worker profile not found.');
    if (profile.availability !== 'AVAILABLE') return { opportunities: [] };
    const skills = await this.prisma.workerSkill.findMany({
      where: { workerUserId },
      select: { categoryId: true }
    });
    const categoryIds = [...new Set(skills.map((item) => item.categoryId))];
    if (categoryIds.length === 0) return { opportunities: [] };
    const rows = await this.prisma.booking.findMany({
      where: {
        categoryId: { in: categoryIds },
        status: { in: REQUEST_STATES },
        customerUserId: { not: workerUserId }
      },
      include: {
        category: { select: { id: true, slug: true, name: true } },
        offers: { where: { workerUserId }, select: { id: true } },
        _count: { select: { offers: true } }
      },
      orderBy: { createdAt: 'asc' },
      take: 100
    });
    const urgencyPriority: Record<string, number> = { EMERGENCY: 0, HIGH: 1, NORMAL: 2, LOW: 3 };
    rows.sort((left, right) => (urgencyPriority[left.urgency] ?? 9) - (urgencyPriority[right.urgency] ?? 9) || left.createdAt.getTime() - right.createdAt.getTime());
    return {
      opportunities: rows.map((item) => ({
        id: item.id,
        title: item.title,
        description: item.description,
        urgency: item.urgency,
        status: item.status,
        currency: item.currency,
        createdAt: item.createdAt,
        category: item.category,
        categoryName: item.category.name,
        offerCount: item._count.offers,
        quoteAlreadySubmitted: item.offers.length > 0      }))
    };
  }

  async submitQuote(workerUserId: string, bookingId: string, input: CreateQuoteDto) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: { id: true, customerUserId: true, categoryId: true, currency: true, status: true }
    });
    if (!booking) throw new NotFoundException('Booking not found.');
    if (booking.customerUserId === workerUserId) throw new ForbiddenException('You cannot quote on your own request.');
    if (!REQUEST_STATES.includes(booking.status)) throw new ConflictException('This request is no longer accepting quotations.');
    if (input.currency !== undefined && input.currency !== booking.currency) {
      throw new BadRequestException('Quotation currency must match the booking currency.');
    }
    if (input.lineItems.some((item) => item.currency !== undefined && item.currency !== booking.currency)) {
      throw new BadRequestException('Every quotation line item must use the booking currency.');
    }
    if ((input.estimatedMinMinutes === undefined) !== (input.estimatedMaxMinutes === undefined)) {
      throw new BadRequestException('Provide both ends of the estimated time range, or leave both blank.');
    }
    if (input.estimatedMinMinutes !== undefined && input.estimatedMaxMinutes! < input.estimatedMinMinutes) {
      throw new BadRequestException('Maximum estimated time must be greater than or equal to the minimum.');
    }
    const [skill, workerProfile] = await Promise.all([
      this.prisma.workerSkill.findFirst({ where: { workerUserId, categoryId: booking.categoryId } }),
      this.prisma.workerProfile.findUnique({ where: { userId: workerUserId }, select: { availability: true } })
    ]);
    if (!skill) throw new ForbiddenException('Add this service to your worker profile before quoting.');
    if (!workerProfile || workerProfile.availability !== 'AVAILABLE') {
      throw new ForbiddenException('Set your worker availability to Available before submitting quotations.');
    }

    const total = input.lineItems.reduce((sum, item) => sum + item.amountMinor, 0);
    if (!Number.isSafeInteger(total) || total > 100000000) throw new BadRequestException('Quotation total exceeds the allowed limit.');
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const quote = await tx.bookingOffer.create({
          data: {
            bookingId,
            workerUserId,
            message: (input.message ?? '').trim(),
            amountMinor: BigInt(total),
            currency: booking.currency,
            estimatedMinutes: input.estimatedMinMinutes === input.estimatedMaxMinutes ? input.estimatedMinMinutes : null,
            estimatedMinMinutes: input.estimatedMinMinutes,
            estimatedMaxMinutes: input.estimatedMaxMinutes,
            status: 'PENDING',
            lineItems: {
              create: input.lineItems.map((item, index) => ({
                itemType: item.itemType,
                description: item.description.trim(),
                amountMinor: BigInt(item.amountMinor),
                sortOrder: index
              }))
            }
          },
          include: { lineItems: { orderBy: { sortOrder: 'asc' } } }
        });
        const changed = await tx.booking.updateMany({
          where: { id: bookingId, status: { in: REQUEST_STATES } },
          data: { status: 'OFFERS_RECEIVED' }
        });
        if (changed.count !== 1) throw new ConflictException('This request stopped accepting quotations. Refresh and try again.');
        await tx.bookingEvent.create({
          data: {
            bookingId,
            actorUserId: workerUserId,
            eventType: 'OFFER_SUBMITTED',
            fromStatus: booking.status,
            toStatus: 'OFFERS_RECEIVED',
            note: 'Worker submitted an itemised quotation.'
          }
        });
        return quote;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      await this.notifications.createInApp(booking.customerUserId, 'BOOKING_QUOTE_RECEIVED', {
        bookingId, offerId: created.id, amountMinor: created.amountMinor.toString(), currency: created.currency
      }, 'booking-offer:' + created.id + ':customer').catch(() => undefined);
      return this.presentQuote(created);
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        throw new ConflictException('You have already submitted a quotation for this request.');
      }
      throw error;
    }
  }

  private presentQuote(quote: {
    id: string; bookingId: string; amountMinor: bigint; currency: string; status: string;
    message: string; estimatedMinMinutes: number | null; estimatedMaxMinutes: number | null;
    createdAt: Date; lineItems: { id: string; itemType: string; description: string; amountMinor: bigint; sortOrder: number }[];
  }) {
    return {
      id: quote.id,
      bookingId: quote.bookingId,
      amountMinor: quote.amountMinor.toString(),
      currency: quote.currency,
      status: quote.status,
      message: quote.message,
      estimatedMinMinutes: quote.estimatedMinMinutes,
      estimatedMaxMinutes: quote.estimatedMaxMinutes,
      createdAt: quote.createdAt,
      lineItems: quote.lineItems.map((item) => ({
        id: item.id,
        itemType: item.itemType,
        description: item.description,
        amountMinor: item.amountMinor.toString(),
        currency: quote.currency,
        sortOrder: item.sortOrder
      }))
    };
  }

  async selectQuote(customerUserId: string, bookingId: string, offerId: string) {
    try {
      const selection = await this.prisma.$transaction(async (tx) => {
        const booking = await tx.booking.findUnique({
          where: { id: bookingId },
          select: { id: true, customerUserId: true, status: true, currency: true }
        });
        if (!booking) throw new NotFoundException('Booking not found.');
        if (booking.customerUserId !== customerUserId) throw new ForbiddenException('Only the customer who created this request can select a quotation.');
        if (!REQUEST_STATES.includes(booking.status)) throw new ConflictException('This request is no longer accepting quotations.');
        const offer = await tx.bookingOffer.findFirst({
          where: { id: offerId, bookingId, status: 'PENDING' },
          select: { id: true, workerUserId: true, amountMinor: true, currency: true }
        });
        if (!offer) throw new NotFoundException('Quotation not found or no longer available.');
        if (offer.currency !== booking.currency) throw new ConflictException('Quotation currency differs from the booking currency.');
        const updated = await tx.booking.updateMany({
          where: { id: bookingId, customerUserId, status: { in: REQUEST_STATES } },
          data: { workerUserId: offer.workerUserId, agreedAmountMinor: offer.amountMinor, status: 'CONFIRMED' }
        });
        if (updated.count !== 1) throw new ConflictException('Another quotation was selected or the request changed. Refresh and try again.');
        await tx.bookingOffer.updateMany({
          where: { bookingId, status: 'PENDING', id: { not: offerId } },
          data: { status: 'REJECTED' }
        });
        await tx.bookingOffer.update({ where: { id: offerId }, data: { status: 'SELECTED' } });
        await tx.bookingEvent.create({
          data: {
            bookingId,
            actorUserId: customerUserId,
            eventType: 'OFFER_ACCEPTED',
            fromStatus: booking.status,
            toStatus: 'CONFIRMED',
            note: 'Customer selected a quotation.'
          }
        });
        return { bookingId, workerUserId: offer.workerUserId, agreedAmountMinor: offer.amountMinor.toString(), currency: offer.currency, status: 'CONFIRMED' };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      await this.notifications.createInApp(selection.workerUserId, 'BOOKING_QUOTE_ACCEPTED', {
        bookingId, agreedAmountMinor: selection.agreedAmountMinor, currency: selection.currency
      }, 'booking-offer:' + offerId + ':accepted-worker').catch(() => undefined);
      return selection;
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && (error.code === 'P2034' || error.code === 'P2002')) {
        throw new ConflictException('This request changed while the quotation was being selected. Refresh and try again.');
      }
      throw error;
    }
  }

  async detail(userId: string, bookingId: string) {
    const item = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        category: { select: { id: true, slug: true, name: true } },
        customer: { select: { id: true, displayName: true } },
        worker: { select: { id: true, displayName: true } },
        offers: {
          include: {
            lineItems: { orderBy: { sortOrder: 'asc' } },
            worker: { select: { id: true, displayName: true } }
          },
          orderBy: { createdAt: 'asc' }
        },
        events: { orderBy: { createdAt: 'asc' } },
        changeRequests: { orderBy: { createdAt: 'asc' } },
        reviews: {
          include: { reviewer: { select: { id: true, displayName: true } } },
          orderBy: { createdAt: 'asc' }
        }
      }
    });
    if (!item) throw new NotFoundException('Booking not found.');
    const isCustomer = item.customerUserId === userId;
    const isWorker = item.workerUserId === userId;
    const myOffer = item.offers.find((offer) => offer.workerUserId === userId);
    if (!isCustomer && !isWorker && !myOffer) throw new NotFoundException('Booking not found.');

    return {
      id: item.id,
      workerUserId: item.workerUserId,
      customerUserId: isCustomer || isWorker ? item.customerUserId : null,
      relation: isCustomer ? 'CUSTOMER' : isWorker ? 'WORKER' : 'QUOTED',
      title: item.title,
      description: item.description,
      status: item.status,
      urgency: item.urgency,
      currency: item.currency,
      agreedAmountMinor: item.agreedAmountMinor?.toString() ?? null,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      category: item.category,
      categoryName: item.category.name,
      customerName: isCustomer || isWorker ? item.customer.displayName : 'Customer',
      workerName: item.worker?.displayName ?? null,
      customer: isCustomer || isWorker ? item.customer : { id: null, displayName: 'Customer' },
      worker: item.worker,
      serviceAddress: isCustomer || isWorker ? item.serviceAddress : 'Exact location shared after provider assignment.',
      offers: (isCustomer ? item.offers : item.offers.filter((offer) => offer.workerUserId === userId))
        .map((offer) => ({
          id: offer.id,
          worker: isCustomer || isWorker ? offer.worker : { id: null, displayName: 'Service provider' },
          workerName: isCustomer || isWorker ? offer.worker.displayName : 'Service provider',
          amountMinor: offer.amountMinor.toString(),
          currency: offer.currency,
          message: offer.message,
          estimatedMinMinutes: offer.estimatedMinMinutes,
          estimatedMaxMinutes: offer.estimatedMaxMinutes,
          status: offer.status,
          createdAt: offer.createdAt,
          lineItems: offer.lineItems.map((line) => ({
            itemType: line.itemType, description: line.description,
            amountMinor: line.amountMinor.toString(), sortOrder: line.sortOrder
          }))
        })),
      events: item.events.map((event) => ({
        eventType: event.eventType,
        fromStatus: event.fromStatus,
        toStatus: event.toStatus,
        note: isCustomer || isWorker ? event.note : '',
        createdAt: event.createdAt
      })),
      changeRequests: (isCustomer || isWorker ? item.changeRequests : []).map((request) => ({
        id: request.id,
        description: request.description,
        additionalAmountMinor: request.additionalAmountMinor.toString(),
        currency: item.currency,
        status: request.status,
        createdAt: request.createdAt
      })),
      reviews: (isCustomer || isWorker ? item.reviews : [])
        .filter((review) => review.moderationStatus === 'PUBLISHED')
        .map((review) => ({
          id: review.id,
          reviewerUserId: review.reviewerUserId,
          reviewerName: review.reviewer.displayName,
          overallRating: review.overallRating,
          comment: review.comment,
          createdAt: review.createdAt
        }))
    };
  }

  async transition(userId: string, bookingId: string, input: BookingTransitionDto) {
    try {
      const result = await this.prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        select: { id: true, customerUserId: true, workerUserId: true, status: true }
      });
      if (!booking) throw new NotFoundException('Booking not found.');
      const next = input.nextStatus;
      const cancellation = next === 'CANCELLED';
      if (cancellation) {
        if (!CANCELABLE_STATES.includes(booking.status)) throw new ConflictException('This booking can no longer be cancelled.');
        if (userId !== booking.customerUserId && userId !== booking.workerUserId) {
          throw new ForbiddenException('Only booking participants can cancel this request.');
        }
      } else {
        if (userId !== booking.workerUserId) throw new ForbiddenException('Only the assigned worker can update job progress.');
        if (!TRANSITIONS[booking.status]?.includes(next)) {
          throw new ConflictException(`Transition from ${booking.status} to ${next} is not allowed.`);
        }
      }
      const changed = await tx.booking.updateMany({
        where: { id: bookingId, status: booking.status },
        data: { status: next }
      });
      if (changed.count !== 1) throw new ConflictException('Booking changed concurrently. Refresh and try again.');
      const event = await tx.bookingEvent.create({
        data: {
          bookingId,
          actorUserId: userId,
          eventType: cancellation ? 'BOOKING_CANCELLED' : 'STATUS_CHANGED',
          fromStatus: booking.status,
          toStatus: next,
          note: (input.note ?? '').trim()
        },
        select: { id: true }
      });
      return {
        bookingId, previousStatus: booking.status, status: next,
        customerUserId: booking.customerUserId, workerUserId: booking.workerUserId,
        actorUserId: userId, eventId: event.id
      };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      const recipientId = result.status === 'CANCELLED'
        ? (result.actorUserId === result.customerUserId ? result.workerUserId : result.customerUserId)
        : result.customerUserId;
      if (recipientId && recipientId !== result.actorUserId) {
        await this.notifications.createInApp(
          recipientId,
          result.status === 'CANCELLED' ? 'BOOKING_CANCELLED' : 'BOOKING_STATUS_CHANGED',
          { bookingId, previousStatus: result.previousStatus, status: result.status },
          'booking-event:' + result.eventId + ':' + recipientId
        ).catch(() => undefined);
      }
      return { bookingId, previousStatus: result.previousStatus, status: result.status };
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034') {
        throw new ConflictException('The booking changed concurrently. Refresh and try again.');
      }
      throw error;
    }
  }
}
