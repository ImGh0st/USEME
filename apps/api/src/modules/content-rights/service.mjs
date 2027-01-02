import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { recordAudit, withTransaction } from '../../db/database.mjs';
import { AuthError } from '../auth/service.mjs';

const now = () => new Date().toISOString();
const fail = (message, status = 400) => { throw new AuthError(message, status); };
const bounded = (value, label, max, required = false) => {
  const result = String(value ?? '').trim();
  if (required && !result) fail(`${label} is required.`);
  if (result.length > max) fail(`${label} is too long.`);
  return result;
};
const REPORT_TYPES = new Set(['COPYRIGHT', 'TRADEMARK', 'OTHER_IP']);
const STATUSES = new Set(['RECEIVED', 'UNDER_REVIEW', 'INFO_REQUESTED', 'ACTION_TAKEN', 'NO_ACTION', 'WITHDRAWN', 'CLOSED']);
const ACTIONS = new Set(['NONE', 'TEMPORARY_RESTRICTION', 'CONTENT_REMOVED', 'CONTENT_RESTORED', 'REQUEST_MORE_INFORMATION', 'REFERRED_FOR_LEGAL_REVIEW']);

export function createContentRightsService(db, { sensitiveDataKey = '' } = {}) {
  if (!sensitiveDataKey || Buffer.byteLength(sensitiveDataKey, 'utf8') < 32 || /(?:development[_\\s-]?only|change[_\\s-]?before[_\\s-]?production|change[_\\s-]?me|replace[_\\s-]?me|placeholder|example|your[_\\s-]?secret)/i.test(sensitiveDataKey)) throw new Error('A real non-placeholder SENSITIVE_DATA_KEY of at least 32 UTF-8 bytes is required for content-rights records.');
  const key = createHash('sha256').update(sensitiveDataKey, 'utf8').digest();
  function seal(value) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const content = Buffer.concat([cipher.update(String(value ?? ''), 'utf8'), cipher.final()]);
    return `enc:v1:${iv.toString('base64url')}:${cipher.getAuthTag().toString('base64url')}:${content.toString('base64url')}`;
  }
  function open(value) {
    const text = String(value ?? '');
    if (!text.startsWith('enc:v1:')) return text;
    const [, version, iv, tag, content] = text.split(':');
    if (version !== 'v1' || !iv || !tag || content === undefined) throw new Error('Encrypted content-rights record has an unsupported format.');
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(content, 'base64url')), decipher.final()]).toString('utf8');
  }
  const adminCheck = (userId) => Boolean(db.prepare("SELECT 1 FROM user_roles WHERE user_id=? AND role='admin'").get(userId));
  function submitReport(input, sourceIpHash = '') {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Request body must be a JSON object.');
    const reportType = bounded(input.reportType, 'Report type', 20, true).toUpperCase();
    const claimantName = bounded(input.claimantName, 'Your full name', 140, true);
    const claimantEmail = bounded(input.claimantEmail, 'Email address', 254, true).toLowerCase();
    const claimantPhone = bounded(input.claimantPhone, 'Phone number', 32);
    const workDescription = bounded(input.workDescription, 'Description of the original work or rights', 2000, true);
    const reportedContentUrl = bounded(input.reportedContentUrl, 'Link or identifier of the reported content', 1000, true);
    const originalWorkUrl = bounded(input.originalWorkUrl, 'Original work link', 1000);
    const rightsBasis = bounded(input.rightsBasis, 'Your relationship to the rights', 500, true);
    const agentRelationship = bounded(input.agentRelationship, 'Authorization details', 500);
    const referenceEvidence = bounded(input.referenceEvidence, 'Evidence or supporting details', 2000);
    if (!REPORT_TYPES.has(reportType)) fail('Choose a valid intellectual-property report type.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(claimantEmail)) fail('Enter a valid email address.');
    if (!reportedContentUrl.startsWith('/') && !/^https:\/\//i.test(reportedContentUrl)) fail('Use a relative USEME link or an HTTPS link to the reported content.');
    if (reportedContentUrl.startsWith('//')) fail('The reported content link is invalid.');
    if (input.authorityConfirmed !== true || input.goodFaithConfirmed !== true || input.accuracyConfirmed !== true) {
      fail('Confirm that you are authorized to submit this report, that it is made in good faith, and that the information is accurate.');
    }
    if (input.isAuthorizedAgent === true && agentRelationship.length < 8) fail('Explain your authority to act for the rights holder.');
    const id = randomUUID();
    const referenceCode = `USEME-IP-${new Date().getUTCFullYear()}-${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`;
    const timestamp = now();
    withTransaction(db, () => {
      db.prepare(`INSERT INTO content_rights_reports(
        id,reference_code,report_type,claimant_name_encrypted,claimant_email_encrypted,claimant_phone_encrypted,
        work_description_encrypted,reported_content_url_encrypted,original_work_url_encrypted,rights_basis_encrypted,
        agent_relationship_encrypted,reference_evidence_encrypted,is_authorized_agent,authority_confirmed,
        good_faith_confirmed,accuracy_confirmed,status,action_taken,source_ip_hash,created_at,updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        id, referenceCode, reportType, seal(claimantName), seal(claimantEmail), seal(claimantPhone),
        seal(workDescription), seal(reportedContentUrl), seal(originalWorkUrl), seal(rightsBasis),
        seal(agentRelationship), seal(referenceEvidence), input.isAuthorizedAgent === true ? 1 : 0,
        1, 1, 1, 'RECEIVED', 'NONE', sourceIpHash, timestamp, timestamp,
      );
      recordAudit(db, { action: 'CONTENT_RIGHTS_REPORT_SUBMITTED', resourceType: 'content_rights_report', resourceId: id, metadata: { reportType, isAuthorizedAgent: input.isAuthorizedAgent === true } });
    });
    return { referenceCode, status: 'RECEIVED', submittedAt: timestamp, automaticRemoval: false };
  }
  function publicStatus(referenceCode) {
    const row = db.prepare('SELECT reference_code AS referenceCode,status,action_taken AS actionTaken,created_at AS createdAt,updated_at AS updatedAt FROM content_rights_reports WHERE reference_code=?').get(String(referenceCode ?? '').trim().toUpperCase());
    if (!row) fail('Report reference was not found.', 404);
    return row;
  }
  function adminListReports(adminUserId) {
    if (!adminCheck(adminUserId)) fail('Administrator access is required.', 403);
    return db.prepare('SELECT * FROM content_rights_reports ORDER BY CASE status WHEN \'RECEIVED\' THEN 0 WHEN \'UNDER_REVIEW\' THEN 1 ELSE 2 END,created_at DESC LIMIT 300').all().map((r) => ({
      id: r.id, referenceCode: r.reference_code, reportType: r.report_type,
      claimantName: open(r.claimant_name_encrypted), claimantEmail: open(r.claimant_email_encrypted), claimantPhone: open(r.claimant_phone_encrypted),
      workDescription: open(r.work_description_encrypted), reportedContentUrl: open(r.reported_content_url_encrypted),
      originalWorkUrl: open(r.original_work_url_encrypted), rightsBasis: open(r.rights_basis_encrypted),
      isAuthorizedAgent: Boolean(r.is_authorized_agent), agentRelationship: open(r.agent_relationship_encrypted),
      referenceEvidence: open(r.reference_evidence_encrypted), status: r.status, actionTaken: r.action_taken,
      reviewNote: open(r.review_note_encrypted), reviewedBy: r.reviewed_by, reviewedAt: r.reviewed_at,
      createdAt: r.created_at, updatedAt: r.updated_at,
    }));
  }
  function adminUpdateReport(adminUserId, reportId, input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Request body must be a JSON object.');
    if (!adminCheck(adminUserId)) fail('Administrator access is required.', 403);
    const status = bounded(input.status, 'Status', 30, true).toUpperCase();
    const actionTaken = bounded(input.actionTaken ?? 'NONE', 'Action', 40, true).toUpperCase();
    const reviewNote = bounded(input.reviewNote, 'Review note', 2000, true);
    if (!STATUSES.has(status) || !ACTIONS.has(actionTaken)) fail('Choose a valid review status and action.');
    if (['ACTION_TAKEN', 'NO_ACTION', 'CLOSED'].includes(status) && reviewNote.length < 20) fail('Record a reasoned decision of at least 20 characters.');
    const ts = now();
    const result = db.prepare(`UPDATE content_rights_reports SET status=?,action_taken=?,review_note_encrypted=?,reviewed_by=?,reviewed_at=?,updated_at=? WHERE id=?`)
      .run(status, actionTaken, seal(reviewNote), adminUserId, ts, ts, reportId);
    if (!result.changes) fail('Content-rights report not found.', 404);
    recordAudit(db, { actorUserId: adminUserId, action: 'CONTENT_RIGHTS_REPORT_REVIEWED', resourceType: 'content_rights_report', resourceId: reportId, metadata: { status, actionTaken, reviewNoteLength: reviewNote.length } });
    return adminListReports(adminUserId).find((r) => r.id === reportId);
  }
  return { submitReport, publicStatus, adminListReports, adminUpdateReport };
}
