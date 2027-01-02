import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { openSensitiveText, sealSensitiveText } from '../security/sensitive-encryption.js';
import { WorkerIncidentDto, WorkerIncidentReviewDto, WorkerProtectionInterestDto, WorkerSupportRequestDto, WorkerSupportReviewDto } from './worker-protection.dto.js';

const OPTIONS = [
  { code: 'WORK_ACCIDENT', title: 'Work accident protection', description: 'Explore personal-accident cover for eligible incidents during covered work. Benefits and exclusions depend on an insurer-issued policy.', status: 'PARTNER_REQUIRED', coverageActive: false },
  { code: 'HEALTH_INSURANCE', title: 'Health insurance', description: 'Explore cover for eligible hospitalisation and treatment, subject to policy terms.', status: 'PARTNER_REQUIRED', coverageActive: false },
  { code: 'FAMILY_HEALTH', title: 'Family health protection', description: 'Explore individual or family cover for eligible dependants, subject to insurer underwriting and policy terms.', status: 'PARTNER_REQUIRED', coverageActive: false }
] as const;
type IncidentRow = { id: string; workerUserId: string; workerName?: string; bookingId: string | null; incidentType: string; occurredAt: Date; description: string; locationText: string; assistanceRequired: boolean; status: string; createdAt: Date };

@Injectable()
export class WorkerProtectionService {
  constructor(private readonly prisma: PrismaService) {}
  options() { return OPTIONS; }
  private formatIncident(row: IncidentRow) { return { ...row, description: openSensitiveText(row.description), locationText: openSensitiveText(row.locationText) }; }

  async listForWorker(userId: string) {
    const [interests, incidents, supportCases] = await Promise.all([
      this.prisma.$queryRawUnsafe('SELECT id, product_code AS "productCode", status, consent_version AS "consentVersion", created_at AS "createdAt", updated_at AS "updatedAt" FROM worker_protection_interests WHERE worker_user_id = $1::uuid ORDER BY created_at DESC', userId),
      this.prisma.$queryRawUnsafe('SELECT id, worker_user_id AS "workerUserId", booking_id AS "bookingId", incident_type AS "incidentType", occurred_at AS "occurredAt", description, location_text AS "locationText", assistance_required AS "assistanceRequired", status, created_at AS "createdAt" FROM worker_incidents WHERE worker_user_id = $1::uuid ORDER BY created_at DESC LIMIT 50', userId) as Promise<IncidentRow[]>,
      this.prisma.$queryRawUnsafe('SELECT c.id, c.incident_id AS "incidentId", c.case_type AS "caseType", c.status, c.resolution_note AS "resolutionNote", c.created_at AS "createdAt", c.updated_at AS "updatedAt" FROM worker_support_cases c JOIN worker_incidents i ON i.id = c.incident_id WHERE i.worker_user_id = $1::uuid ORDER BY c.created_at DESC LIMIT 50', userId)
    ]);
    return { interests, incidents: incidents.map((row) => this.formatIncident(row)), supportCases, options: OPTIONS };
  }

  async expressInterest(userId: string, input: WorkerProtectionInterestDto) {
    if (input.consent !== true) throw new BadRequestException('Explicit consent is required to register your interest.');
    const rows = await this.prisma.$queryRawUnsafe('INSERT INTO worker_protection_interests (worker_user_id, product_code, status, consent_version, consent_at) VALUES ($1::uuid, $2, \'WAITLISTED_PARTNER_REQUIRED\', \'worker-protection-v1\', now()) ON CONFLICT (worker_user_id, product_code) DO UPDATE SET consent_version = EXCLUDED.consent_version, consent_at = EXCLUDED.consent_at, updated_at = now() RETURNING id, product_code AS "productCode", status, consent_version AS "consentVersion", created_at AS "createdAt", updated_at AS "updatedAt"', userId, input.productCode) as Array<Record<string, unknown>>;
    return { ...rows[0], coverageActive: false, message: 'Interest recorded. No policy has been issued and no insurance coverage is active.' };
  }

  async reportIncident(userId: string, input: WorkerIncidentDto) {
    const occurred = new Date(input.occurredAt);
    if (!Number.isFinite(occurred.getTime()) || occurred.getTime() > Date.now() + 300000) throw new BadRequestException('Enter a valid incident date and time.');
    if (input.bookingId) {
      const assigned = await this.prisma.booking.findFirst({ where: { id: input.bookingId, workerUserId: userId }, select: { id: true } });
      if (!assigned) throw new ForbiddenException('The booking is not assigned to this worker.');
    }
    const rows = await this.prisma.$queryRawUnsafe('INSERT INTO worker_incidents (worker_user_id, booking_id, incident_type, occurred_at, description, location_text, assistance_required) VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7) RETURNING id, worker_user_id AS "workerUserId", booking_id AS "bookingId", incident_type AS "incidentType", occurred_at AS "occurredAt", description, location_text AS "locationText", assistance_required AS "assistanceRequired", status, created_at AS "createdAt"', userId, input.bookingId ?? null, input.incidentType, occurred, sealSensitiveText(input.description.trim()), sealSensitiveText(String(input.locationText ?? '').trim()), input.assistanceRequired === true) as IncidentRow[];
    return this.formatIncident(rows[0]);
  }

  async requestSupport(userId: string, incidentId: string, input: WorkerSupportRequestDto) {
    const found = await this.prisma.$queryRawUnsafe('SELECT id FROM worker_incidents WHERE id = $1::uuid AND worker_user_id = $2::uuid', incidentId, userId) as Array<{id:string}>;
    if (!found.length) throw new NotFoundException('Incident report not found.');
    const rows = await this.prisma.$queryRawUnsafe('INSERT INTO worker_support_cases (incident_id, case_type, status) VALUES ($1::uuid, $2, \'PENDING_HUMAN_REVIEW\') ON CONFLICT (incident_id, case_type) DO UPDATE SET updated_at = worker_support_cases.updated_at RETURNING id, incident_id AS "incidentId", case_type AS "caseType", status, resolution_note AS "resolutionNote", created_at AS "createdAt"', incidentId, input.caseType ?? 'INSURANCE_GUIDANCE') as Array<Record<string, unknown>>;
    return { ...rows[0], message: 'USEME support case opened. This is not an insurer claim submission.' };
  }

  async adminListIncidents() {
    const rows = await this.prisma.$queryRawUnsafe('SELECT i.id, i.worker_user_id AS "workerUserId", u.display_name AS "workerName", i.booking_id AS "bookingId", i.incident_type AS "incidentType", i.occurred_at AS "occurredAt", i.description, i.location_text AS "locationText", i.assistance_required AS "assistanceRequired", i.status, i.created_at AS "createdAt" FROM worker_incidents i JOIN users u ON u.id = i.worker_user_id ORDER BY i.created_at DESC LIMIT 200') as IncidentRow[];
    return rows.map((row) => this.formatIncident(row));
  }

  async adminReviewIncident(adminId: string, incidentId: string, input: WorkerIncidentReviewDto) {
    const rows = await this.prisma.$queryRawUnsafe('UPDATE worker_incidents SET status = $1, updated_at = now() WHERE id = $2::uuid RETURNING id', input.status, incidentId) as Array<{id:string}>;
    if (!rows.length) throw new NotFoundException('Worker incident not found.');
    await this.prisma.adminAuditLog.create({ data: { actorUserId: adminId, action: 'WORKER_INCIDENT_STATUS_UPDATED', resourceType: 'worker_incident', resourceId: incidentId, metadata: { status: input.status } as Prisma.InputJsonValue } });
    return { id: incidentId, status: input.status };
  }

  async adminListSupportCases() {
    return this.prisma.$queryRawUnsafe('SELECT c.id, c.incident_id AS "incidentId", c.case_type AS "caseType", c.status, c.resolution_note AS "resolutionNote", i.worker_user_id AS "workerUserId", u.display_name AS "workerName", i.incident_type AS "incidentType", c.created_at AS "createdAt" FROM worker_support_cases c JOIN worker_incidents i ON i.id = c.incident_id JOIN users u ON u.id = i.worker_user_id ORDER BY c.created_at DESC LIMIT 200');
  }

  async adminReviewSupportCase(adminId: string, caseId: string, input: WorkerSupportReviewDto) {
    const note = String(input.resolutionNote ?? '').trim();
    if (['RESOLVED', 'CLOSED'].includes(input.status) && note.length < 10) throw new BadRequestException('A meaningful resolution note is required.');
    const rows = await this.prisma.$queryRawUnsafe('UPDATE worker_support_cases SET status = $1, resolution_note = $2, updated_at = now() WHERE id = $3::uuid RETURNING id', input.status, note, caseId) as Array<{id:string}>;
    if (!rows.length) throw new NotFoundException('Worker support case not found.');
    await this.prisma.adminAuditLog.create({ data: { actorUserId: adminId, action: 'WORKER_SUPPORT_CASE_UPDATED', resourceType: 'worker_support_case', resourceId: caseId, metadata: { status: input.status } as Prisma.InputJsonValue } });
    return { id: caseId, status: input.status };
  }
}