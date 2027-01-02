import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';

const now = () => new Date().toISOString();
const TYPES = new Set(['WORK_INJURY', 'ROAD_ACCIDENT', 'MEDICAL_EMERGENCY', 'NEAR_MISS', 'HARASSMENT_OR_THREAT', 'OTHER']);
const OPTIONS = [
  { code: 'WORK_ACCIDENT', title: 'Work accident protection', description: 'Explore personal-accident cover for eligible incidents during covered work. Benefits, exclusions and waiting periods depend on the insurer-issued policy.', status: 'PARTNER_REQUIRED', coverageActive: false },
  { code: 'HEALTH_INSURANCE', title: 'Health insurance', description: 'Explore cover for eligible hospitalisation and treatment. This is separate from personal-accident cover and does not automatically cover every work incident.', status: 'PARTNER_REQUIRED', coverageActive: false },
  { code: 'FAMILY_HEALTH', title: 'Family health protection', description: 'Explore individual or family cover for eligible dependants, subject to insurer underwriting and policy terms.', status: 'PARTNER_REQUIRED', coverageActive: false },
];
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const text = (v, label, max, required = false) => { const s = String(v ?? '').trim(); if (required && !s) throw fail(`${label} is required.`); if (s.length > max) throw fail(`${label} is too long.`); return s; };

export function createWorkerProtectionService(db, { sensitiveDataKey = '' } = {}) {
  if (!sensitiveDataKey || Buffer.byteLength(sensitiveDataKey, 'utf8') < 32 || /(?:development[_\\s-]?only|change[_\\s-]?before[_\\s-]?production|change[_\\s-]?me|replace[_\\s-]?me|placeholder|example|your[_\\s-]?secret)/i.test(sensitiveDataKey)) throw new Error('A real non-placeholder SENSITIVE_DATA_KEY of at least 32 UTF-8 bytes is required for worker incident data encryption.');
  const key = createHash('sha256').update(sensitiveDataKey, 'utf8').digest();
  function seal(value) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(String(value ?? ''), 'utf8'), cipher.final()]);
    return `enc:v1:${iv.toString('base64url')}:${cipher.getAuthTag().toString('base64url')}:${encrypted.toString('base64url')}`;
  }
  function open(value) {
    if (!String(value ?? '').startsWith('enc:v1:')) return String(value ?? ''); // Legacy development rows only.
    const [, version, ivText, tagText, cipherText] = String(value).split(':');
    if (version !== 'v1' || !ivText || !tagText || cipherText === undefined) throw new Error('Encrypted incident record has an unsupported format.');
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivText, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(cipherText, 'base64url')), decipher.final()]).toString('utf8');
  }
  function decryptIncident(row) {
    return { ...row, description: open(row.description), locationText: open(row.locationText) };
  }
  function listOptions() { return OPTIONS; }
  function getForWorker(userId) {
    const interests = db.prepare(`SELECT id,product_code AS productCode,status,consent_version AS consentVersion,created_at AS createdAt,updated_at AS updatedAt FROM worker_protection_interests WHERE worker_user_id=? ORDER BY created_at DESC`).all(userId);
    const incidents = db.prepare(`SELECT id,booking_id AS bookingId,incident_type AS incidentType,occurred_at AS occurredAt,description,location_text AS locationText,assistance_required AS assistanceRequired,status,created_at AS createdAt FROM worker_incidents WHERE worker_user_id=? ORDER BY created_at DESC LIMIT 50`).all(userId).map(decryptIncident);
    const supportCases = db.prepare(`SELECT c.id,c.incident_id AS incidentId,c.case_type AS caseType,c.status,c.resolution_note AS resolutionNote,c.created_at AS createdAt,c.updated_at AS updatedAt FROM worker_support_cases c JOIN worker_incidents i ON i.id=c.incident_id WHERE i.worker_user_id=? ORDER BY c.created_at DESC LIMIT 50`).all(userId);
    return { interests, incidents, supportCases, options: OPTIONS };
  }
  function expressInterest(userId, input) {
    const code = String(input.productCode ?? '').trim().toUpperCase();
    if (!OPTIONS.some((x) => x.code === code)) throw fail('Choose a supported protection option.');
    if (input.consent !== true) throw fail('Explicit consent is required to register your interest.');
    const ts = now(), id = randomUUID();
    db.prepare(`INSERT INTO worker_protection_interests(id,worker_user_id,product_code,status,consent_version,consent_at,created_at,updated_at)
      VALUES(?,?,?,'WAITLISTED_PARTNER_REQUIRED','worker-protection-v1',?,?,?)
      ON CONFLICT(worker_user_id,product_code) DO UPDATE SET consent_version=excluded.consent_version,consent_at=excluded.consent_at,updated_at=excluded.updated_at`)
      .run(id, userId, code, ts, ts, ts);
    const row = db.prepare(`SELECT id,product_code AS productCode,status,consent_version AS consentVersion,created_at AS createdAt,updated_at AS updatedAt FROM worker_protection_interests WHERE worker_user_id=? AND product_code=?`).get(userId, code);
    return { ...row, coverageActive: false, message: 'Interest recorded. No policy has been issued and no insurance coverage is active.' };
  }
  function reportIncident(userId, input) {
    const type = String(input.incidentType ?? '').trim().toUpperCase();
    if (!TYPES.has(type)) throw fail('Choose a valid incident type.');
    const occurred = new Date(input.occurredAt ?? '');
    if (!Number.isFinite(occurred.getTime()) || occurred.getTime() > Date.now() + 300000) throw fail('Enter a valid incident date and time.');
    const description = text(input.description, 'Incident description', 2000, true);
    const location = text(input.locationText, 'Incident location', 240);
    const bookingId = input.bookingId ? String(input.bookingId) : null;
    if (bookingId) {
      const booking = db.prepare('SELECT worker_user_id FROM bookings WHERE id=?').get(bookingId);
      if (!booking || booking.worker_user_id !== userId) throw fail('The booking is not assigned to this worker.', 403);
    }
    const id = randomUUID(), ts = now();
    db.prepare(`INSERT INTO worker_incidents(id,worker_user_id,booking_id,incident_type,occurred_at,description,location_text,assistance_required,status,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,'REPORTED_TO_USEME',?,?)`)
      .run(id, userId, bookingId, type, occurred.toISOString(), seal(description), seal(location), input.assistanceRequired === true ? 1 : 0, ts, ts);
    return decryptIncident(db.prepare(`SELECT id,booking_id AS bookingId,incident_type AS incidentType,occurred_at AS occurredAt,description,location_text AS locationText,assistance_required AS assistanceRequired,status,created_at AS createdAt FROM worker_incidents WHERE id=?`).get(id));
  }
  function requestClaimSupport(userId, incidentId, input = {}) {
    const exists = db.prepare('SELECT id FROM worker_incidents WHERE id=? AND worker_user_id=?').get(incidentId, userId);
    if (!exists) throw fail('Incident report not found.', 404);
    const valid = ['INSURANCE_GUIDANCE', 'MEDICAL_EXPENSE_SUPPORT', 'DOCUMENT_CHECKLIST', 'APPEAL_GUIDANCE'];
    const typeInput = String(input.caseType ?? '').toUpperCase();
    const type = valid.includes(typeInput) ? typeInput : 'INSURANCE_GUIDANCE';
    const old = db.prepare('SELECT id,status FROM worker_support_cases WHERE incident_id=? AND case_type=?').get(incidentId, type);
    if (old) return { id: old.id, incidentId, caseType: type, status: old.status };
    const id = randomUUID(), ts = now();
    db.prepare(`INSERT INTO worker_support_cases(id,incident_id,case_type,status,created_at,updated_at) VALUES(?,?,?,'PENDING_HUMAN_REVIEW',?,?)`).run(id, incidentId, type, ts, ts);
    return { id, incidentId, caseType: type, status: 'PENDING_HUMAN_REVIEW', message: 'USEME support case opened; this is not an insurer claim submission.' };
  }
  function adminListIncidents() {
    return db.prepare(`SELECT i.id,i.worker_user_id AS workerUserId,u.display_name AS workerName,i.booking_id AS bookingId,i.incident_type AS incidentType,i.occurred_at AS occurredAt,i.description,i.location_text AS locationText,i.assistance_required AS assistanceRequired,i.status,i.created_at AS createdAt FROM worker_incidents i JOIN users u ON u.id=i.worker_user_id ORDER BY i.created_at DESC LIMIT 200`).all().map(decryptIncident);
  }
  function adminUpdateIncident(adminId, id, status) {
    if (!['REPORTED_TO_USEME', 'SAFETY_REVIEW', 'SUPPORT_CONTACTED', 'REFERRED_TO_INSURER', 'CLOSED'].includes(status)) throw fail('Invalid incident status.');
    if (!db.prepare('SELECT id FROM worker_incidents WHERE id=?').get(id)) throw fail('Incident not found.', 404);
    const ts = now();
    db.prepare('UPDATE worker_incidents SET status=?,updated_at=? WHERE id=?').run(status, ts, id);
    db.prepare(`INSERT INTO audit_logs(id,actor_user_id,action,resource_type,resource_id,metadata_json,created_at) VALUES(?,?,'WORKER_INCIDENT_STATUS_UPDATED','worker_incident',?,?,?)`).run(randomUUID(), adminId, id, JSON.stringify({ status }), ts);
    return { id, status };
  }
  function adminListSupportCases() {
    return db.prepare(`SELECT c.id,c.incident_id AS incidentId,c.case_type AS caseType,c.status,c.resolution_note AS resolutionNote,
      i.worker_user_id AS workerUserId,u.display_name AS workerName,i.incident_type AS incidentType,c.created_at AS createdAt
      FROM worker_support_cases c JOIN worker_incidents i ON i.id=c.incident_id JOIN users u ON u.id=i.worker_user_id
      ORDER BY c.created_at DESC LIMIT 200`).all();
  }
  function adminUpdateSupportCase(adminId, id, status, resolutionNote = '') {
    if (!['PENDING_HUMAN_REVIEW', 'IN_PROGRESS', 'WAITING_FOR_WORKER', 'REFERRED_TO_INSURER', 'RESOLVED', 'CLOSED'].includes(status)) throw fail('Invalid worker support case status.');
    const note = text(resolutionNote, 'Resolution note', 1200, status === 'RESOLVED' || status === 'CLOSED');
    if (!db.prepare('SELECT id FROM worker_support_cases WHERE id=?').get(id)) throw fail('Worker support case not found.', 404);
    const ts = now();
    db.prepare('UPDATE worker_support_cases SET status=?,resolution_note=?,updated_at=? WHERE id=?').run(status, note, ts, id);
    db.prepare(`INSERT INTO audit_logs(id,actor_user_id,action,resource_type,resource_id,metadata_json,created_at) VALUES(?,?,'WORKER_SUPPORT_CASE_UPDATED','worker_support_case',?,?,?)`).run(randomUUID(), adminId, id, JSON.stringify({ status }), ts);
    return { id, status };
  }
  return { listOptions, getForWorker, expressInterest, reportIncident, requestClaimSupport, adminListIncidents, adminUpdateIncident, adminListSupportCases, adminUpdateSupportCase };
}
