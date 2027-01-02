import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { recordAudit, withTransaction } from '../../db/database.mjs';
import { AuthError } from '../auth/service.mjs';

const now = () => new Date().toISOString();
const fail = (message, status = 400) => { throw new AuthError(message, status); };
const text = (value, label, max, required = false) => {
  const result = String(value ?? '').trim();
  if (required && !result) fail(`${label} is required.`);
  if (result.length > max) fail(`${label} is too long.`);
  return result;
};
const PARTNER_TYPES = new Set(['TRAVEL_AGENT','INSURER','HEALTHCARE_PROVIDER','WORKSHOP','SUPPLIER','TRAINING_PROVIDER','RECRUITER','PROPERTY_AGENT','TELEPHONY_PROVIDER','OTHER']);
const PARTNER_DIVISIONS = new Set(['HOME_SERVICES','AUTOMOTIVE','DELIVERY','TRAVEL','POOL_PASSENGER','POOL_GOODS','INSURANCE','HEALTHCARE','TRAINING','RECRUITMENT','REAL_ESTATE','EVENTS','DAILY_NEEDS','OTHER']);
const VERIFY_TYPES = new Set(['IDENTITY','SKILL','PROFESSIONAL_LICENSE','BUSINESS_REGISTRATION','BANK_ACCOUNT','VEHICLE_DOCUMENT']);
const CONSENT_PURPOSES = new Set(['LOCATION_SHARING','MARKETING','AI_MEDIA_ANALYSIS','AI_ASSISTANCE','HEALTH_DATA_PROCESSING','PERSONALIZATION','ANALYTICS']);
const LEDGER_ACCOUNTS = new Set(['PAYMENT_CLEARING','PROVIDER_PAYABLE','PLATFORM_REVENUE','TAX_PAYABLE','REFUND_PAYABLE','PROCESSING_FEE','CUSTOMER_RECEIVABLE','BANK_SETTLEMENT']);
const SUPPORT_STATUSES = new Set(['OPEN','IN_REVIEW','WAITING_FOR_USER','WAITING_FOR_PARTNER','RESOLVED','CLOSED']);
const SAFETY_STATUSES = new Set(['REPORTED','ACKNOWLEDGED','SAFETY_REVIEW','REFERRED_TO_EMERGENCY_SERVICES','FOLLOW_UP','CLOSED']);
const WARRANTY_STATUSES = new Set(['IN_REVIEW','WAITING_FOR_PROVIDER','ACCEPTED','REJECTED','RESOLVED']);

export function createPlatformOperationsService(db, { sensitiveDataKey = '' } = {}) {
  if (!sensitiveDataKey || Buffer.byteLength(sensitiveDataKey, 'utf8') < 32 || /(?:development[_\\s-]?only|change[_\\s-]?before[_\\s-]?production|change[_\\s-]?me|replace[_\\s-]?me|placeholder|example|your[_\\s-]?secret)/i.test(sensitiveDataKey)) throw new Error('A real non-placeholder SENSITIVE_DATA_KEY of at least 32 UTF-8 bytes is required for platform-operations records.');
  const key = createHash('sha256').update(sensitiveDataKey, 'utf8').digest();
  function seal(value) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(String(value ?? ''), 'utf8'), cipher.final()]);
    return `enc:v1:${iv.toString('base64url')}:${cipher.getAuthTag().toString('base64url')}:${encrypted.toString('base64url')}`;
  }
  function open(value) {
    if (!String(value ?? '').startsWith('enc:v1:')) return String(value ?? '');
    const [, version, ivText, tagText, cipherText] = String(value).split(':');
    if (version !== 'v1' || !ivText || !tagText || cipherText === undefined) throw new Error('Encrypted platform record has an unsupported format.');
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivText, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(cipherText, 'base64url')), decipher.final()]).toString('utf8');
  }
  const isAdmin = (userId) => Boolean(db.prepare("SELECT 1 FROM user_roles WHERE user_id=? AND role='admin'").get(userId));
  const canAccessBooking = (userId, bookingId) => Boolean(db.prepare(`SELECT 1 FROM bookings b WHERE b.id=? AND (
    b.customer_user_id=? OR b.worker_user_id=? OR EXISTS (SELECT 1 FROM business_memberships bm WHERE bm.business_id=b.business_id AND bm.user_id=?)
  )`).get(bookingId, userId, userId, userId));

  // Partner network / authorized provider directory.
  function applyPartner(userId, input) {
    const partnerType = text(input.partnerType, 'Partner type', 40, true).toUpperCase();
    const displayName = text(input.displayName, 'Partner name', 140, true);
    const registrationType = text(input.registrationType, 'Registration type', 80);
    const regionCode = text(input.regionCode ?? 'IN', 'Region code', 12, true).toUpperCase();
    const description = text(input.description, 'Description', 800);
    if (!PARTNER_TYPES.has(partnerType)) fail('Choose a supported partner type.');
    const role = db.prepare("SELECT 1 FROM user_roles WHERE user_id=? AND role='business'").get(userId);
    if (!role) fail('A business capability is required to apply as a platform partner.', 403);
    const services = Array.isArray(input.divisions) ? [...new Set(input.divisions.map((v) => String(v).toUpperCase()))] : [];
    if (!services.length || services.length > 8 || services.some((v) => !PARTNER_DIVISIONS.has(v))) fail('Choose one to eight supported marketplace divisions.');
    const existing = db.prepare('SELECT id FROM platform_partners WHERE applicant_user_id=?').get(userId);
    if (existing) fail('This account already has a partner application.', 409);
    const id = randomUUID(); const ts = now();
    withTransaction(db, () => {
      db.prepare(`INSERT INTO platform_partners(id,applicant_user_id,partner_type,display_name,registration_type,region_code,description,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?)`).run(id, userId, partnerType, displayName, registrationType, regionCode, description, ts, ts);
      const insert = db.prepare('INSERT INTO platform_partner_services(partner_id,division_code,created_at) VALUES(?,?,?)');
      services.forEach((division) => insert.run(id, division, ts));
      recordAudit(db, { actorUserId: userId, action: 'PLATFORM_PARTNER_APPLIED', resourceType: 'platform_partner', resourceId: id, metadata: { partnerType, services } });
    });
    return getMyPartner(userId);
  }
  function partnerShape(row) {
    if (!row) return null;
    return { ...row, authorizationConfirmed: Boolean(row.authorizationConfirmed), divisions: db.prepare('SELECT division_code AS divisionCode FROM platform_partner_services WHERE partner_id=? ORDER BY division_code').all(row.id).map((x) => x.divisionCode) };
  }
  function getMyPartner(userId) {
    const row = db.prepare(`SELECT id,partner_type AS partnerType,display_name AS displayName,registration_type AS registrationType,
      region_code AS regionCode,description,status,authorization_confirmed AS authorizationConfirmed,review_note AS reviewNote,created_at AS createdAt,updated_at AS updatedAt
      FROM platform_partners WHERE applicant_user_id=?`).get(userId);
    return partnerShape(row);
  }
  function listMyPartners(userId) { const partner = getMyPartner(userId); return partner ? [partner] : []; }
  function listPublicPartners({ division, regionCode } = {}) {
    const clauses = ["p.status='ACTIVE'", 'p.authorization_confirmed=1']; const values = [];
    if (division) { clauses.push('EXISTS(SELECT 1 FROM platform_partner_services s WHERE s.partner_id=p.id AND s.division_code=?)'); values.push(String(division).toUpperCase()); }
    if (regionCode) { clauses.push('p.region_code=?'); values.push(String(regionCode).toUpperCase()); }
    return db.prepare(`SELECT p.id,p.partner_type AS partnerType,p.display_name AS displayName,p.region_code AS regionCode,p.description
      FROM platform_partners p WHERE ${clauses.join(' AND ')} ORDER BY p.display_name LIMIT 100`).all(...values).map((p) => ({
      ...p, divisions: db.prepare('SELECT division_code AS divisionCode FROM platform_partner_services WHERE partner_id=?').all(p.id).map((x) => x.divisionCode),
    }));
  }
  function adminListPartners() {
    return db.prepare(`SELECT p.id,p.applicant_user_id AS applicantUserId,u.display_name AS applicantName,p.partner_type AS partnerType,
      p.display_name AS displayName,p.registration_type AS registrationType,p.region_code AS regionCode,p.status,
      p.authorization_confirmed AS authorizationConfirmed,p.review_note AS reviewNote,p.created_at AS createdAt
      FROM platform_partners p JOIN users u ON u.id=p.applicant_user_id ORDER BY p.created_at DESC LIMIT 250`).all().map(partnerShape);
  }
  function adminReviewPartner(adminId, partnerId, input) {
    const status = String(input.status ?? '').toUpperCase();
    const reviewNote = text(input.reviewNote, 'Review note', 1000, true);
    const authorizationConfirmed = input.authorizationConfirmed === true;
    if (!['PENDING_REVIEW','VERIFIED','ACTIVE','REJECTED','SUSPENDED'].includes(status)) fail('Choose a valid partner status.');
    if (reviewNote.length < 20) fail('A review note of at least 20 characters is required.');
    const existing = db.prepare('SELECT status FROM platform_partners WHERE id=?').get(partnerId);
    if (!existing) fail('Partner application not found.', 404);
    if (status === 'ACTIVE' && (existing.status !== 'VERIFIED' || !authorizationConfirmed)) fail('Partner must first be verified, and the exact service authorization must be explicitly confirmed.');
    if (status !== 'ACTIVE' && authorizationConfirmed) fail('Authorization may only be confirmed when activating a verified partner.');
    db.prepare(`UPDATE platform_partners SET status=?,authorization_confirmed=?,review_note=?,reviewed_by=?,updated_at=? WHERE id=?`)
      .run(status, authorizationConfirmed ? 1 : 0, reviewNote, adminId, now(), partnerId);
    recordAudit(db, { actorUserId: adminId, action: 'PLATFORM_PARTNER_REVIEWED', resourceType: 'platform_partner', resourceId: partnerId, metadata: { status, authorizationConfirmed, reviewNote } });
    return partnerShape(db.prepare(`SELECT id,partner_type AS partnerType,display_name AS displayName,registration_type AS registrationType,
      region_code AS regionCode,description,status,authorization_confirmed AS authorizationConfirmed,review_note AS reviewNote,created_at AS createdAt,updated_at AS updatedAt FROM platform_partners WHERE id=?`).get(partnerId));
  }

  // Verification workflow is request tracking only; actual identity and licence proof must come from an authorized verifier/private vault.
  function requestVerification(userId, input) {
    const subjectType = String(input.subjectType ?? 'USER').toUpperCase();
    const subjectId = text(input.subjectId ?? userId, 'Subject ID', 80, true);
    const verificationType = String(input.verificationType ?? '').toUpperCase();
    if (!['USER','BUSINESS','PARTNER'].includes(subjectType) || !VERIFY_TYPES.has(verificationType)) fail('Choose a supported verification subject and type.');
    if (subjectType === 'USER' && subjectId !== userId) fail('You can only request verification for your own account.', 403);
    if (subjectType === 'BUSINESS' && !db.prepare('SELECT 1 FROM business_memberships WHERE business_id=? AND user_id=?').get(subjectId, userId)) fail('You are not a member of this business.', 403);
    if (subjectType === 'PARTNER' && !db.prepare('SELECT 1 FROM platform_partners WHERE id=? AND applicant_user_id=?').get(subjectId, userId)) fail('You do not own this partner application.', 403);
    const evidenceReference = text(input.evidenceReference, 'Private evidence reference', 220);
    if (evidenceReference && !/^vault:\/\/[A-Za-z0-9/_-]{10,200}$/.test(evidenceReference)) fail('Evidence must be an opaque reference issued by the configured private document vault. Raw document URLs are not accepted.');
    const id = randomUUID(); const ts = now();
    db.prepare(`INSERT INTO verification_cases(id,subject_type,subject_id,verification_type,status,evidence_reference,created_at,updated_at)
      VALUES(?,?,?,?, 'PENDING_REVIEW',?,?,?)`).run(id, subjectType, subjectId, verificationType, evidenceReference || null, ts, ts);
    recordAudit(db, { actorUserId: userId, action: 'VERIFICATION_REQUESTED', resourceType: 'verification_case', resourceId: id, metadata: { subjectType, verificationType, evidenceProvided: Boolean(evidenceReference) } });
    return db.prepare(`SELECT id,subject_type AS subjectType,subject_id AS subjectId,verification_type AS verificationType,status,review_note AS reviewNote,created_at AS createdAt FROM verification_cases WHERE id=?`).get(id);
  }
  function listMyVerifications(userId) {
    const rows = db.prepare('SELECT * FROM verification_cases ORDER BY created_at DESC LIMIT 500').all();
    return rows.filter((row) => (row.subject_type === 'USER' && row.subject_id === userId)
      || (row.subject_type === 'BUSINESS' && db.prepare('SELECT 1 FROM business_memberships WHERE business_id=? AND user_id=?').get(row.subject_id, userId))
      || (row.subject_type === 'PARTNER' && db.prepare('SELECT 1 FROM platform_partners WHERE id=? AND applicant_user_id=?').get(row.subject_id, userId)))
      .map((row) => ({ id: row.id, subjectType: row.subject_type, subjectId: row.subject_id, verificationType: row.verification_type, status: row.status, reviewNote: row.review_note, createdAt: row.created_at, reviewedAt: row.reviewed_at }));
  }
  function adminListVerifications() {
    return db.prepare(`SELECT v.id,v.subject_type AS subjectType,v.subject_id AS subjectId,v.verification_type AS verificationType,v.status,
      v.review_note AS reviewNote,v.evidence_reference AS evidenceReference,v.created_at AS createdAt,u.display_name AS applicantName
      FROM verification_cases v LEFT JOIN platform_partners p ON v.subject_type='PARTNER' AND p.id=v.subject_id
      LEFT JOIN users u ON u.id=CASE WHEN v.subject_type='USER' THEN v.subject_id WHEN v.subject_type='PARTNER' THEN p.applicant_user_id ELSE NULL END
      ORDER BY v.created_at LIMIT 300`).all();
  }
  function adminReviewVerification(adminId, verificationId, input) {
    const status = String(input.status ?? '').toUpperCase(); const reviewNote = text(input.reviewNote, 'Review note', 1000, true);
    if (!['NEEDS_MORE_INFO','VERIFIED','REJECTED','EXPIRED'].includes(status)) fail('Choose a valid verification decision.');
    if (reviewNote.length < 12) fail('A meaningful review note is required.');
    const current = db.prepare('SELECT evidence_reference AS evidenceReference FROM verification_cases WHERE id=?').get(verificationId);
    if (!current) fail('Verification request not found.', 404);
    if (status === 'VERIFIED' && (!current.evidenceReference || input.evidenceChecked !== true)) fail('Verification cannot be marked verified without a private-vault evidence reference and explicit evidence review.');
    db.prepare('UPDATE verification_cases SET status=?,review_note=?,reviewed_by=?,reviewed_at=?,updated_at=? WHERE id=?')
      .run(status, reviewNote, adminId, now(), now(), verificationId);
    recordAudit(db, { actorUserId: adminId, action: 'VERIFICATION_REVIEWED', resourceType: 'verification_case', resourceId: verificationId, metadata: { status, evidenceChecked: input.evidenceChecked === true, reviewNote } });
    return db.prepare('SELECT id,status,review_note AS reviewNote,reviewed_at AS reviewedAt FROM verification_cases WHERE id=?').get(verificationId);
  }

  // Human support cases; private narrative and messages are encrypted at rest.
  function createSupportCase(userId, input) {
    const bookingId = text(input.bookingId, 'Booking ID', 80);
    if (bookingId && !canAccessBooking(userId, bookingId)) fail('You cannot open a case against this booking.', 403);
    const divisionCode = text(input.divisionCode ?? 'GENERAL', 'Division', 40, true).toUpperCase();
    const caseType = text(input.caseType ?? 'GENERAL_QUESTION', 'Case type', 50, true).toUpperCase();
    const subject = text(input.subject, 'Subject', 140, true);
    const description = text(input.description, 'Description', 4000, true);
    const priority = String(input.priority ?? 'NORMAL').toUpperCase();
    if (!['LOW','NORMAL','HIGH','URGENT'].includes(priority)) fail('Choose a valid support priority.');
    const id = randomUUID(); const ts = now();
    db.prepare(`INSERT INTO support_cases(id,requester_user_id,booking_id,division_code,case_type,subject,description_encrypted,priority,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).run(id, userId, bookingId || null, divisionCode, caseType, subject, seal(description), priority, ts, ts);
    recordAudit(db, { actorUserId: userId, action: 'SUPPORT_CASE_CREATED', resourceType: 'support_case', resourceId: id, metadata: { divisionCode, caseType, bookingLinked: Boolean(bookingId) } });
    return getSupportCase(id, userId, false);
  }
  function getSupportCase(caseId, userId, admin = false) {
    const row = db.prepare(`SELECT c.*,u.display_name AS requesterName FROM support_cases c JOIN users u ON u.id=c.requester_user_id WHERE c.id=?`).get(caseId);
    if (!row) fail('Support case not found.', 404);
    if (!admin && row.requester_user_id !== userId) fail('You cannot access this support case.', 403);
    const messages = db.prepare(`SELECT m.id,m.author_user_id AS authorUserId,u.display_name AS authorName,m.body_encrypted,m.is_internal AS isInternal,m.created_at AS createdAt
      FROM support_case_messages m JOIN users u ON u.id=m.author_user_id WHERE m.case_id=? ORDER BY m.created_at`).all(caseId)
      .filter((m) => admin || !m.isInternal)
      .map((m) => ({ id: m.id, authorUserId: m.authorUserId, authorName: m.authorName, body: open(m.body_encrypted), internal: Boolean(m.isInternal), createdAt: m.createdAt }));
    return { id: row.id, requesterUserId: row.requester_user_id, requesterName: row.requesterName, bookingId: row.booking_id,
      divisionCode: row.division_code, caseType: row.case_type, subject: row.subject, description: open(row.description_encrypted),
      priority: row.priority, status: row.status, resolutionSummary: open(row.resolution_summary), createdAt: row.created_at, updatedAt: row.updated_at, messages };
  }
  function listMySupportCases(userId) {
    return db.prepare('SELECT id FROM support_cases WHERE requester_user_id=? ORDER BY created_at DESC LIMIT 100').all(userId).map((r) => getSupportCase(r.id, userId, false));
  }
  function addSupportMessage(userId, caseId, input) {
    const row = db.prepare('SELECT requester_user_id FROM support_cases WHERE id=?').get(caseId);
    if (!row) fail('Support case not found.', 404);
    const admin = isAdmin(userId);
    if (!admin && row.requester_user_id !== userId) fail('You cannot reply to this support case.', 403);
    const body = text(input.body, 'Message', 4000, true);
    const internal = admin && input.internal === true;
    const id = randomUUID(); const ts = now();
    db.prepare('INSERT INTO support_case_messages(id,case_id,author_user_id,body_encrypted,is_internal,created_at) VALUES(?,?,?,?,?,?)')
      .run(id, caseId, userId, seal(body), internal ? 1 : 0, ts);
    db.prepare("UPDATE support_cases SET status=CASE WHEN status IN ('RESOLVED','CLOSED') THEN 'OPEN' ELSE status END,updated_at=? WHERE id=?").run(ts, caseId);
    recordAudit(db, { actorUserId: userId, action: 'SUPPORT_MESSAGE_ADDED', resourceType: 'support_case', resourceId: caseId, metadata: { internal } });
    return getSupportCase(caseId, userId, admin);
  }
  function adminListSupportCases() {
    return db.prepare('SELECT id FROM support_cases ORDER BY CASE priority WHEN \'URGENT\' THEN 0 WHEN \'HIGH\' THEN 1 ELSE 2 END,created_at DESC LIMIT 300').all().map((r) => getSupportCase(r.id, null, true));
  }
  function adminUpdateSupportCase(adminId, caseId, input) {
    const status = String(input.status ?? '').toUpperCase(); const resolutionSummary = text(input.resolutionSummary, 'Resolution summary', 1200);
    if (!SUPPORT_STATUSES.has(status)) fail('Choose a valid support status.');
    if (['RESOLVED','CLOSED'].includes(status) && resolutionSummary.length < 12) fail('A resolution summary is required before resolving or closing a case.');
    const result = db.prepare('UPDATE support_cases SET status=?,resolution_summary=?,assigned_admin_user_id=?,updated_at=? WHERE id=?')
      .run(status, resolutionSummary ? seal(resolutionSummary) : '', adminId, now(), caseId);
    if (!result.changes) fail('Support case not found.', 404);
    recordAudit(db, { actorUserId: adminId, action: 'SUPPORT_CASE_UPDATED', resourceType: 'support_case', resourceId: caseId, metadata: { status, resolutionNoteLength: resolutionSummary.length } });
    return getSupportCase(caseId, adminId, true);
  }

  // Cross-division safety reporting. It does not contact emergency services by itself.
  function createSafetyIncident(userId, input) {
    const bookingId = text(input.bookingId, 'Booking ID', 80);
    if (bookingId && !canAccessBooking(userId, bookingId)) fail('You cannot report against this booking.', 403);
    const incidentType = String(input.incidentType ?? '').toUpperCase();
    const severity = String(input.severity ?? 'MEDIUM').toUpperCase();
    const divisionCode = text(input.divisionCode ?? 'GENERAL', 'Division', 40, true).toUpperCase();
    const occurredAt = text(input.occurredAt ?? now(), 'Incident time', 40, true);
    if (!['INJURY','ROAD_ACCIDENT','HARASSMENT','THREAT','THEFT','PROPERTY_DAMAGE','UNSAFE_WORK','MEDICAL_EMERGENCY','OTHER'].includes(incidentType)) fail('Choose a valid incident type.');
    if (!['LOW','MEDIUM','HIGH','CRITICAL'].includes(severity)) fail('Choose a valid severity.');
    if (!Number.isFinite(Date.parse(occurredAt)) || Date.parse(occurredAt) > Date.now() + 5 * 60_000) fail('Incident time is invalid.');
    const details = text(input.details, 'Incident details', 4000, true);
    const location = text(input.location, 'Incident location', 500);
    const immediate = input.immediateAssistanceRequested === true;
    const id = randomUUID(); const ts = now();
    db.prepare(`INSERT INTO safety_incidents(id,reporter_user_id,booking_id,division_code,incident_type,severity,occurred_at,details_encrypted,location_encrypted,immediate_assistance_requested,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, userId, bookingId || null, divisionCode, incidentType, severity, new Date(occurredAt).toISOString(), seal(details), seal(location), immediate ? 1 : 0, ts, ts);
    recordAudit(db, { actorUserId: userId, action: 'SAFETY_INCIDENT_REPORTED', resourceType: 'safety_incident', resourceId: id, metadata: { severity, incidentType, immediateAssistanceRequested: immediate, bookingLinked: Boolean(bookingId) } });
    return { id, incidentType, severity, status: 'REPORTED', immediateAssistanceRequested: immediate, createdAt: ts, emergencyServicesContacted: false };
  }
  function listMySafetyIncidents(userId) {
    return db.prepare(`SELECT id,booking_id AS bookingId,division_code AS divisionCode,incident_type AS incidentType,severity,occurred_at AS occurredAt,
      immediate_assistance_requested AS immediateAssistanceRequested,status,created_at AS createdAt FROM safety_incidents WHERE reporter_user_id=? ORDER BY created_at DESC`).all(userId).map((r) => ({ ...r, immediateAssistanceRequested: Boolean(r.immediateAssistanceRequested) }));
  }
  function adminListSafetyIncidents() {
    return db.prepare(`SELECT s.id,s.reporter_user_id AS reporterUserId,u.display_name AS reporterName,s.booking_id AS bookingId,s.division_code AS divisionCode,
      s.incident_type AS incidentType,s.severity,s.occurred_at AS occurredAt,s.immediate_assistance_requested AS immediateAssistanceRequested,s.status,s.created_at AS createdAt
      FROM safety_incidents s JOIN users u ON u.id=s.reporter_user_id ORDER BY CASE s.severity WHEN 'CRITICAL' THEN 0 WHEN 'HIGH' THEN 1 ELSE 2 END,s.created_at DESC LIMIT 300`).all().map((r) => ({ ...r, immediateAssistanceRequested: Boolean(r.immediateAssistanceRequested) }));
  }
  function adminGetSafetyIncident(incidentId) {
    const row = db.prepare(`SELECT s.*,u.display_name AS reporterName FROM safety_incidents s JOIN users u ON u.id=s.reporter_user_id WHERE s.id=?`).get(incidentId);
    if (!row) fail('Safety incident not found.', 404);
    return { id: row.id, reporterUserId: row.reporter_user_id, reporterName: row.reporterName, bookingId: row.booking_id, divisionCode: row.division_code,
      incidentType: row.incident_type, severity: row.severity, occurredAt: row.occurred_at, details: open(row.details_encrypted), location: open(row.location_encrypted), reviewNote: open(row.review_note_encrypted),
      immediateAssistanceRequested: Boolean(row.immediate_assistance_requested), status: row.status, createdAt: row.created_at };
  }
  function adminUpdateSafetyIncident(adminId, incidentId, input) {
    const status = String(input.status ?? '').toUpperCase(); const note = text(input.note, 'Safety review note', 800, true);
    if (!SAFETY_STATUSES.has(status)) fail('Choose a valid safety incident status.');
    const result = db.prepare('UPDATE safety_incidents SET status=?,assigned_admin_user_id=?,review_note_encrypted=?,updated_at=? WHERE id=?').run(status, adminId, seal(note), now(), incidentId);
    if (!result.changes) fail('Safety incident not found.', 404);
    recordAudit(db, { actorUserId: adminId, action: 'SAFETY_INCIDENT_UPDATED', resourceType: 'safety_incident', resourceId: incidentId, metadata: { status, noteLength: note.length } });
    return adminGetSafetyIncident(incidentId);
  }

  // Consent ledger and data-rights requests. Deletion is never automatic because statutory/financial retention may apply.
  function listConsents(userId) {
    const rows = db.prepare('SELECT purpose_code AS purposeCode,granted,notice_version AS noticeVersion,created_at AS createdAt FROM privacy_consent_events WHERE user_id=? ORDER BY created_at DESC').all(userId);
    const latest = new Map();
    for (const row of rows) if (!latest.has(row.purposeCode)) latest.set(row.purposeCode, { ...row, granted: Boolean(row.granted) });
    return [...latest.values()];
  }
  function setConsent(userId, purposeInput, input) {
    const purposeCode = String(purposeInput ?? '').toUpperCase();
    if (!CONSENT_PURPOSES.has(purposeCode)) fail('Unknown consent purpose.');
    if (typeof input.granted !== 'boolean') fail('Consent must be explicitly granted or withdrawn.');
    const noticeVersion = text(input.noticeVersion, 'Notice version', 40, true);
    if (!/^\d{4}-\d{2}(?:\.\d+)?$/.test(noticeVersion)) fail('Notice version must use a version such as 2026-12 or 2026-12.1.');
    const id = randomUUID(); const ts = now();
    db.prepare('INSERT INTO privacy_consent_events(id,user_id,purpose_code,granted,notice_version,created_at) VALUES(?,?,?,?,?,?)')
      .run(id, userId, purposeCode, input.granted ? 1 : 0, noticeVersion, ts);
    recordAudit(db, { actorUserId: userId, action: input.granted ? 'PRIVACY_CONSENT_GRANTED' : 'PRIVACY_CONSENT_WITHDRAWN', resourceType: 'privacy_consent', resourceId: id, metadata: { purposeCode, noticeVersion } });
    return { id, purposeCode, granted: input.granted, noticeVersion, createdAt: ts };
  }
  function createPrivacyRequest(userId, input) {
    const requestType = String(input.requestType ?? '').toUpperCase();
    if (!['DATA_EXPORT','ACCOUNT_DELETION'].includes(requestType)) fail('Choose DATA_EXPORT or ACCOUNT_DELETION.');
    const reason = text(input.reason, 'Reason', 1000);
    const duplicate = db.prepare("SELECT id FROM privacy_requests WHERE user_id=? AND request_type=? AND status IN ('PENDING_REVIEW','IN_REVIEW','ON_HOLD_LEGAL_RETENTION','APPROVED_FOR_ERASURE')").get(userId, requestType);
    if (duplicate) fail('A request of this type is already being processed.', 409);
    const id = randomUUID(); const ts = now();
    db.prepare('INSERT INTO privacy_requests(id,user_id,request_type,reason_encrypted,created_at,updated_at) VALUES(?,?,?,?,?,?)')
      .run(id, userId, requestType, seal(reason), ts, ts);
    recordAudit(db, { actorUserId: userId, action: 'PRIVACY_REQUEST_CREATED', resourceType: 'privacy_request', resourceId: id, metadata: { requestType } });
    return { id, requestType, status: 'PENDING_REVIEW', createdAt: ts, note: requestType === 'ACCOUNT_DELETION' ? 'Deletion requires a retention and legal-hold review; this request does not immediately erase records.' : 'Use the account export endpoint to download the core account data currently available.' };
  }
  function listMyPrivacyRequests(userId) {
    return db.prepare('SELECT id,request_type AS requestType,status,resolution_note AS resolutionNote,created_at AS createdAt,updated_at AS updatedAt FROM privacy_requests WHERE user_id=? ORDER BY created_at DESC').all(userId);
  }
  function getPrivacyExport(userId) {
    const user = db.prepare('SELECT id,email,display_name AS displayName,preferred_language AS preferredLanguage,created_at AS createdAt,status FROM users WHERE id=?').get(userId);
    if (!user) fail('Account not found.', 404);
    const roles = db.prepare('SELECT role FROM user_roles WHERE user_id=? ORDER BY role').all(userId).map((r) => r.role);
    const bookings = db.prepare(`SELECT id,title,description,status,urgency,currency,agreed_amount_paise AS agreedAmountPaise,created_at AS createdAt,updated_at AS updatedAt
      FROM bookings WHERE customer_user_id=? OR worker_user_id=? ORDER BY created_at DESC LIMIT 2000`).all(userId,userId);
    const reviews = db.prepare('SELECT booking_id AS bookingId,overall_rating AS overallRating,comment,status,created_at AS createdAt FROM reviews WHERE reviewer_user_id=? ORDER BY created_at DESC').all(userId);
    return { generatedAt: now(), scope: 'CORE_ACCOUNT_EXPORT', user, roles, bookings, reviews, consents: db.prepare('SELECT purpose_code AS purposeCode,granted,notice_version AS noticeVersion,created_at AS createdAt FROM privacy_consent_events WHERE user_id=? ORDER BY created_at').all(userId).map((r) => ({ ...r, granted: Boolean(r.granted) })), privacyRequests: listMyPrivacyRequests(userId), excluded: ['Raw identity documents and vault files', 'Payment credentials', 'Other users’ private data', 'Full media binaries', 'Records retained by independent payment, insurer or travel partners'] };
  }
  function adminListPrivacyRequests() {
    return db.prepare(`SELECT p.id,p.user_id AS userId,u.display_name AS userName,p.request_type AS requestType,p.status,p.resolution_note AS resolutionNote,p.created_at AS createdAt
      FROM privacy_requests p JOIN users u ON u.id=p.user_id ORDER BY p.created_at LIMIT 300`).all();
  }
  function adminUpdatePrivacyRequest(adminId, requestId, input) {
    const status = String(input.status ?? '').toUpperCase(); const resolutionNote = text(input.resolutionNote, 'Resolution note', 1200, true);
    if (!['IN_REVIEW','ON_HOLD_LEGAL_RETENTION','APPROVED_FOR_ERASURE','FULFILLED','REJECTED'].includes(status)) fail('Choose a valid privacy request status.');
    if (resolutionNote.length < 12) fail('A meaningful resolution note is required.');
    const current = db.prepare('SELECT request_type AS requestType FROM privacy_requests WHERE id=?').get(requestId);
    if (!current) fail('Privacy request not found.', 404);
    if (current.requestType === 'ACCOUNT_DELETION' && status === 'FULFILLED') fail('Deletion cannot be marked fulfilled until an approved erasure job and retention exception report are integrated.');
    if (current.requestType === 'DATA_EXPORT' && status === 'APPROVED_FOR_ERASURE') fail('A data-export request cannot be approved for erasure.');
    db.prepare('UPDATE privacy_requests SET status=?,resolution_note=?,reviewed_by=?,updated_at=? WHERE id=?').run(status,resolutionNote,adminId,now(),requestId);
    recordAudit(db, { actorUserId: adminId, action: 'PRIVACY_REQUEST_REVIEWED', resourceType: 'privacy_request', resourceId: requestId, metadata: { status, resolutionNoteLength: resolutionNote.length } });
    return db.prepare('SELECT id,status,resolution_note AS resolutionNote,updated_at AS updatedAt FROM privacy_requests WHERE id=?').get(requestId);
  }

  // Provider-issued service warranties and claims.
  function issueWarranty(providerUserId, bookingId, input) {
    const booking = db.prepare("SELECT id,customer_user_id AS customerUserId,worker_user_id AS workerUserId,status,updated_at AS completedAt FROM bookings WHERE id=?").get(bookingId);
    if (!booking) fail('Booking not found.', 404);
    if (booking.workerUserId !== providerUserId) fail('Only the assigned provider can issue this warranty.', 403);
    if (booking.status !== 'COMPLETED') fail('A warranty can only be registered after the booking is completed.', 409);
    if (db.prepare('SELECT 1 FROM service_warranties WHERE booking_id=?').get(bookingId)) fail('A warranty has already been registered for this booking.', 409);
    const title = text(input.title, 'Warranty title', 140, true); const terms = text(input.terms, 'Warranty terms and exclusions', 2000, true);
    const durationDays = Number(input.durationDays);
    if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 730) fail('Warranty duration must be between 1 and 730 days.');
    const startsAt = now(); const expiresAt = new Date(Date.now() + durationDays * 86400_000).toISOString(); const id = randomUUID();
    db.prepare(`INSERT INTO service_warranties(id,booking_id,customer_user_id,provider_user_id,title,terms,starts_at,expires_at,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).run(id,bookingId,booking.customerUserId,providerUserId,title,terms,startsAt,expiresAt,startsAt,startsAt);
    recordAudit(db, { actorUserId: providerUserId, action: 'SERVICE_WARRANTY_ISSUED', resourceType: 'service_warranty', resourceId: id, metadata: { bookingId, durationDays } });
    return getWarranty(id, providerUserId);
  }
  function getWarranty(warrantyId, userId) {
    const row = db.prepare(`SELECT w.*,b.title AS bookingTitle FROM service_warranties w JOIN bookings b ON b.id=w.booking_id WHERE w.id=?`).get(warrantyId);
    if (!row) fail('Warranty not found.', 404);
    if (![row.customer_user_id,row.provider_user_id].includes(userId) && !isAdmin(userId)) fail('You cannot access this warranty.', 403);
    return { id: row.id, bookingId: row.booking_id, bookingTitle: row.bookingTitle, customerUserId: row.customer_user_id, providerUserId: row.provider_user_id,
      title: row.title, terms: row.terms, startsAt: row.starts_at, expiresAt: row.expires_at, status: Date.parse(row.expires_at) < Date.now() && row.status === 'ACTIVE' ? 'EXPIRED' : row.status };
  }
  function listMyWarranties(userId) {
    return db.prepare('SELECT id FROM service_warranties WHERE customer_user_id=? OR provider_user_id=? ORDER BY created_at DESC').all(userId,userId).map((r) => getWarranty(r.id,userId));
  }
  function createWarrantyClaim(userId, warrantyId, input) {
    const warranty = db.prepare('SELECT * FROM service_warranties WHERE id=?').get(warrantyId);
    if (!warranty) fail('Warranty not found.', 404);
    if (warranty.customer_user_id !== userId) fail('Only the customer on this booking can open a warranty claim.', 403);
    if (warranty.status !== 'ACTIVE' || Date.parse(warranty.expires_at) < Date.now()) fail('This warranty is no longer active.', 409);
    const description = text(input.description, 'Claim description', 3000, true);
    const duplicate = db.prepare("SELECT id FROM warranty_claims WHERE warranty_id=? AND status NOT IN ('REJECTED','RESOLVED')").get(warrantyId);
    if (duplicate) fail('An active claim is already open for this warranty.', 409);
    const id = randomUUID(); const ts = now();
    db.prepare('INSERT INTO warranty_claims(id,warranty_id,requester_user_id,description_encrypted,created_at,updated_at) VALUES(?,?,?,?,?,?)')
      .run(id,warrantyId,userId,seal(description),ts,ts);
    recordAudit(db, { actorUserId: userId, action: 'WARRANTY_CLAIM_CREATED', resourceType: 'warranty_claim', resourceId: id, metadata: { warrantyId } });
    return getWarrantyClaim(id,userId);
  }
  function getWarrantyClaim(claimId,userId,admin=false) {
    const row = db.prepare(`SELECT c.*,w.provider_user_id AS providerUserId,w.customer_user_id AS customerUserId,w.booking_id AS bookingId,u.display_name AS requesterName
      FROM warranty_claims c JOIN service_warranties w ON w.id=c.warranty_id JOIN users u ON u.id=c.requester_user_id WHERE c.id=?`).get(claimId);
    if (!row) fail('Warranty claim not found.',404);
    if (!admin && ![row.providerUserId,row.customerUserId].includes(userId)) fail('You cannot access this warranty claim.',403);
    return { id: row.id,warrantyId:row.warranty_id,bookingId:row.bookingId,requesterUserId:row.requester_user_id,requesterName:row.requesterName,
      description:open(row.description_encrypted),providerResponse:open(row.provider_response_encrypted),status:row.status,resolutionNote:open(row.resolution_note),createdAt:row.created_at,updatedAt:row.updated_at };
  }
  function addWarrantyProviderResponse(userId, claimId, input) {
    const row = db.prepare(`SELECT w.provider_user_id AS providerUserId FROM warranty_claims c JOIN service_warranties w ON w.id=c.warranty_id WHERE c.id=?`).get(claimId);
    if (!row) fail('Warranty claim not found.',404);
    if (row.providerUserId !== userId) fail('Only the original provider can respond to this claim.',403);
    const response = text(input.response,'Provider response',2000,true);
    db.prepare("UPDATE warranty_claims SET provider_response_encrypted=?,status='IN_REVIEW',updated_at=? WHERE id=? AND status IN ('OPEN','WAITING_FOR_PROVIDER','IN_REVIEW')")
      .run(seal(response),now(),claimId);
    recordAudit(db,{actorUserId:userId,action:'WARRANTY_PROVIDER_RESPONDED',resourceType:'warranty_claim',resourceId:claimId});
    return getWarrantyClaim(claimId,userId);
  }
  function adminListWarrantyClaims() {
    return db.prepare('SELECT id FROM warranty_claims ORDER BY created_at DESC LIMIT 300').all().map((r)=>getWarrantyClaim(r.id,null,true));
  }
  function adminUpdateWarrantyClaim(adminId, claimId, input) {
    const status = String(input.status ?? '').toUpperCase(); const resolutionNote = text(input.resolutionNote,'Resolution note',1200);
    if (!WARRANTY_STATUSES.has(status)) fail('Choose a valid warranty claim status.');
    if (['ACCEPTED','REJECTED','RESOLVED'].includes(status) && resolutionNote.length < 12) fail('A resolution note is required for the final decision.');
    const result = db.prepare('UPDATE warranty_claims SET status=?,resolution_note=?,reviewed_by=?,updated_at=? WHERE id=?').run(status,resolutionNote ? seal(resolutionNote) : '',adminId,now(),claimId);
    if (!result.changes) fail('Warranty claim not found.',404);
    recordAudit(db,{actorUserId:adminId,action:'WARRANTY_CLAIM_REVIEWED',resourceType:'warranty_claim',resourceId:claimId,metadata:{status,resolutionNoteLength:resolutionNote.length}});
    return getWarrantyClaim(claimId,adminId,true);
  }

  // Double-entry accounting records. Only verified external gateway events should be posted by production webhooks.
  function createLedgerJournal(adminId, input) {
    const idempotencyKey = text(input.idempotencyKey,'Idempotency key',100,true);
    const externalReference = text(input.externalReference,'External payment/settlement reference',160,true);
    const sourceType = String(input.sourceType ?? '').toUpperCase();
    const description = text(input.description,'Journal description',500,true);
    const currency = String(input.currency ?? 'INR').toUpperCase();
    if (!['PAYMENT_CAPTURE','REFUND','PAYOUT','FEE','ADJUSTMENT'].includes(sourceType)) fail('Choose a supported ledger source type.');
    if (!/^[A-Z]{3}$/.test(currency)) fail('Currency must be an ISO 4217 code.');
    if (sourceType !== 'ADJUSTMENT' && !/^([A-Z0-9][A-Z0-9._:/-]{3,159})$/i.test(externalReference)) fail('External reference format is invalid.');
    if (sourceType === 'ADJUSTMENT' && text(input.authorizationNote,'Adjustment authorization note',800,true).length < 20) fail('Manual adjustments require a detailed authorization note.');
    if (!Array.isArray(input.entries) || input.entries.length < 2 || input.entries.length > 20) fail('A journal requires between 2 and 20 entries.');
    const entries = input.entries.map((entry) => {
      const accountCode = String(entry.accountCode ?? '').toUpperCase(); const direction = String(entry.direction ?? '').toUpperCase();
      const amountPaise = Number(entry.amountPaise); const userId = text(entry.userId,'Related user ID',80);
      if (!LEDGER_ACCOUNTS.has(accountCode) || !['DEBIT','CREDIT'].includes(direction) || !Number.isSafeInteger(amountPaise) || amountPaise <= 0) fail('Each ledger entry must contain a valid account, direction and positive paise amount.');
      if (userId && !db.prepare('SELECT 1 FROM users WHERE id=?').get(userId)) fail('A related ledger user does not exist.',404);
      return { accountCode,direction,amountPaise,userId:userId||null };
    });
    const debit = entries.filter((e)=>e.direction==='DEBIT').reduce((sum,e)=>sum+e.amountPaise,0);
    const credit = entries.filter((e)=>e.direction==='CREDIT').reduce((sum,e)=>sum+e.amountPaise,0);
    if (!debit || debit !== credit || !Number.isSafeInteger(debit)) fail('Ledger journal must balance exactly: total debits must equal total credits.');
    const authorizationNote = sourceType === 'ADJUSTMENT' ? text(input.authorizationNote,'Adjustment authorization note',800,true) : '';
    const canonicalEntries = [...entries].sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
    const requestHash = createHash('sha256').update(JSON.stringify({sourceType,externalReference,currency,description,authorizationNote,entries:canonicalEntries})).digest('hex');
    const duplicate = db.prepare('SELECT id,request_hash AS requestHash FROM ledger_journals WHERE idempotency_key=?').get(idempotencyKey);
    if (duplicate) {
      if (!duplicate.requestHash || duplicate.requestHash !== requestHash) fail('This idempotency key was already used for a different ledger payload. Use the original request or a new unique external reference.',409);
      return { ...getLedgerJournal(duplicate.id), duplicate: true, accountingRecordOnly: true, paymentProcessed: false };
    }
    const sameExternalEvent = db.prepare('SELECT id FROM ledger_journals WHERE source_type=? AND external_reference=?').get(sourceType,externalReference);
    if (sameExternalEvent) fail('This external transaction reference has already been recorded for this ledger source type.',409);
    const id = randomUUID(); const ts = now();
    withTransaction(db,()=>{
      db.prepare('INSERT INTO ledger_journals(id,idempotency_key,request_hash,authorization_note_encrypted,source_type,external_reference,currency,description,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(id,idempotencyKey,requestHash,authorizationNote ? seal(authorizationNote) : '',sourceType,externalReference,currency,description,adminId,ts);
      const insert=db.prepare('INSERT INTO ledger_entries(id,journal_id,account_code,user_id,direction,amount_paise,currency,created_at) VALUES(?,?,?,?,?,?,?,?)');
      entries.forEach((e)=>insert.run(randomUUID(),id,e.accountCode,e.userId,e.direction,e.amountPaise,currency,ts));
      recordAudit(db,{actorUserId:adminId,action:'LEDGER_JOURNAL_RECORDED',resourceType:'ledger_journal',resourceId:id,metadata:{sourceType,externalReference,currency,debitPaise:debit,entryCount:entries.length,authorizationNoteLength:authorizationNote.length}});
    });
    return { ...getLedgerJournal(id), duplicate:false, accountingRecordOnly:true, paymentProcessed:false };
  }
  function getLedgerJournal(journalId) {
    const row=db.prepare('SELECT id,source_type AS sourceType,external_reference AS externalReference,currency,description,authorization_note_encrypted AS authorizationNoteEncrypted,created_at AS createdAt FROM ledger_journals WHERE id=?').get(journalId);
    if (!row) fail('Ledger journal not found.',404);
    row.authorizationNote = row.authorizationNoteEncrypted ? open(row.authorizationNoteEncrypted) : '';
    delete row.authorizationNoteEncrypted;
    const entries=db.prepare('SELECT account_code AS accountCode,user_id AS userId,direction,amount_paise AS amountPaise,currency FROM ledger_entries WHERE journal_id=? ORDER BY created_at,id').all(journalId);
    return {...row,entries};
  }
  function adminListLedgerJournals() {
    return db.prepare('SELECT id FROM ledger_journals ORDER BY created_at DESC LIMIT 300').all().map((r)=>getLedgerJournal(r.id));
  }
  function getMyLedger(userId) {
    return db.prepare(`SELECT e.id,e.account_code AS accountCode,e.direction,e.amount_paise AS amountPaise,e.currency,e.created_at AS createdAt,
      j.source_type AS sourceType,j.external_reference AS externalReference,j.description FROM ledger_entries e JOIN ledger_journals j ON j.id=e.journal_id
      WHERE e.user_id=? ORDER BY e.created_at DESC LIMIT 500`).all(userId);
  }

  function analytics() {
    const created = db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE created_at>=datetime('now','-30 days')").get().n;
    const completed = db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE status='COMPLETED' AND updated_at>=datetime('now','-30 days')").get().n;
    const cancelled = db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE status='CANCELLED' AND updated_at>=datetime('now','-30 days')").get().n;
    const firstResponses = db.prepare(`SELECT AVG((julianday(first_offer.created_at)-julianday(b.created_at))*1440) AS averageMinutes FROM bookings b
      JOIN (SELECT booking_id,MIN(created_at) AS created_at FROM booking_offers GROUP BY booking_id) first_offer ON first_offer.booking_id=b.id
      WHERE b.created_at>=datetime('now','-30 days')`).get().averageMinutes;
    const supportOpen = db.prepare("SELECT COUNT(*) AS n FROM support_cases WHERE status NOT IN ('RESOLVED','CLOSED')").get().n;
    const safetyOpen = db.prepare("SELECT COUNT(*) AS n FROM safety_incidents WHERE status NOT IN ('CLOSED')").get().n;
    const warrantyOpen = db.prepare("SELECT COUNT(*) AS n FROM warranty_claims WHERE status NOT IN ('REJECTED','RESOLVED')").get().n;
    const pendingVerifications = db.prepare("SELECT COUNT(*) AS n FROM verification_cases WHERE status IN ('PENDING_REVIEW','NEEDS_MORE_INFO')").get().n;
    const pendingPartners = db.prepare("SELECT COUNT(*) AS n FROM platform_partners WHERE status='PENDING_REVIEW'").get().n;
    const travelRequests = db.prepare("SELECT COUNT(*) AS n FROM travel_requests WHERE created_at>=datetime('now','-30 days')").get().n;
    const poolTrips = db.prepare("SELECT COUNT(*) AS n FROM pool_trips WHERE created_at>=datetime('now','-30 days')").get().n;
    const ledgerJournals = db.prepare("SELECT COUNT(*) AS n FROM ledger_journals WHERE created_at>=datetime('now','-30 days')").get().n;
    return { periodDays:30,generatedAt:now(),marketplace:{bookingsCreated:created,bookingsCompleted:completed,bookingsCancelled:cancelled,completionVsCreatedPct:created?Number((completed/created*100).toFixed(1)):0,firstProviderResponseMinutes:firstResponses==null?null:Number(firstResponses.toFixed(1))},
      operations:{openSupportCases:supportOpen,openSafetyIncidents:safetyOpen,openWarrantyClaims:warrantyOpen,pendingVerifications,pendingPartnerApplications:pendingPartners,travelRequests,poolTrips},
      accounting:{ledgerJournalsRecorded:ledgerJournals,actualCashCollected:null,actualProviderPayouts:null,note:'Payment, settlement and payout facts are unavailable until a regulated payment provider is integrated and reconciled.'} };
  }

  return {
    applyPartner,getMyPartner,listMyPartners,listPublicPartners,adminListPartners,adminReviewPartner,
    requestVerification,listMyVerifications,adminListVerifications,adminReviewVerification,
    createSupportCase,getSupportCase,listMySupportCases,addSupportMessage,adminListSupportCases,adminUpdateSupportCase,
    createSafetyIncident,listMySafetyIncidents,adminListSafetyIncidents,adminGetSafetyIncident,adminUpdateSafetyIncident,
    listConsents,setConsent,createPrivacyRequest,listMyPrivacyRequests,getPrivacyExport,adminListPrivacyRequests,adminUpdatePrivacyRequest,
    issueWarranty,getWarranty,listMyWarranties,createWarrantyClaim,getWarrantyClaim,addWarrantyProviderResponse,adminListWarrantyClaims,adminUpdateWarrantyClaim,
    createLedgerJournal,getLedgerJournal,adminListLedgerJournals,getMyLedger,analytics,
  };
}
