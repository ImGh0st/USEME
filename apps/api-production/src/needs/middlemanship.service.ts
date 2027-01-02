import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AddProviderAssignmentDto, ProviderAssignmentResponseDto, TransitionMiddlemanshipCaseDto } from './needs.dto.js';

const TRANSITIONS: Record<string, readonly string[]> = {
  DRAFT: ['REQUESTED', 'CANCELLED'],
  REQUESTED: ['MATCHING', 'CANCELLED', 'ON_HOLD'],
  MATCHING: ['QUOTED', 'CANCELLED', 'ON_HOLD'],
  QUOTED: ['ACCEPTED', 'MATCHING', 'CANCELLED'],
  ACCEPTED: ['CONFIRMED', 'CANCELLED', 'ON_HOLD'],
  CONFIRMED: ['IN_PROGRESS', 'CANCELLED', 'ON_HOLD'],
  IN_PROGRESS: ['COMPLETED', 'DISPUTED', 'ON_HOLD', 'FAILED'],
  COMPLETED: ['SETTLED', 'DISPUTED', 'REFUND_PENDING'],
  SETTLED: ['DISPUTED'],
  REFUND_PENDING: ['REFUNDED', 'FAILED'],
  DISPUTED: ['REFUND_PENDING', 'SETTLED', 'ON_HOLD'],
  ON_HOLD: ['MATCHING', 'CONFIRMED', 'IN_PROGRESS', 'CANCELLED'],
  EXPIRED: [], CANCELLED: [], REFUNDED: [], FAILED: []
};

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function publicAssignment(row: {
  id: string; caseId: string; serviceCategory: string; providerUserId: string;
  contractingModel: string; status: string; quoteMinor: bigint | null; currency: string | null;
  createdAt: Date; updatedAt: Date;
}) {
  return {
    id: row.id, caseId: row.caseId, serviceCategory: row.serviceCategory, providerId: row.providerUserId,
    contractingModel: row.contractingModel, status: row.status,
    quoteMinor: row.quoteMinor?.toString() ?? null, currency: row.currency,
    createdAt: row.createdAt, updatedAt: row.updatedAt
  };
}

@Injectable()
export class MiddlemanshipService {
  constructor(private readonly prisma: PrismaService) {}

  private async writeAudit(
    tx: Prisma.TransactionClient, aggregateType: 'UNIVERSAL_NEED' | 'MIDDLEManship_CASE',
    aggregateId: string, actorId: string | null, eventType: string, event: Prisma.InputJsonValue
  ) {
    await tx.universalAuditEvent.create({
      data: { aggregateType, aggregateId, actorId, eventType, eventJson: event }
    });
  }

  async createCase(customerUserId: string, needId: string) {
    const response = (row: {
      id: string; caseNumber: string; needId: string; customerUserId: string;
      status: string; version: number; createdAt: Date; updatedAt: Date;
      assignments: Parameters<typeof publicAssignment>[0][];
    }) => ({
      id: row.id, caseNumber: row.caseNumber, needId: row.needId, customerId: row.customerUserId,
      status: row.status, version: row.version, assignments: row.assignments.map(publicAssignment),
      createdAt: row.createdAt, updatedAt: row.updatedAt
    });

    try {
      return await this.prisma.$transaction(async (tx) => {
        const need = await tx.universalNeed.findFirst({
          where: { id: needId, customerUserId },
          select: { id: true, reference: true, status: true, requiresClarification: true }
        });
        if (!need) throw new NotFoundException('Need not found.');
        if (['CANCELLED', 'EXPIRED'].includes(need.status)) {
          throw new ConflictException('A closed need cannot be converted into a middlemanship case.');
        }

        const existing = await tx.middlemanshipCase.findUnique({
          where: { needId: need.id }, include: { assignments: true }
        });
        if (existing) return response(existing);

        const row = await tx.middlemanshipCase.create({
          data: {
            caseNumber: `USEME-CASE-${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`,
            needId: need.id, customerUserId, status: 'REQUESTED', version: 1
          },
          include: { assignments: true }
        });
        await this.writeAudit(tx, 'MIDDLEManship_CASE', row.id, customerUserId, 'CASE_CREATED', {
          needId: need.id, needReference: need.reference, requiresClarification: need.requiresClarification
        });
        return response(row);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error: unknown) {
      const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
      if (code === 'P2002' || code === 'P2034') {
        const existing = await this.prisma.middlemanshipCase.findUnique({
          where: { needId }, include: { assignments: true }
        });
        if (existing?.customerUserId === customerUserId) return response(existing);
      }
      throw error;
    }
  }

  async listForUser(userId: string, isAdmin = false) {
    const rows = await this.prisma.middlemanshipCase.findMany({
      where: isAdmin ? {} : {
        OR: [
          { customerUserId: userId },
          { assignments: { some: { providerUserId: userId } } }
        ]
      },
      include: { assignments: { orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'desc' }, take: 100
    });
    return Promise.all(rows.map((row) => this.presentCase(row, userId, isAdmin)));
  }

  async getById(userId: string, caseId: string, isAdmin: boolean) {
    const row = await this.prisma.middlemanshipCase.findUnique({
      where: { id: caseId },
      include: { assignments: { orderBy: { createdAt: 'asc' } } }
    });
    if (!row) throw new NotFoundException('Case not found.');
    const isCustomer = row.customerUserId === userId;
    const providerAssignment = row.assignments.find((item) => item.providerUserId === userId);
    if (!isAdmin && !isCustomer && !providerAssignment) throw new NotFoundException('Case not found.');
    return this.presentCase(row, userId, isAdmin);
  }

  private async presentCase(
    row: {
      id: string; caseNumber: string; needId: string; customerUserId: string; status: string;
      version: number; createdAt: Date; updatedAt: Date;
      assignments: Array<{
        id: string; caseId: string; serviceCategory: string; providerUserId: string;
        contractingModel: string; status: string; quoteMinor: bigint | null; currency: string | null;
        createdAt: Date; updatedAt: Date;
      }>;
    },
    userId: string, isAdmin: boolean
  ) {
    const isCustomer = row.customerUserId === userId;
    const ownAssignments = row.assignments.filter((item) => item.providerUserId === userId);
    const need = await this.prisma.universalNeed.findUnique({ where: { id: row.needId } });
    if (!need) throw new NotFoundException('Need not found.');
    const providerHasAccepted = ownAssignments.some((item) => ['ACCEPTED', 'ACTIVE'].includes(item.status));
    const canSeeLocation = isAdmin || isCustomer || providerHasAccepted;
    const visibleAssignments = isAdmin || isCustomer ? row.assignments : ownAssignments;
    return {
      id: row.id, caseNumber: row.caseNumber, needId: row.needId, customerId: row.customerUserId,
      status: row.status, version: row.version, createdAt: row.createdAt, updatedAt: row.updatedAt,
      need: {
        id: need.id, reference: need.reference, description: need.description, category: need.category,
        matchedCategories: need.matchedCategories, location: canSeeLocation ? need.location : null,
        budgetMinor: need.budgetMinor?.toString() ?? null, currency: need.currency, urgency: need.urgency,
        status: need.status, requiresClarification: need.requiresClarification, requiresHumanReview: need.requiresHumanReview
      },
      assignments: visibleAssignments.map(publicAssignment)
    };
  }

  async addAssignment(actorUserId: string, caseId: string, input: AddProviderAssignmentDto) {
    const model = input.contractingModel ?? 'FACILITATOR';
    if (input.quoteMinor !== undefined && !input.currency) {
      throw new BadRequestException('A currency code is required with an assignment quote.');
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const caseRow = await tx.middlemanshipCase.findUnique({ where: { id: caseId } });
        if (!caseRow) throw new NotFoundException('Case not found.');
        if (!['REQUESTED', 'MATCHING', 'QUOTED', 'ON_HOLD'].includes(caseRow.status)) {
          throw new ConflictException('This case is no longer accepting provider assignments.');
        }
        const category = await tx.serviceCategory.findFirst({
          where: {
            ...(isUuid(input.serviceCategory) ? { id: input.serviceCategory } : { slug: input.serviceCategory }),
            active: true, launchStatus: 'AVAILABLE',
            OR: [{ parentId: null }, { parent: { is: { active: true } } }]
          },
          select: { id: true, slug: true }
        });
        if (!category) throw new BadRequestException('The selected service category is not available for assignment.');
        const workerRole = await tx.userRole.findUnique({
          where: { userId_role: { userId: input.providerId, role: 'worker' } }
        });
        const workerProfile = await tx.workerProfile.findUnique({
          where: { userId: input.providerId }, select: { availability: true }
        });
        const skill = await tx.workerSkill.findFirst({
          where: { workerUserId: input.providerId, categoryId: category.id }, select: { id: true }
        });
        if (!workerRole || !workerProfile || workerProfile.availability !== 'AVAILABLE' || !skill) {
          throw new ForbiddenException('Provider must have an available worker profile and the selected service skill.');
        }
        if (model !== 'FACILITATOR') {
          const partner = await tx.platformPartner.findUnique({
            where: { applicantUserId: input.providerId },
            select: { status: true, authorizationConfirmed: true }
          });
          if (!partner || !['VERIFIED', 'ACTIVE'].includes(partner.status) || !partner.authorizationConfirmed) {
            throw new ForbiddenException('This contracting model requires a verified partner with explicit authorization.');
          }
          if (model === 'RESELLER_OPERATOR') {
            const businessRole = await tx.userRole.findUnique({
              where: { userId_role: { userId: input.providerId, role: 'business' } }
            });
            const membership = await tx.businessMembership.findFirst({ where: { userId: input.providerId } });
            if (!businessRole || !membership) {
              throw new ForbiddenException('Reseller operation requires an active business membership.');
            }
          }
        }
        if (input.quoteMinor !== undefined) {
          const need = await tx.universalNeed.findUnique({ where: { id: caseRow.needId }, select: { currency: true } });
          if (need?.currency && input.currency !== need.currency) {
            throw new BadRequestException('Assignment quote currency must match the need currency.');
          }
        }
        const duplicate = await tx.providerAssignment.findFirst({
          where: { caseId, providerUserId: input.providerId, serviceCategory: category.slug, status: { notIn: ['DECLINED', 'CANCELLED'] } },
          select: { id: true }
        });
        if (duplicate) throw new ConflictException('This provider is already assigned to the selected service workstream.');
        const assignment = await tx.providerAssignment.create({
          data: {
            caseId, providerUserId: input.providerId, serviceCategory: category.slug,
            contractingModel: model, status: 'PROPOSED',
            quoteMinor: input.quoteMinor === undefined ? null : BigInt(input.quoteMinor),
            currency: input.currency ?? null
          }
        });
        if (caseRow.status === 'REQUESTED' || caseRow.status === 'ON_HOLD') {
          const changedCase = await tx.middlemanshipCase.updateMany({
            where: { id: caseId, version: caseRow.version, status: caseRow.status },
            data: { status: 'MATCHING', version: { increment: 1 } }
          });
          if (changedCase.count !== 1) {
            throw new ConflictException('The case changed while the provider was being assigned. Refresh and try again.');
          }
        }
        await this.writeAudit(tx, 'MIDDLEManship_CASE', caseId, actorUserId, 'PROVIDER_ASSIGNED', {
          assignmentId: assignment.id, providerId: input.providerId, serviceCategory: category.slug, contractingModel: model
        });
        return publicAssignment(assignment);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034') {
        throw new ConflictException('The case changed while the provider was being assigned. Refresh and try again.');
      }
      throw error;
    }
  }

  async respondToAssignment(providerUserId: string, assignmentId: string, input: ProviderAssignmentResponseDto) {
    return this.prisma.$transaction(async (tx) => {
      const assignment = await tx.providerAssignment.findUnique({ where: { id: assignmentId } });
      if (!assignment || assignment.providerUserId !== providerUserId) {
        throw new NotFoundException('Provider assignment not found.');
      }
      if (assignment.status !== 'PROPOSED') {
        throw new ConflictException('This assignment has already been answered.');
      }
      const changed = await tx.providerAssignment.updateMany({
        where: { id: assignmentId, providerUserId, status: 'PROPOSED' },
        data: { status: input.status, updatedAt: new Date() }
      });
      if (changed.count !== 1) throw new ConflictException('The assignment changed concurrently. Refresh and try again.');
      const updated = await tx.providerAssignment.findUnique({ where: { id: assignmentId } });
      if (!updated) throw new NotFoundException('Provider assignment not found.');
      await this.writeAudit(tx, 'MIDDLEManship_CASE', assignment.caseId, providerUserId, `ASSIGNMENT_${input.status}`, {
        assignmentId, providerId: providerUserId
      });
      return publicAssignment(updated);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async transitionCase(actorUserId: string, caseId: string, input: TransitionMiddlemanshipCaseDto) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await tx.middlemanshipCase.findUnique({ where: { id: caseId } });
        if (!current) throw new NotFoundException('Case not found.');
        if (!TRANSITIONS[current.status]?.includes(input.status)) {
          throw new ConflictException(`Transition from ${current.status} to ${input.status} is not allowed.`);
        }
        if (input.expectedVersion !== undefined && input.expectedVersion !== current.version) {
          throw new ConflictException('Case version is stale. Refresh and try again.');
        }
        const updated = await tx.middlemanshipCase.updateMany({
          where: { id: caseId, version: current.version, status: current.status },
          data: { status: input.status, version: { increment: 1 }, updatedAt: new Date() }
        });
        if (updated.count !== 1) throw new ConflictException('Case changed concurrently. Refresh and try again.');
        const row = await tx.middlemanshipCase.findUnique({ where: { id: caseId } });
        await this.writeAudit(tx, 'MIDDLEManship_CASE', caseId, actorUserId, 'CASE_STATUS_CHANGED', {
          fromStatus: current.status, toStatus: input.status, version: row?.version ?? current.version + 1
        });
        return { id: caseId, previousStatus: current.status, status: input.status, version: row?.version ?? current.version + 1 };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034') {
        throw new ConflictException('The case changed concurrently. Refresh and try again.');
      }
      throw error;
    }
  }

  async auditEvents(caseId: string) {
    const exists = await this.prisma.middlemanshipCase.findUnique({ where: { id: caseId }, select: { id: true } });
    if (!exists) throw new NotFoundException('Case not found.');
    return this.prisma.universalAuditEvent.findMany({
      where: { aggregateType: 'MIDDLEManship_CASE', aggregateId: caseId },
      orderBy: { createdAt: 'asc' }
    });
  }
}
