import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHmac, randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { openSensitiveText, sealSensitiveText } from '../security/sensitive-encryption.js';
import { ReviewContentRightsReportDto, SubmitContentRightsReportDto } from './content-rights.dto.js';

const REPORT_TYPES = ['COPYRIGHT', 'TRADEMARK', 'OTHER_IP'];
const STATUSES = ['RECEIVED', 'UNDER_REVIEW', 'INFO_REQUESTED', 'ACTION_TAKEN', 'NO_ACTION', 'WITHDRAWN', 'CLOSED'];
const ACTIONS = ['NONE', 'TEMPORARY_RESTRICTION', 'CONTENT_REMOVED', 'CONTENT_RESTORED', 'REQUEST_MORE_INFORMATION', 'REFERRED_FOR_LEGAL_REVIEW'];

function clean(value: unknown, label: string, max: number, required = false): string {
  const result = String(value ?? '').trim();
  if (required && !result) throw new BadRequestException(label + ' is required.');
  if (result.length > max) throw new BadRequestException(label + ' is too long.');
  return result;
}

function referenceCode(): string {
  return 'USEME-IP-' + new Date().getUTCFullYear() + '-' + randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase();
}

@Injectable()
export class ContentRightsService {
  constructor(private readonly prisma: PrismaService) {}

  private sourceIpHash(address: string): string {
    const key = process.env.SENSITIVE_DATA_KEY?.trim() ?? '';
    if (Buffer.byteLength(key, 'utf8') < 24) {
      throw new ServiceUnavailableException('Secure content-rights intake is not configured. No report was stored.');
    }
    return createHmac('sha256', key).update(address).digest('hex');
  }

  async submit(input: SubmitContentRightsReportDto, address: string) {
    const reportType = clean(input.reportType, 'Report type', 20, true).toUpperCase();
    if (!REPORT_TYPES.includes(reportType)) throw new BadRequestException('Choose a valid intellectual-property report type.');
    const claimantName = clean(input.claimantName, 'Your full name', 140, true);
    const claimantEmail = clean(input.claimantEmail, 'Email address', 254, true).toLowerCase();
    const claimantPhone = clean(input.claimantPhone ?? '', 'Phone number', 32);
    const workDescription = clean(input.workDescription, 'Description of the original work or rights', 2000, true);
    const reportedContentUrl = clean(input.reportedContentUrl, 'Link or identifier of the reported content', 1000, true);
    const originalWorkUrl = clean(input.originalWorkUrl ?? '', 'Original work link', 1000);
    const rightsBasis = clean(input.rightsBasis, 'Your relationship to the rights', 500, true);
    const agentRelationship = clean(input.agentRelationship ?? '', 'Authorization details', 500);
    const referenceEvidence = clean(input.referenceEvidence ?? '', 'Evidence or supporting details', 2000);
    if (!reportedContentUrl.startsWith('/') && !/^https:\/\//i.test(reportedContentUrl)) {
      throw new BadRequestException('Use a relative USEME link or an HTTPS link to the reported content.');
    }
    if (reportedContentUrl.startsWith('//')) throw new BadRequestException('The reported content link is invalid.');
    if (originalWorkUrl && !originalWorkUrl.startsWith('/') && !/^https:\/\//i.test(originalWorkUrl)) {
      throw new BadRequestException('The original work link must be a relative USEME link or HTTPS URL.');
    }
    if (originalWorkUrl.startsWith('//')) throw new BadRequestException('The original work link is invalid.');
    if (input.authorityConfirmed !== true || input.goodFaithConfirmed !== true || input.accuracyConfirmed !== true) {
      throw new BadRequestException('Confirm that you are authorized to submit this report, that it is made in good faith, and that the information is accurate.');
    }
    if (input.isAuthorizedAgent === true && agentRelationship.length < 8) {
      throw new BadRequestException('Explain your authority to act for the rights holder.');
    }

    const id = randomUUID();
    const submittedAt = new Date();
    const code = referenceCode();
    const created = await this.prisma.contentRightsReport.create({
      data: {
        id, referenceCode: code, reportType,
        claimantNameEncrypted: sealSensitiveText(claimantName),
        claimantEmailEncrypted: sealSensitiveText(claimantEmail),
        claimantPhoneEncrypted: sealSensitiveText(claimantPhone),
        workDescriptionEncrypted: sealSensitiveText(workDescription),
        reportedContentUrlEncrypted: sealSensitiveText(reportedContentUrl),
        originalWorkUrlEncrypted: sealSensitiveText(originalWorkUrl),
        rightsBasisEncrypted: sealSensitiveText(rightsBasis),
        agentRelationshipEncrypted: sealSensitiveText(agentRelationship),
        referenceEvidenceEncrypted: sealSensitiveText(referenceEvidence),
        isAuthorizedAgent: input.isAuthorizedAgent === true,
        authorityConfirmed: true, goodFaithConfirmed: true, accuracyConfirmed: true,
        status: 'RECEIVED', actionTaken: 'NONE', sourceIpHash: this.sourceIpHash(address),
        createdAt: submittedAt, updatedAt: submittedAt
      },
      select: { referenceCode: true, status: true, createdAt: true }
    });
    await this.prisma.adminAuditLog.create({
      data: {
        actorUserId: null, action: 'CONTENT_RIGHTS_REPORT_SUBMITTED',
        resourceType: 'content_rights_report', resourceId: id,
        metadata: { reportType, isAuthorizedAgent: input.isAuthorizedAgent === true } as Prisma.InputJsonValue
      }
    });
    return { referenceCode: created.referenceCode, status: created.status, submittedAt: created.createdAt, automaticRemoval: false };
  }

  async publicStatus(reference: string) {
    const code = clean(reference, 'Report reference', 64, true).toUpperCase();
    const row = await this.prisma.contentRightsReport.findUnique({
      where: { referenceCode: code },
      select: { referenceCode: true, status: true, actionTaken: true, createdAt: true, updatedAt: true }
    });
    if (!row) throw new NotFoundException('Report reference was not found.');
    return row;
  }

  async adminListReports() {
    const rows = await this.prisma.contentRightsReport.findMany({
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 300
    });
    const statusOrder = ['RECEIVED', 'UNDER_REVIEW', 'INFO_REQUESTED'];
    rows.sort((a, b) => {
      const ai = statusOrder.indexOf(a.status);
      const bi = statusOrder.indexOf(b.status);
      const ar = ai < 0 ? statusOrder.length : ai;
      const br = bi < 0 ? statusOrder.length : bi;
      return ar - br || b.createdAt.getTime() - a.createdAt.getTime();
    });
    return rows.map((row) => ({
      id: row.id, referenceCode: row.referenceCode, reportType: row.reportType,
      claimantName: openSensitiveText(row.claimantNameEncrypted),
      claimantEmail: openSensitiveText(row.claimantEmailEncrypted),
      claimantPhone: openSensitiveText(row.claimantPhoneEncrypted),
      workDescription: openSensitiveText(row.workDescriptionEncrypted),
      reportedContentUrl: openSensitiveText(row.reportedContentUrlEncrypted),
      originalWorkUrl: openSensitiveText(row.originalWorkUrlEncrypted),
      rightsBasis: openSensitiveText(row.rightsBasisEncrypted),
      isAuthorizedAgent: row.isAuthorizedAgent,
      agentRelationship: openSensitiveText(row.agentRelationshipEncrypted),
      referenceEvidence: openSensitiveText(row.referenceEvidenceEncrypted),
      authorityConfirmed: row.authorityConfirmed,
      goodFaithConfirmed: row.goodFaithConfirmed,
      accuracyConfirmed: row.accuracyConfirmed,
      status: row.status, actionTaken: row.actionTaken,
      reviewNote: openSensitiveText(row.reviewNoteEncrypted),
      reviewedBy: row.reviewedBy, reviewedAt: row.reviewedAt,
      createdAt: row.createdAt, updatedAt: row.updatedAt
    }));
  }

  async adminUpdateReport(adminId: string, reportId: string, input: ReviewContentRightsReportDto) {
    if (!STATUSES.includes(input.status) || !ACTIONS.includes(input.actionTaken ?? 'NONE')) {
      throw new BadRequestException('Choose a valid review status and action.');
    }
    const reviewNote = clean(input.reviewNote, 'Review note', 2000, true);
    if (['ACTION_TAKEN', 'NO_ACTION', 'CLOSED'].includes(input.status) && reviewNote.length < 20) {
      throw new BadRequestException('Record a reasoned decision of at least 20 characters.');
    }
    const current = await this.prisma.contentRightsReport.findUnique({ where: { id: reportId }, select: { id: true } });
    if (!current) throw new NotFoundException('Content-rights report not found.');
    const updated = await this.prisma.contentRightsReport.update({
      where: { id: reportId },
      data: {
        status: input.status, actionTaken: input.actionTaken ?? 'NONE',
        reviewNoteEncrypted: sealSensitiveText(reviewNote), reviewedBy: adminId, reviewedAt: new Date()
      }
    });
    await this.prisma.adminAuditLog.create({
      data: {
        actorUserId: adminId, action: 'CONTENT_RIGHTS_REPORT_REVIEWED',
        resourceType: 'content_rights_report', resourceId: reportId,
        metadata: {
          status: input.status, actionTaken: input.actionTaken ?? 'NONE',
          reviewNoteLength: reviewNote.length
        } as Prisma.InputJsonValue
      }
    });
    return {
      id: updated.id, referenceCode: updated.referenceCode, status: updated.status,
      actionTaken: updated.actionTaken, reviewNote, reviewedBy: updated.reviewedBy,
      reviewedAt: updated.reviewedAt, updatedAt: updated.updatedAt
    };
  }
}
