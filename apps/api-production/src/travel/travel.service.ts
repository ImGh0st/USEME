import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { openSensitiveText, sealSensitiveText } from '../security/sensitive-encryption.js';
import {
  ConfirmExternalBookingDto, CreateTravelRequestDto, CreateTravelSupportCaseDto,
  RegisterTravelAgencyDto, SelectTravelOfferDto, SubmitTravelOfferDto,
  UpdateTravelPartnerDto, UpdateTravelSupportCaseDto, VerifyTravelAgencyDto
} from './travel.dto.js';

const MODES = ['TRAIN', 'BUS', 'FLIGHT'];
const SUPPORT_TYPES = ['CHANGE', 'CANCELLATION', 'REFUND', 'TICKET_CORRECTION', 'OTHER'];
const PARTNER_STATUSES = ['PARTNER_REQUIRED', 'PENDING_REVIEW', 'ACTIVE', 'SUSPENDED'];
const AGENCY_STATUSES = ['PENDING_REVIEW', 'VERIFIED', 'REJECTED', 'SUSPENDED'];

function clean(value: unknown, label: string, max: number, required = false): string {
  const result = String(value ?? '').trim();
  if (required && !result) throw new BadRequestException(label + ' is required.');
  if (result.length > max) throw new BadRequestException(label + ' is too long.');
  return result;
}

function dateOnly(value: string, label: string): Date {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(String(value ?? ''))) throw new BadRequestException(label + ' must use YYYY-MM-DD.');
  const parsed = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException(label + ' is invalid.');
  }
  return parsed;
}

function dateLabel(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function auditJson(value: Record<string, unknown>): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

@Injectable()
export class TravelService {
  constructor(private readonly prisma: PrismaService) {}

  async listPartners() {
    return this.prisma.travelPartner.findMany({
      orderBy: [{ travelMode: 'asc' }, { name: 'asc' }],
      select: { code: true, name: true, travelMode: true, integrationMode: true, status: true, lastCheckedAt: true, statusNote: true }
    });
  }

  private async auditUser(actorId: string, aggregateType: string, aggregateId: string, eventType: string, metadata: Record<string, unknown> = {}) {
    await this.prisma.universalAuditEvent.create({
      data: { actorId, aggregateType, aggregateId, eventType, eventJson: auditJson(metadata) }
    });
  }

  private async auditAdmin(actorId: string, action: string, resourceType: string, resourceId: string, metadata: Record<string, unknown> = {}) {
    await this.prisma.adminAuditLog.create({
      data: { actorUserId: actorId, action, resourceType, resourceId, metadata: auditJson(metadata) }
    });
  }

  private formatOffer(row: {
    id: string; travelRequestId: string; partnerCode: string; summary: string; farePaise: bigint;
    taxesPaise: bigint; serviceFeePaise: bigint; totalPaise: bigint; currency: string;
    availabilityCheckedAt: Date; validUntil: Date; cancellationSummary: string; status: string;
    bookingReferenceMasked: string | null; createdAt: Date;
  }, partnerName: string) {
    return {
      id: row.id, requestId: row.travelRequestId, partnerCode: row.partnerCode, partnerName,
      summary: row.summary, farePaise: row.farePaise.toString(), taxesPaise: row.taxesPaise.toString(),
      serviceFeePaise: row.serviceFeePaise.toString(), totalPaise: row.totalPaise.toString(),
      currency: row.currency, availabilityCheckedAt: row.availabilityCheckedAt,
      validUntil: row.validUntil, cancellationSummary: row.cancellationSummary,
      status: row.status, bookingReferenceMasked: row.bookingReferenceMasked, createdAt: row.createdAt
    };
  }

  private async formatRequest(row: {
    id: string; requesterUserId: string; travelMode: string; origin: string; destination: string;
    departureDate: Date; returnDate: Date | null; adults: number; children: number; notes: string;
    status: string; selectedOfferId: string | null; createdAt: Date; updatedAt: Date;
  }, includeDetails: boolean) {
    const output: Record<string, unknown> = {
      id: row.id, requesterUserId: row.requesterUserId, travelMode: row.travelMode,
      origin: openSensitiveText(row.origin), destination: openSensitiveText(row.destination),
      departureDate: dateLabel(row.departureDate), returnDate: dateLabel(row.returnDate),
      adults: row.adults, children: row.children, status: row.status,
      selectedOfferId: row.selectedOfferId, createdAt: row.createdAt, updatedAt: row.updatedAt
    };
    if (includeDetails) {
      output.notes = openSensitiveText(row.notes);
      const offers = await this.prisma.travelOffer.findMany({
        where: { travelRequestId: row.id }, orderBy: [{ totalPaise: 'asc' }, { createdAt: 'asc' }]
      });
      const partners = await this.prisma.travelPartner.findMany({
        where: { code: { in: [...new Set(offers.map((offer) => offer.partnerCode))] } },
        select: { code: true, name: true }
      });
      const names = new Map(partners.map((item) => [item.code, item.name]));
      output.offers = offers.map((offer) => this.formatOffer(offer, names.get(offer.partnerCode) ?? 'Travel provider'));
      const cases = await this.prisma.travelSupportCase.findMany({
        where: { travelRequestId: row.id, requesterUserId: row.requesterUserId },
        orderBy: { createdAt: 'desc' }
      });
      output.supportCases = cases.map((item) => ({
        id: item.id, caseType: item.caseType, description: openSensitiveText(item.description),
        status: item.status, resolutionNote: item.resolutionNote,
        createdAt: item.createdAt, updatedAt: item.updatedAt
      }));
    }
    return output;
  }

  async createRequest(userId: string, input: CreateTravelRequestDto) {
    const travelMode = String(input.travelMode ?? '').toUpperCase();
    if (!MODES.includes(travelMode)) throw new BadRequestException('Choose train, bus or flight.');
    const origin = clean(input.origin, 'Origin', 120, true);
    const destination = clean(input.destination, 'Destination', 120, true);
    if (origin.toLowerCase() === destination.toLowerCase()) throw new BadRequestException('Origin and destination must be different.');
    const departureDate = dateOnly(input.departureDate, 'Departure date');
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    if (departureDate.getTime() < today.getTime()) throw new BadRequestException('Departure date cannot be in the past.');
    const returnDate = input.returnDate ? dateOnly(input.returnDate, 'Return date') : null;
    if (returnDate && returnDate.getTime() < departureDate.getTime()) throw new BadRequestException('Return date cannot be before departure.');
    const adults = input.adults ?? 1;
    const children = input.children ?? 0;
    if (!Number.isInteger(adults) || adults < 1 || adults > 9 || !Number.isInteger(children) || children < 0 || children > 8 || adults + children > 9) {
      throw new BadRequestException('Passenger count must be between 1 and 9.');
    }
    const notes = clean(input.notes ?? '', 'Travel notes', 800);
    if (input.shareWithVerifiedAgencies !== true) {
      throw new BadRequestException('Explicit consent is required before travel details are shared with verified agencies.');
    }
    const row = await this.prisma.travelRequest.create({
      data: {
        requesterUserId: userId, travelMode, origin: sealSensitiveText(origin), destination: sealSensitiveText(destination),
        departureDate, returnDate, adults, children, notes: sealSensitiveText(notes),
        shareWithVerifiedAgencies: true, status: 'OPEN'
      }
    });
    await this.auditUser(userId, 'TRAVEL_REQUEST', row.id, 'TRAVEL_REQUEST_CREATED', { travelMode });
    return this.formatRequest(row, true);
  }

  async listForUser(userId: string) {
    const rows = await this.prisma.travelRequest.findMany({
      where: { requesterUserId: userId }, orderBy: { createdAt: 'desc' }, take: 50
    });
    return Promise.all(rows.map((row) => this.formatRequest(row, false)));
  }

  async getRequestForUser(id: string, userId: string) {
    const row = await this.prisma.travelRequest.findFirst({ where: { id, requesterUserId: userId } });
    if (!row) throw new NotFoundException('Travel request not found.');
    return this.formatRequest(row, true);
  }

  async registerAgency(userId: string, input: RegisterTravelAgencyDto) {
    const agencyName = clean(input.agencyName, 'Agency name', 140, true);
    const registrationType = clean(input.registrationType, 'Registration type', 80, true);
    const licenseReference = clean(input.licenseReference, 'License or accreditation reference', 100, true);
    const agency = await this.prisma.travelAgency.upsert({
      where: { userId },
      create: {
        userId, agencyName, registrationType, licenseReference: sealSensitiveText(licenseReference),
        verificationStatus: 'PENDING_REVIEW'
      },
      update: {
        agencyName, registrationType, licenseReference: sealSensitiveText(licenseReference),
        verificationStatus: 'PENDING_REVIEW', verificationNote: ''
      },
      select: { id: true, agencyName: true, registrationType: true, verificationStatus: true, createdAt: true }
    });
    await this.auditUser(userId, 'TRAVEL_AGENCY', agency.id, 'TRAVEL_AGENCY_REGISTERED', { registrationType });
    return agency;
  }

  private async requireVerifiedAgency(userId: string) {
    const agency = await this.prisma.travelAgency.findUnique({ where: { userId } });
    if (!agency || agency.verificationStatus !== 'VERIFIED') throw new ForbiddenException('A verified travel-agent profile is required.');
    return agency;
  }

  async listAgentRequests(userId: string) {
    await this.requireVerifiedAgency(userId);
    const rows = await this.prisma.travelRequest.findMany({
      where: { shareWithVerifiedAgencies: true, status: { in: ['OPEN', 'QUOTES_AVAILABLE'] } },
      orderBy: { departureDate: 'asc' }, take: 100
    });
    return Promise.all(rows.map((row) => this.formatRequest(row, false)));
  }

  async submitOffer(userId: string, requestId: string, input: SubmitTravelOfferDto) {
    const agency = await this.requireVerifiedAgency(userId);
    const request = await this.prisma.travelRequest.findUnique({ where: { id: requestId } });
    if (!request || request.shareWithVerifiedAgencies !== true || !['OPEN', 'QUOTES_AVAILABLE'].includes(request.status)) {
      throw new ConflictException('This travel request is not accepting offers.');
    }
    const partnerCode = clean(input.partnerCode, 'Booking partner', 60, true).toUpperCase();
    const partner = await this.prisma.travelPartner.findUnique({ where: { code: partnerCode } });
    if (!partner || partner.travelMode !== request.travelMode || partner.status !== 'ACTIVE') {
      throw new ConflictException('This booking partner has not completed USEME onboarding and authorization.');
    }
    const summary = clean(input.summary, 'Itinerary summary', 1000, true);
    const fare = input.farePaise;
    const taxes = input.taxesPaise ?? 0;
    const fee = input.serviceFeePaise ?? 0;
    for (const [label, value] of [['Fare', fare], ['Taxes', taxes], ['Service fee', fee]] as const) {
      if (!Number.isSafeInteger(value) || value < 0 || value > 10000000000) throw new BadRequestException(label + ' is invalid.');
    }
    if (fare <= 0) throw new BadRequestException('Fare must be greater than zero.');
    const checked = new Date(input.availabilityCheckedAt);
    const expiry = new Date(input.validUntil);
    if (!Number.isFinite(checked.getTime()) || checked.getTime() > Date.now() + 60000) {
      throw new BadRequestException('A valid availability-check time is required.');
    }
    if (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now() || expiry.getTime() > Date.now() + 86400000) {
      throw new BadRequestException('Offer expiry must be within the next 24 hours.');
    }
    const cancellationSummary = clean(input.cancellationSummary, 'Cancellation and refund conditions', 1000, true);
    const total = fare + taxes + fee;
    if (!Number.isSafeInteger(total) || total > 10000000000) throw new BadRequestException('Offer total is invalid.');

    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.travelOffer.create({
          data: {
            travelRequestId: requestId, agencyId: agency.id, partnerCode, summary,
            farePaise: BigInt(fare), taxesPaise: BigInt(taxes), serviceFeePaise: BigInt(fee),
            totalPaise: BigInt(total), currency: 'INR', availabilityCheckedAt: checked,
            validUntil: expiry, cancellationSummary, status: 'OFFERED'
          }
        });
        const changed = await tx.travelRequest.updateMany({
          where: { id: requestId, status: { in: ['OPEN', 'QUOTES_AVAILABLE'] }, selectedOfferId: null },
          data: { status: 'QUOTES_AVAILABLE' }
        });
        if (changed.count !== 1) throw new ConflictException('This travel request stopped accepting offers.');
        await tx.universalAuditEvent.create({
          data: {
            aggregateType: 'TRAVEL_REQUEST', aggregateId: requestId, actorId: userId,
            eventType: 'TRAVEL_OFFER_SUBMITTED', eventJson: { partnerCode } as Prisma.InputJsonValue
          }
        });
        return this.formatOffer(created, partner.name);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error: unknown) {
      if (error instanceof ConflictException) throw error;
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034') {
        throw new ConflictException('Travel request changed concurrently. Refresh and retry.');
      }
      throw error;
    }
  }

  async selectOffer(userId: string, requestId: string, input: SelectTravelOfferDto) {
    try {
      await this.prisma.$transaction(async (tx) => {
        const request = await tx.travelRequest.findFirst({ where: { id: requestId, requesterUserId: userId } });
        if (!request) throw new NotFoundException('Travel request not found.');
        if (!['OPEN', 'QUOTES_AVAILABLE'].includes(request.status) || request.selectedOfferId) {
          throw new ConflictException('This request is no longer accepting offer selections.');
        }
        const offer = await tx.travelOffer.findFirst({ where: { id: input.offerId, travelRequestId: requestId, status: 'OFFERED' } });
        if (!offer) throw new NotFoundException('Travel offer is not available.');
        if (offer.validUntil.getTime() <= Date.now()) throw new ConflictException('This fare quote has expired. Ask the agent to recheck availability.');
        const changed = await tx.travelRequest.updateMany({
          where: { id: requestId, requesterUserId: userId, status: { in: ['OPEN', 'QUOTES_AVAILABLE'] }, selectedOfferId: null },
          data: { selectedOfferId: offer.id, status: 'BOOKING_IN_PROGRESS' }
        });
        if (changed.count !== 1) throw new ConflictException('Another offer was selected concurrently.');
        const selected = await tx.travelOffer.updateMany({ where: { id: offer.id, status: 'OFFERED' }, data: { status: 'SELECTED' } });
        if (selected.count !== 1) throw new ConflictException('Travel offer is no longer available.');
        await tx.travelOffer.updateMany({ where: { travelRequestId: requestId, id: { not: offer.id }, status: 'OFFERED' }, data: { status: 'NOT_SELECTED' } });
        await tx.universalAuditEvent.create({
          data: { aggregateType: 'TRAVEL_REQUEST', aggregateId: requestId, actorId: userId, eventType: 'TRAVEL_OFFER_SELECTED', eventJson: { offerId: offer.id } }
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error: unknown) {
      if (error instanceof ConflictException || error instanceof NotFoundException) throw error;
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034') {
        throw new ConflictException('Travel request changed while the offer was being selected.');
      }
      throw error;
    }
    return this.getRequestForUser(requestId, userId);
  }

  async confirmExternalBooking(userId: string, requestId: string, input: ConfirmExternalBookingDto) {
    const agency = await this.requireVerifiedAgency(userId);
    const request = await this.prisma.travelRequest.findUnique({ where: { id: requestId } });
    if (!request || !request.selectedOfferId) throw new ConflictException('No offer has been selected for this request.');
    const offer = await this.prisma.travelOffer.findFirst({
      where: { id: request.selectedOfferId, agencyId: agency.id, status: 'SELECTED' }
    });
    if (!offer) throw new ForbiddenException('This booking is not assigned to your agency.');
    const reference = clean(input.bookingReference, 'Provider booking reference', 100, true);
    const masked = reference.length > 5 ? reference.slice(0, 2) + '•••' + reference.slice(-3) : '•••••';
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.travelOffer.updateMany({
        where: { id: offer.id, agencyId: agency.id, status: 'SELECTED' },
        data: { status: 'AGENT_REPORTED', bookingReferenceMasked: masked }
      });
      if (changed.count !== 1) throw new ConflictException('This offer has already been reported or changed.');
      await tx.travelRequest.update({ where: { id: requestId }, data: { status: 'BOOKING_REPORTED' } });
      await tx.universalAuditEvent.create({
        data: { aggregateType: 'TRAVEL_REQUEST', aggregateId: requestId, actorId: userId, eventType: 'EXTERNAL_BOOKING_REPORTED', eventJson: { bookingReferenceMasked: masked } }
      });
    });
    return {
      requestId, status: 'BOOKING_REPORTED', bookingReferenceMasked: masked,
      providerVerified: false,
      message: 'The agency reported that it booked through an external partner. USEME has not independently validated ticket issuance; check the official provider confirmation.'
    };
  }

  async openSupportCase(userId: string, requestId: string, input: CreateTravelSupportCaseDto) {
    if (!SUPPORT_TYPES.includes(input.caseType)) throw new BadRequestException('Choose a valid travel support case type.');
    const description = clean(input.description, 'Case details', 1000, true);
    return this.prisma.$transaction(async (tx) => {
      const request = await tx.travelRequest.findFirst({ where: { id: requestId, requesterUserId: userId } });
      if (!request) throw new NotFoundException('Travel request not found.');
      const created = await tx.travelSupportCase.create({
        data: {
          travelRequestId: requestId, requesterUserId: userId,
          caseType: input.caseType, description: sealSensitiveText(description), status: 'OPEN'
        }
      });
      const nextStatus = ['CANCELLATION', 'REFUND'].includes(input.caseType) ? 'REFUND_SUPPORT' : request.status;
      if (nextStatus !== request.status) {
        await tx.travelRequest.update({ where: { id: requestId }, data: { status: nextStatus } });
      }
      await tx.universalAuditEvent.create({
        data: { aggregateType: 'TRAVEL_REQUEST', aggregateId: requestId, actorId: userId, eventType: 'TRAVEL_SUPPORT_CASE_OPENED', eventJson: { caseType: input.caseType } }
      });
      return {
        id: created.id, requestId, caseType: created.caseType, status: created.status,
        message: 'Travel support case opened. Ticket cancellation/refund is not submitted to the provider until an authorized agent processes it.'
      };
    });
  }

  async adminListSupportCases() {
    const rows = await this.prisma.travelSupportCase.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(rows.map((row) => row.requesterUserId))] } },
      select: { id: true, displayName: true }
    });
    const names = new Map(users.map((item) => [item.id, item.displayName]));
    return rows.map((row) => ({
      id: row.id, travelRequestId: row.travelRequestId, requesterUserId: row.requesterUserId,
      requesterName: names.get(row.requesterUserId) ?? 'USEME user', caseType: row.caseType,
      description: openSensitiveText(row.description), status: row.status,
      resolutionNote: row.resolutionNote, createdAt: row.createdAt
    }));
  }

  async adminUpdateSupportCase(adminId: string, id: string, input: UpdateTravelSupportCaseDto) {
    const current = await this.prisma.travelSupportCase.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Travel support case not found.');
    const note = clean(input.resolutionNote ?? '', 'Resolution note', 1200);
    const updated = await this.prisma.travelSupportCase.update({
      where: { id }, data: { status: input.status, resolutionNote: note }
    });
    await this.auditAdmin(adminId, 'TRAVEL_SUPPORT_CASE_UPDATED', 'travel_support_case', id, { status: input.status });
    return { id, status: updated.status };
  }

  async adminListAgencies() {
    const rows = await this.prisma.travelAgency.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
    return rows.map((row) => ({
      id: row.id, userId: row.userId, agencyName: row.agencyName,
      registrationType: row.registrationType, licenseReference: openSensitiveText(row.licenseReference),
      verificationStatus: row.verificationStatus, verificationNote: row.verificationNote, createdAt: row.createdAt
    }));
  }

  async adminVerifyAgency(adminId: string, id: string, input: VerifyTravelAgencyDto) {
    if (!AGENCY_STATUSES.includes(input.status)) throw new BadRequestException('Invalid travel agency status.');
    const note = clean(input.verificationNote ?? '', 'Verification decision note', 1000);
    if (input.status !== 'PENDING_REVIEW' && note.length < 12) throw new BadRequestException('A meaningful verification decision note is required.');
    const result = await this.prisma.travelAgency.updateMany({
      where: { id }, data: { verificationStatus: input.status, verificationNote: note }
    });
    if (result.count !== 1) throw new NotFoundException('Travel agency not found.');
    await this.auditAdmin(adminId, 'TRAVEL_AGENCY_STATUS_UPDATED', 'travel_agency', id, { status: input.status });
    return { id, verificationStatus: input.status, verificationNote: note };
  }

  async adminUpdatePartner(adminId: string, codeInput: string, input: UpdateTravelPartnerDto) {
    const code = clean(codeInput, 'Partner code', 60, true).toUpperCase();
    if (!PARTNER_STATUSES.includes(input.status)) throw new BadRequestException('Invalid travel partner status.');
    const note = clean(input.statusNote ?? '', 'Partner review note', 500);
    if (input.status === 'ACTIVE' && (input.authorizationConfirmed !== true || note.length < 12)) {
      throw new ConflictException('Activation requires explicit authority confirmation and a meaningful contract/credential review note.');
    }
    const result = await this.prisma.travelPartner.updateMany({
      where: { code }, data: { status: input.status, statusNote: note, lastCheckedAt: new Date() }
    });
    if (result.count !== 1) throw new NotFoundException('Travel partner not found.');
    await this.auditAdmin(adminId, 'TRAVEL_PARTNER_STATUS_UPDATED', 'travel_partner', code, { status: input.status, statusNoteLength: note.length });
    return { code, status: input.status, statusNote: note };
  }
}
