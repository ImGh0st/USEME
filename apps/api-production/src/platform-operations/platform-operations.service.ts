import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { openSensitiveText, sealSensitiveText } from '../security/sensitive-encryption.js';
import {
  CreatePrivacyRequestDto, CreateSafetyIncidentDto, CreateSupportCaseDto,
  PartnerApplicationDto, PartnerReviewDto, PrivacyReviewDto, SafetyReviewDto,
  SetConsentDto, SupportMessageDto, SupportReviewDto,
  VerificationDecisionDto, VerificationRequestDto
} from './platform-operations.dto.js';

const PARTNER_TYPES = new Set(['TRAVEL_AGENT','INSURER','HEALTHCARE_PROVIDER','WORKSHOP','SUPPLIER','TRAINING_PROVIDER','RECRUITER','PROPERTY_AGENT','TELEPHONY_PROVIDER','OTHER']);
const PARTNER_DIVISIONS = new Set(['HOME_SERVICES','AUTOMOTIVE','DELIVERY','TRAVEL','POOL_PASSENGER','POOL_GOODS','INSURANCE','HEALTHCARE','TRAINING','RECRUITMENT','REAL_ESTATE','EVENTS','DAILY_NEEDS','OTHER']);
const VERIFY_TYPES = new Set(['IDENTITY','SKILL','PROFESSIONAL_LICENSE','BUSINESS_REGISTRATION','BANK_ACCOUNT','VEHICLE_DOCUMENT']);
const CONSENT_PURPOSES = new Set(['LOCATION_SHARING','MARKETING','AI_MEDIA_ANALYSIS','AI_ASSISTANCE','HEALTH_DATA_PROCESSING','PERSONALIZATION','ANALYTICS']);
const SUPPORT_STATUSES = new Set(['OPEN','IN_REVIEW','WAITING_FOR_USER','WAITING_FOR_PARTNER','RESOLVED','CLOSED']);
const SAFETY_STATUSES = new Set(['REPORTED','ACKNOWLEDGED','SAFETY_REVIEW','REFERRED_TO_EMERGENCY_SERVICES','FOLLOW_UP','CLOSED']);
const PRIVACY_STATUSES = new Set(['IN_REVIEW','ON_HOLD_LEGAL_RETENTION','APPROVED_FOR_ERASURE','FULFILLED','REJECTED']);

function clean(value: unknown, label: string, max: number, required = false): string {
  const result = String(value ?? '').trim();
  if (required && !result) throw new BadRequestException(`${label} is required.`);
  if (result.length > max) throw new BadRequestException(`${label} is too long.`);
  return result;
}

function auditJson(value: Record<string, unknown>): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

@Injectable()
export class PlatformOperationsService {
  constructor(private readonly prisma: PrismaService) {}

  private async auditUser(tx: Prisma.TransactionClient, actorId: string, aggregateType: string, aggregateId: string, eventType: string, metadata: Record<string, unknown> = {}): Promise<void> {
    await tx.universalAuditEvent.create({
      data: { aggregateType, aggregateId, actorId, eventType, eventJson: auditJson(metadata) }
    });
  }

  private async auditAdmin(tx: Prisma.TransactionClient, actorUserId: string, action: string, resourceType: string, resourceId: string, metadata: Record<string, unknown> = {}): Promise<void> {
    await tx.adminAuditLog.create({
      data: { actorUserId, action, resourceType, resourceId, metadata: auditJson(metadata) }
    });
  }

  private async canAccessBooking(userId: string, bookingId: string): Promise<boolean> {
    const booking = await this.prisma.booking.findFirst({
      where: { id: bookingId, OR: [{ customerUserId: userId }, { workerUserId: userId }] },
      select: { id: true }
    });
    return Boolean(booking);
  }

  private async getSupportCase(caseId: string, includeInternal: boolean) {
    const row = await this.prisma.supportCase.findUnique({ where: { id: caseId } });
    if (!row) throw new NotFoundException('Support case not found.');
    const [requester, messages] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: row.requesterUserId }, select: { displayName: true } }),
      this.prisma.supportCaseMessage.findMany({
        where: { caseId, ...(includeInternal ? {} : { isInternal: false }) },
        orderBy: { createdAt: 'asc' },
        take: 500
      })
    ]);
    const authors = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(messages.map((item) => item.authorUserId))] } },
      select: { id: true, displayName: true }
    });
    const authorNames = new Map(authors.map((item) => [item.id, item.displayName]));
    return {
      id: row.id,
      requesterUserId: row.requesterUserId,
      requesterName: requester?.displayName ?? 'USEME user',
      bookingId: row.bookingId,
      divisionCode: row.divisionCode,
      caseType: row.caseType,
      subject: row.subject,
      description: openSensitiveText(row.descriptionEncrypted),
      priority: row.priority,
      status: row.status,
      resolutionSummary: openSensitiveText(row.resolutionSummary),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      messages: messages.map((item) => ({
        id: item.id,
        authorUserId: item.authorUserId,
        authorName: authorNames.get(item.authorUserId) ?? 'USEME user',
        body: openSensitiveText(item.bodyEncrypted),
        internal: item.isInternal,
        createdAt: item.createdAt
      }))
    };
  }

  private async formatPartners(rows: Array<{
    id: string; applicantUserId: string; partnerType: string; displayName: string;
    registrationType: string; regionCode: string; description: string; status: string;
    authorizationConfirmed: boolean; reviewNote: string; createdAt: Date; updatedAt: Date;
  }>) {
    if (!rows.length) return [];
    const services = await this.prisma.platformPartnerService.findMany({
      where: { partnerId: { in: rows.map((row) => row.id) } },
      select: { partnerId: true, divisionCode: true }
    });
    const divisions = new Map<string, string[]>();
    for (const item of services) {
      const current = divisions.get(item.partnerId) ?? [];
      current.push(item.divisionCode);
      divisions.set(item.partnerId, current);
    }
    return rows.map((row) => ({
      ...row,
      divisions: divisions.get(row.id) ?? []
    }));
  }

  async applyPartner(userId: string, input: PartnerApplicationDto) {
    const partnerType = clean(input.partnerType, 'Partner type', 40, true).toUpperCase();
    const displayName = clean(input.displayName, 'Partner name', 140, true);
    const registrationType = clean(input.registrationType, 'Registration type', 80);
    const regionCode = clean(input.regionCode ?? 'IN', 'Region code', 12, true).toUpperCase();
    const description = clean(input.description, 'Description', 800);
    const divisions = [...new Set((input.divisions ?? []).map((value) => String(value).trim().toUpperCase()))];
    if (!PARTNER_TYPES.has(partnerType)) throw new BadRequestException('Choose a supported partner type.');
    if (!divisions.length || divisions.length > 8 || divisions.some((value) => !PARTNER_DIVISIONS.has(value))) {
      throw new BadRequestException('Choose one to eight supported marketplace divisions.');
    }
    const businessRole = await this.prisma.userRole.findUnique({
      where: { userId_role: { userId, role: 'business' } },
      select: { role: true }
    });
    if (!businessRole) throw new ForbiddenException('A business capability is required to apply as a platform partner.');

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.platformPartner.findUnique({ where: { applicantUserId: userId }, select: { id: true } });
        if (existing) throw new ConflictException('This account already has a partner application.');
        const partner = await tx.platformPartner.create({
          data: { applicantUserId: userId, partnerType, displayName, registrationType, regionCode, description },
          select: {
            id: true, applicantUserId: true, partnerType: true, displayName: true,
            registrationType: true, regionCode: true, description: true, status: true,
            authorizationConfirmed: true, reviewNote: true, createdAt: true, updatedAt: true
          }
        });
        await tx.platformPartnerService.createMany({
          data: divisions.map((divisionCode) => ({ partnerId: partner.id, divisionCode }))
        });
        await this.auditUser(tx, userId, 'PLATFORM_PARTNER', partner.id, 'PLATFORM_PARTNER_APPLIED', { partnerType, divisions });
        return { ...partner, divisions };
      }, { isolationLevel: 'Serializable' });
    } catch (error: unknown) {
      if (error instanceof ConflictException) throw error;
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        throw new ConflictException('This account already has a partner application.');
      }
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034') {
        throw new ConflictException('A partner application was created concurrently. Refresh and retry.');
      }
      throw error;
    }
  }

  async listMyPartners(userId: string) {
    return this.formatPartners(await this.prisma.platformPartner.findMany({
      where: { applicantUserId: userId }, orderBy: { createdAt: 'desc' }, take: 100
    }));
  }

  async adminListPartners() {
    return this.formatPartners(await this.prisma.platformPartner.findMany({
      take: 300, orderBy: [{ status: 'asc' }, { createdAt: 'desc' }]
    }));
  }

  async adminReviewPartner(adminId: string, partnerId: string, input: PartnerReviewDto) {
    const status = String(input.status ?? '').toUpperCase();
    const reviewNote = clean(input.reviewNote, 'Review note', 1000, true);
    const authorizationConfirmed = input.authorizationConfirmed === true;
    if (!['PENDING_REVIEW','VERIFIED','ACTIVE','REJECTED','SUSPENDED'].includes(status)) {
      throw new BadRequestException('Choose a valid partner status.');
    }
    if (reviewNote.length < 20) throw new BadRequestException('A review note of at least 20 characters is required.');
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.platformPartner.findUnique({ where: { id: partnerId } });
      if (!current) throw new NotFoundException('Partner application not found.');
      if (status === 'ACTIVE' && (current.status !== 'VERIFIED' || !authorizationConfirmed)) {
        throw new ConflictException('Partner must first be verified, and service authorization must be explicitly confirmed.');
      }
      if (status !== 'ACTIVE' && authorizationConfirmed) {
        throw new BadRequestException('Authorization may only be confirmed when activating a verified partner.');
      }
      const updated = await tx.platformPartner.update({
        where: { id: partnerId },
        data: { status, authorizationConfirmed, reviewNote, reviewedBy: adminId },
        select: { id: true, status: true, authorizationConfirmed: true, reviewNote: true, updatedAt: true }
      });
      await this.auditAdmin(tx, adminId, 'PLATFORM_PARTNER_REVIEWED', 'platform_partner', partnerId, {
        status, authorizationConfirmed, reviewNoteLength: reviewNote.length
      });
      return updated;
    });
  }

  async requestVerification(userId: string, input: VerificationRequestDto) {
    const subjectType = String(input.subjectType ?? 'USER').toUpperCase();
    const subjectId = clean(input.subjectId ?? userId, 'Subject ID', 80, true);
    const verificationType = String(input.verificationType ?? '').toUpperCase();
    if (!['USER','BUSINESS','PARTNER'].includes(subjectType) || !VERIFY_TYPES.has(verificationType)) {
      throw new BadRequestException('Choose a supported verification subject and type.');
    }
    if (subjectType === 'USER' && subjectId !== userId) throw new ForbiddenException('You can only request verification for your own account.');
    if (subjectType === 'BUSINESS') {
      const membership = await this.prisma.businessMembership.findUnique({
        where: { businessId_userId: { businessId: subjectId, userId } }, select: { businessId: true }
      });
      if (!membership) throw new ForbiddenException('You are not a member of this business.');
    }
    if (subjectType === 'PARTNER') {
      const owner = await this.prisma.platformPartner.findFirst({
        where: { id: subjectId, applicantUserId: userId }, select: { id: true }
      });
      if (!owner) throw new ForbiddenException('You do not own this partner application.');
    }
    const evidenceReference = clean(input.evidenceReference, 'Private evidence reference', 220);
    if (evidenceReference && !/^vault:\/\/[A-Za-z0-9/_-]{10,200}$/.test(evidenceReference)) {
      throw new BadRequestException('Evidence must be an opaque reference from the approved private document vault; raw document URLs are not accepted.');
    }
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.verificationCase.create({
        data: { subjectType, subjectId, verificationType, evidenceReference: evidenceReference || null },
        select: { id: true, subjectType: true, subjectId: true, verificationType: true, status: true, reviewNote: true, createdAt: true }
      });
      await this.auditUser(tx, userId, 'VERIFICATION_CASE', created.id, 'VERIFICATION_REQUESTED', {
        subjectType, verificationType, evidenceProvided: Boolean(evidenceReference)
      });
      return created;
    });
  }

  async listMyVerifications(userId: string) {
    const [businesses, partners] = await Promise.all([
      this.prisma.businessMembership.findMany({ where: { userId }, select: { businessId: true } }),
      this.prisma.platformPartner.findMany({ where: { applicantUserId: userId }, select: { id: true } })
    ]);
    const rows = await this.prisma.verificationCase.findMany({
      take: 500,
      orderBy: { createdAt: 'desc' },
      where: {
        OR: [
          { subjectType: 'USER', subjectId: userId },
          { subjectType: 'BUSINESS', subjectId: { in: businesses.map((item) => item.businessId) } },
          { subjectType: 'PARTNER', subjectId: { in: partners.map((item) => item.id) } }
        ]
      },
      select: { id: true, subjectType: true, subjectId: true, verificationType: true, status: true, reviewNote: true, createdAt: true, reviewedAt: true, evidenceReference: true }
    });
    return rows.map((row) => ({
      id: row.id, subjectType: row.subjectType, subjectId: row.subjectId,
      verificationType: row.verificationType, status: row.status, reviewNote: row.reviewNote,
      hasEvidence: Boolean(row.evidenceReference), createdAt: row.createdAt, reviewedAt: row.reviewedAt
    }));
  }

  async adminListVerifications() {
    const rows = await this.prisma.verificationCase.findMany({ take: 500, orderBy: [{ status: 'asc' }, { createdAt: 'desc' }] });
    return rows.map((row) => ({
      id: row.id, subjectType: row.subjectType, subjectId: row.subjectId,
      verificationType: row.verificationType, status: row.status, reviewNote: row.reviewNote,
      hasEvidence: Boolean(row.evidenceReference), createdAt: row.createdAt, reviewedAt: row.reviewedAt
    }));
  }

  async adminReviewVerification(adminId: string, verificationId: string, input: VerificationDecisionDto) {
    const status = String(input.status ?? '').toUpperCase();
    const reviewNote = clean(input.reviewNote, 'Review note', 1000, true);
    if (!['NEEDS_MORE_INFO','VERIFIED','REJECTED','EXPIRED'].includes(status)) throw new BadRequestException('Choose a valid verification decision.');
    if (reviewNote.length < 12) throw new BadRequestException('A meaningful review note is required.');
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.verificationCase.findUnique({ where: { id: verificationId } });
      if (!current) throw new NotFoundException('Verification request not found.');
      if (status === 'VERIFIED' && (!current.evidenceReference || input.evidenceChecked !== true)) {
        throw new ConflictException('Verification cannot be marked verified without a private-vault evidence reference and explicit evidence review.');
      }
      const updated = await tx.verificationCase.update({
        where: { id: verificationId },
        data: { status, reviewNote, reviewedBy: adminId, reviewedAt: new Date() },
        select: { id: true, status: true, reviewNote: true, reviewedAt: true }
      });
      await this.auditAdmin(tx, adminId, 'VERIFICATION_REVIEWED', 'verification_case', verificationId, {
        status, evidenceChecked: input.evidenceChecked === true, reviewNoteLength: reviewNote.length
      });
      return updated;
    });
  }

  async createSupportCase(userId: string, input: CreateSupportCaseDto) {
    const bookingId = clean(input.bookingId, 'Booking ID', 80);
    if (bookingId && !(await this.canAccessBooking(userId, bookingId))) throw new ForbiddenException('You cannot open a support case against this booking.');
    const divisionCode = clean(input.divisionCode ?? 'GENERAL', 'Division', 40, true).toUpperCase();
    const caseType = clean(input.caseType ?? 'GENERAL_QUESTION', 'Case type', 50, true).toUpperCase();
    const subject = clean(input.subject, 'Subject', 140, true);
    const description = clean(input.description, 'Description', 4000, true);
    const priority = String(input.priority ?? 'NORMAL').toUpperCase();
    if (!['LOW','NORMAL','HIGH','URGENT'].includes(priority)) throw new BadRequestException('Choose a valid support priority.');
    const encrypted = sealSensitiveText(description);
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.supportCase.create({
        data: {
          requesterUserId: userId, bookingId: bookingId || null, divisionCode, caseType,
          subject, descriptionEncrypted: encrypted, priority
        },
        select: { id: true, requesterUserId: true, bookingId: true, divisionCode: true, caseType: true, subject: true, priority: true, status: true, createdAt: true }
      });
      await this.auditUser(tx, userId, 'SUPPORT_CASE', created.id, 'SUPPORT_CASE_CREATED', {
        divisionCode, caseType, bookingLinked: Boolean(bookingId)
      });
      return { ...created, description };
    });
  }

  async listMySupportCases(userId: string) {
    const rows = await this.prisma.supportCase.findMany({
      where: { requesterUserId: userId }, take: 300, orderBy: { createdAt: 'desc' },
      select: {
        id: true, bookingId: true, divisionCode: true, caseType: true, subject: true,
        priority: true, status: true, resolutionSummary: true, createdAt: true, updatedAt: true
      }
    });
    return rows.map((row) => ({ ...row, resolutionSummary: openSensitiveText(row.resolutionSummary) }));
  }

  async getMySupportCase(userId: string, caseId: string) {
    const row = await this.prisma.supportCase.findUnique({ where: { id: caseId }, select: { requesterUserId: true } });
    if (!row) throw new NotFoundException('Support case not found.');
    if (row.requesterUserId !== userId) throw new ForbiddenException('You cannot access this support case.');
    return this.getSupportCase(caseId, false);
  }

  async addUserSupportMessage(userId: string, caseId: string, input: SupportMessageDto) {
    const row = await this.prisma.supportCase.findUnique({ where: { id: caseId }, select: { requesterUserId: true, status: true } });
    if (!row) throw new NotFoundException('Support case not found.');
    if (row.requesterUserId !== userId) throw new ForbiddenException('You cannot reply to this support case.');
    const body = clean(input.body, 'Message', 4000, true);
    return this.prisma.$transaction(async (tx) => {
      await tx.supportCaseMessage.create({
        data: { caseId, authorUserId: userId, bodyEncrypted: sealSensitiveText(body), isInternal: false }
      });
      await tx.supportCase.update({
        where: { id: caseId },
        data: { status: ['RESOLVED','CLOSED'].includes(row.status) ? 'OPEN' : row.status }
      });
      await this.auditUser(tx, userId, 'SUPPORT_CASE', caseId, 'SUPPORT_MESSAGE_ADDED', { internal: false });
      return { accepted: true };
    }).then(async () => this.getSupportCase(caseId, false));
  }

  async adminListSupportCases() {
    const rows = await this.prisma.supportCase.findMany({
      take: 300, orderBy: { createdAt: 'desc' },
      select: { id: true, requesterUserId: true, bookingId: true, subject: true, priority: true, status: true, createdAt: true }
    });
    const priority: Record<string, number> = { URGENT: 0, HIGH: 1, NORMAL: 2, LOW: 3 };
    return rows.sort((a, b) => (priority[a.priority] ?? 4) - (priority[b.priority] ?? 4) || b.createdAt.getTime() - a.createdAt.getTime());
  }

  async adminGetSupportCase(caseId: string) {
    return this.getSupportCase(caseId, true);
  }

  async adminAddSupportMessage(adminId: string, caseId: string, input: SupportMessageDto) {
    const exists = await this.prisma.supportCase.findUnique({ where: { id: caseId }, select: { id: true } });
    if (!exists) throw new NotFoundException('Support case not found.');
    const body = clean(input.body, 'Message', 4000, true);
    const internal = input.internal === true;
    await this.prisma.$transaction(async (tx) => {
      await tx.supportCaseMessage.create({
        data: { caseId, authorUserId: adminId, bodyEncrypted: sealSensitiveText(body), isInternal: internal }
      });
      await this.auditAdmin(tx, adminId, 'SUPPORT_MESSAGE_ADDED', 'support_case', caseId, { internal });
    });
    return this.getSupportCase(caseId, true);
  }

  async adminUpdateSupportCase(adminId: string, caseId: string, input: SupportReviewDto) {
    const status = String(input.status ?? '').toUpperCase();
    const resolutionSummary = clean(input.resolutionSummary, 'Resolution summary', 1200);
    if (!SUPPORT_STATUSES.has(status)) throw new BadRequestException('Choose a valid support status.');
    if (['RESOLVED','CLOSED'].includes(status) && resolutionSummary.length < 12) throw new BadRequestException('A resolution summary is required before resolving or closing a case.');
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.supportCase.findUnique({ where: { id: caseId }, select: { id: true } });
      if (!current) throw new NotFoundException('Support case not found.');
      const updated = await tx.supportCase.update({
        where: { id: caseId },
        data: { status, resolutionSummary: resolutionSummary ? sealSensitiveText(resolutionSummary) : '', assignedAdminUserId: adminId },
        select: { id: true, status: true, updatedAt: true }
      });
      await this.auditAdmin(tx, adminId, 'SUPPORT_CASE_UPDATED', 'support_case', caseId, { status, resolutionSummaryLength: resolutionSummary.length });
      return updated;
    });
  }

  async createSafetyIncident(userId: string, input: CreateSafetyIncidentDto) {
    const bookingId = clean(input.bookingId, 'Booking ID', 80);
    if (bookingId && !(await this.canAccessBooking(userId, bookingId))) throw new ForbiddenException('You cannot report against this booking.');
    const incidentType = String(input.incidentType ?? '').toUpperCase();
    const severity = String(input.severity ?? 'MEDIUM').toUpperCase();
    const divisionCode = clean(input.divisionCode ?? 'GENERAL', 'Division', 40, true).toUpperCase();
    const occurredAt = new Date(input.occurredAt ?? new Date().toISOString());
    if (Number.isNaN(occurredAt.getTime()) || occurredAt.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException('Incident time is invalid.');
    if (!['INJURY','ROAD_ACCIDENT','HARASSMENT','THREAT','THEFT','PROPERTY_DAMAGE','UNSAFE_WORK','MEDICAL_EMERGENCY','OTHER'].includes(incidentType)) throw new BadRequestException('Choose a valid incident type.');
    if (!['LOW','MEDIUM','HIGH','CRITICAL'].includes(severity)) throw new BadRequestException('Choose a valid incident severity.');
    const details = clean(input.details, 'Incident details', 4000, true);
    const location = clean(input.location, 'Incident location', 500);
    const immediate = input.immediateAssistanceRequested === true;
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.safetyIncident.create({
        data: {
          reporterUserId: userId, bookingId: bookingId || null, divisionCode, incidentType, severity,
          occurredAt, detailsEncrypted: sealSensitiveText(details),
          locationEncrypted: location ? sealSensitiveText(location) : '',
          immediateAssistanceRequested: immediate
        },
        select: { id: true, incidentType: true, severity: true, occurredAt: true, status: true, immediateAssistanceRequested: true, createdAt: true }
      });
      await this.auditUser(tx, userId, 'SAFETY_INCIDENT', created.id, 'SAFETY_INCIDENT_REPORTED', {
        severity, incidentType, immediateAssistanceRequested: immediate, bookingLinked: Boolean(bookingId)
      });
      return { ...created, emergencyServicesContacted: false };
    });
  }

  async listMySafetyIncidents(userId: string) {
    const rows = await this.prisma.safetyIncident.findMany({
      where: { reporterUserId: userId }, take: 300, orderBy: { createdAt: 'desc' },
      select: { id: true, bookingId: true, divisionCode: true, incidentType: true, severity: true, occurredAt: true, immediateAssistanceRequested: true, status: true, createdAt: true }
    });
    return rows.map((row) => ({ ...row, emergencyServicesContacted: false }));
  }

  async adminListSafetyIncidents() {
    const rows = await this.prisma.safetyIncident.findMany({
      take: 300, orderBy: [{ severity: 'desc' }, { createdAt: 'desc' }],
      select: { id: true, reporterUserId: true, bookingId: true, divisionCode: true, incidentType: true, severity: true, occurredAt: true, immediateAssistanceRequested: true, status: true, createdAt: true }
    });
    return rows.map((row) => ({ ...row, emergencyServicesContacted: false }));
  }

  async adminGetSafetyIncident(incidentId: string) {
    const row = await this.prisma.safetyIncident.findUnique({ where: { id: incidentId } });
    if (!row) throw new NotFoundException('Safety incident not found.');
    return {
      id: row.id, reporterUserId: row.reporterUserId, bookingId: row.bookingId,
      divisionCode: row.divisionCode, incidentType: row.incidentType, severity: row.severity,
      occurredAt: row.occurredAt, details: openSensitiveText(row.detailsEncrypted),
      location: openSensitiveText(row.locationEncrypted),
      immediateAssistanceRequested: row.immediateAssistanceRequested, status: row.status,
      reviewNote: openSensitiveText(row.reviewNoteEncrypted), createdAt: row.createdAt,
      updatedAt: row.updatedAt, emergencyServicesContacted: false
    };
  }

  async adminUpdateSafetyIncident(adminId: string, incidentId: string, input: SafetyReviewDto) {
    const status = String(input.status ?? '').toUpperCase();
    const note = clean(input.note, 'Safety review note', 800, true);
    if (!SAFETY_STATUSES.has(status)) throw new BadRequestException('Choose a valid safety incident status.');
    return this.prisma.$transaction(async (tx) => {
      const exists = await tx.safetyIncident.findUnique({ where: { id: incidentId }, select: { id: true } });
      if (!exists) throw new NotFoundException('Safety incident not found.');
      const updated = await tx.safetyIncident.update({
        where: { id: incidentId },
        data: { status, assignedAdminUserId: adminId, reviewNoteEncrypted: sealSensitiveText(note) },
        select: { id: true, status: true, updatedAt: true }
      });
      await this.auditAdmin(tx, adminId, 'SAFETY_INCIDENT_UPDATED', 'safety_incident', incidentId, { status, noteLength: note.length });
      return updated;
    });
  }

  async listConsents(userId: string) {
    const rows = await this.prisma.privacyConsentEvent.findMany({
      where: { userId }, orderBy: { createdAt: 'desc' }, take: 500,
      select: { id: true, purposeCode: true, granted: true, noticeVersion: true, createdAt: true }
    });
    const latest = new Map<string, (typeof rows)[number]>();
    for (const row of rows) if (!latest.has(row.purposeCode)) latest.set(row.purposeCode, row);
    return [...latest.values()];
  }

  async setConsent(userId: string, purposeCodeInput: string, input: SetConsentDto) {
    const purposeCode = String(purposeCodeInput ?? '').toUpperCase();
    if (!CONSENT_PURPOSES.has(purposeCode)) throw new BadRequestException('Unknown consent purpose.');
    const noticeVersion = clean(input.noticeVersion, 'Notice version', 40, true);
    if (!/^\d{4}-\d{2}(?:\.\d+)?$/.test(noticeVersion)) throw new BadRequestException('Notice version must use a version such as 2027-01 or 2027-01.1.');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.privacyConsentEvent.create({
        data: { userId, purposeCode, granted: input.granted, noticeVersion },
        select: { id: true, purposeCode: true, granted: true, noticeVersion: true, createdAt: true }
      });
      await this.auditUser(tx, userId, 'PRIVACY_CONSENT', row.id, input.granted ? 'PRIVACY_CONSENT_GRANTED' : 'PRIVACY_CONSENT_WITHDRAWN', { purposeCode, noticeVersion });
      return row;
    });
  }

  async createPrivacyRequest(userId: string, input: CreatePrivacyRequestDto) {
    const requestType = String(input.requestType ?? '').toUpperCase();
    if (!['DATA_EXPORT','ACCOUNT_DELETION'].includes(requestType)) throw new BadRequestException('Choose DATA_EXPORT or ACCOUNT_DELETION.');
    const reason = clean(input.reason, 'Reason', 1000);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const duplicate = await tx.privacyRequest.findFirst({
          where: {
            userId, requestType,
            status: { in: ['PENDING_REVIEW','IN_REVIEW','ON_HOLD_LEGAL_RETENTION','APPROVED_FOR_ERASURE'] }
          },
          select: { id: true }
        });
        if (duplicate) throw new ConflictException('A request of this type is already being processed.');
        const row = await tx.privacyRequest.create({
          data: { userId, requestType, reasonEncrypted: reason ? sealSensitiveText(reason) : '' },
          select: { id: true, requestType: true, status: true, createdAt: true }
        });
        await this.auditUser(tx, userId, 'PRIVACY_REQUEST', row.id, 'PRIVACY_REQUEST_CREATED', { requestType });
        return {
          ...row,
          note: requestType === 'ACCOUNT_DELETION'
            ? 'Deletion requires a retention and legal-hold review; this request does not immediately erase records.'
            : 'This endpoint provides a limited core-account export; data held by independent providers is not included.'
        };
      }, { isolationLevel: 'Serializable' });
    } catch (error: unknown) {
      if (error instanceof ConflictException) throw error;
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034') {
        throw new ConflictException('A privacy request was created concurrently. Refresh and retry.');
      }
      throw error;
    }
  }

  async listMyPrivacyRequests(userId: string) {
    return this.prisma.privacyRequest.findMany({
      where: { userId }, take: 200, orderBy: { createdAt: 'desc' },
      select: { id: true, requestType: true, status: true, resolutionNote: true, createdAt: true, updatedAt: true }
    });
  }

  async getPrivacyExport(userId: string) {
    const [user, roles, bookings, consents, privacyRequests] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true, displayName: true, preferredLanguage: true, createdAt: true, status: true }
      }),
      this.prisma.userRole.findMany({ where: { userId }, select: { role: true }, orderBy: { role: 'asc' } }),
      this.prisma.booking.findMany({
        where: { OR: [{ customerUserId: userId }, { workerUserId: userId }] },
        take: 2000, orderBy: { createdAt: 'desc' },
        select: { id: true, title: true, status: true, urgency: true, currency: true, agreedAmountMinor: true, createdAt: true, updatedAt: true }
      }),
      this.prisma.privacyConsentEvent.findMany({
        where: { userId }, take: 1000, orderBy: { createdAt: 'asc' },
        select: { purposeCode: true, granted: true, noticeVersion: true, createdAt: true }
      }),
      this.listMyPrivacyRequests(userId)
    ]);
    if (!user) throw new NotFoundException('Account not found.');
    return {
      generatedAt: new Date().toISOString(),
      scope: 'CORE_ACCOUNT_EXPORT',
      user,
      roles: roles.map((item) => item.role),
      bookings: bookings.map((item) => ({ ...item, agreedAmountMinor: item.agreedAmountMinor === null ? null : item.agreedAmountMinor.toString() })),
      consents,
      privacyRequests,
      excluded: [
        'Raw identity documents and private vault files',
        'Payment credentials',
        'Other users’ private data',
        'Full media binaries',
        'Records retained by independent payment, insurer, travel or communications partners'
      ]
    };
  }

  async adminListPrivacyRequests() {
    return this.prisma.privacyRequest.findMany({
      take: 300, orderBy: [{ createdAt: 'asc' }],
      select: { id: true, userId: true, requestType: true, status: true, resolutionNote: true, createdAt: true, updatedAt: true }
    });
  }

  async adminReviewPrivacyRequest(adminId: string, requestId: string, input: PrivacyReviewDto) {
    const status = String(input.status ?? '').toUpperCase();
    const resolutionNote = clean(input.resolutionNote, 'Resolution note', 1200, true);
    if (!PRIVACY_STATUSES.has(status)) throw new BadRequestException('Choose a valid privacy request status.');
    if (resolutionNote.length < 12) throw new BadRequestException('A meaningful resolution note is required.');
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.privacyRequest.findUnique({ where: { id: requestId } });
      if (!current) throw new NotFoundException('Privacy request not found.');
      if (current.requestType === 'ACCOUNT_DELETION' && status === 'FULFILLED') {
        throw new ConflictException('Deletion cannot be marked fulfilled until an approved erasure job and retention exception report are integrated.');
      }
      if (current.requestType === 'DATA_EXPORT' && status === 'APPROVED_FOR_ERASURE') {
        throw new BadRequestException('A data-export request cannot be approved for erasure.');
      }
      const updated = await tx.privacyRequest.update({
        where: { id: requestId },
        data: { status, resolutionNote, reviewedBy: adminId },
        select: { id: true, status: true, resolutionNote: true, updatedAt: true }
      });
      await this.auditAdmin(tx, adminId, 'PRIVACY_REQUEST_REVIEWED', 'privacy_request', requestId, {
        requestType: current.requestType, status, resolutionNoteLength: resolutionNote.length
      });
      return updated;
    });
  }
}
