import assert from 'node:assert/strict';
import pg from 'pg';
import { grantAdminByEmail } from '../scripts/grant-admin.mjs';

const { Pool } = pg;
const baseUrl = process.env.USEME_API_URL || 'http://127.0.0.1:4200/api';
const origin = new URL(baseUrl).origin;
const suffix = Date.now();
const password = 'A-safe-content-rights-smoke-2027';
const headers = { 'content-type': 'application/json', 'x-useme-client': 'web', origin };

async function request(path, options = {}) {
  return fetch(new URL(path, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'), options);
}

const adminEmail = `content-rights-admin-${suffix}@example.test`;
const register = await request('auth/register', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    email: adminEmail,
    displayName: 'Content Rights Smoke Admin',
    password,
    termsAccepted: true,
    privacyAccepted: true,
    communityGuidelinesAccepted: true
  })
});
assert.equal(register.status, 201);
const cookie = register.headers.get('set-cookie');
assert.ok(cookie?.includes('useme_session='));
const adminHeaders = { ...headers, cookie };

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const granted = await grantAdminByEmail(pool, adminEmail);
  assert.equal(granted.granted, true);
} finally {
  await pool.end();
}

const invalidConsent = await request('content-rights/reports', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    reportType: 'COPYRIGHT',
    claimantName: 'Synthetic Rights Holder',
    claimantEmail: 'rights-holder@example.test',
    workDescription: 'Synthetic description of original creative work.',
    reportedContentUrl: 'https://content.example.test/report/unauthorized-copy',
    rightsBasis: 'I own the original work.',
    authorityConfirmed: true,
    goodFaithConfirmed: true,
    accuracyConfirmed: false
  })
});
assert.equal(invalidConsent.status, 400, 'report must not be accepted without every required declaration');

const reportPayload = {
  reportType: 'COPYRIGHT',
  claimantName: 'Synthetic Rights Holder',
  claimantEmail: `rights-holder-${suffix}@example.test`,
  claimantPhone: '+910000000000',
  workDescription: 'Synthetic original work description for the PostgreSQL encrypted content-rights smoke test.',
  reportedContentUrl: 'https://content.example.test/report/unauthorized-copy',
  originalWorkUrl: 'https://content.example.test/original/owned-work',
  rightsBasis: 'I am the author and rights holder of this synthetic work.',
  referenceEvidence: 'Synthetic reference evidence; no real identity document is included.',
  isAuthorizedAgent: false,
  authorityConfirmed: true,
  goodFaithConfirmed: true,
  accuracyConfirmed: true
};
const submitted = await request('content-rights/reports', {
  method: 'POST',
  headers,
  body: JSON.stringify(reportPayload)
});
assert.equal(submitted.status, 201);
const report = (await submitted.json()).report;
assert.match(report.referenceCode, /^USEME-IP-\\d{4}-[A-F0-9]{16}$/);
assert.equal(report.status, 'RECEIVED');
assert.equal(report.automaticRemoval, false);

const checkPool = new Pool({ connectionString: process.env.DATABASE_URL });
let stored;
try {
  const result = await checkPool.query(
    `SELECT id, claimant_name_encrypted, claimant_email_encrypted, claimant_phone_encrypted,
      work_description_encrypted, reported_content_url_encrypted, original_work_url_encrypted,
      rights_basis_encrypted, reference_evidence_encrypted, source_ip_hash
     FROM content_rights_reports WHERE reference_code = $1`,
    [report.referenceCode]
  );
  assert.equal(result.rowCount, 1);
  stored = result.rows[0];
  for (const key of [
    'claimant_name_encrypted', 'claimant_email_encrypted', 'claimant_phone_encrypted',
    'work_description_encrypted', 'reported_content_url_encrypted', 'original_work_url_encrypted',
    'rights_basis_encrypted', 'reference_evidence_encrypted'
  ]) {
    assert.match(stored[key], /^enc:v1:/, `${key} must use authenticated encryption`);
  }
  assert.notEqual(stored.claimant_name_encrypted, reportPayload.claimantName);
  assert.notEqual(stored.claimant_email_encrypted, reportPayload.claimantEmail);
  assert.match(stored.source_ip_hash, /^[a-f0-9]{64}$/);
  assert.notEqual(stored.source_ip_hash, 'unknown');
} finally {
  await checkPool.end();
}

const publicStatus = await request(`content-rights/reports/${report.referenceCode}`);
assert.equal(publicStatus.status, 200);
const publicBody = (await publicStatus.json()).report;
assert.equal(publicBody.referenceCode, report.referenceCode);
assert.equal(publicBody.status, 'RECEIVED');
assert.equal(publicBody.actionTaken, 'NONE');
assert.equal(JSON.stringify(publicBody).includes(reportPayload.claimantEmail), false, 'public tracking must not expose claimant data');

const deniedAdminList = await request('admin/content-rights/reports');
assert.equal(deniedAdminList.status, 401, 'admin report records must not be public');

const adminList = await request('admin/content-rights/reports', { headers: adminHeaders });
assert.equal(adminList.status, 200);
const reports = (await adminList.json()).reports;
const adminReport = reports.find((item) => item.referenceCode === report.referenceCode);
assert.ok(adminReport);
assert.equal(adminReport.claimantName, reportPayload.claimantName);
assert.equal(adminReport.claimantEmail, reportPayload.claimantEmail);
assert.equal(adminReport.workDescription, reportPayload.workDescription);
assert.equal(adminReport.reportedContentUrl, reportPayload.reportedContentUrl);

const invalidDecision = await request(`admin/content-rights/reports/${stored.id}`, {
  method: 'PATCH',
  headers: adminHeaders,
  body: JSON.stringify({
    status: 'NO_ACTION',
    actionTaken: 'NONE',
    reviewNote: 'Too short.'
  })
});
assert.equal(invalidDecision.status, 400, 'terminal decisions require a reasoned review note');

const review = await request(`admin/content-rights/reports/${stored.id}`, {
  method: 'PATCH',
  headers: adminHeaders,
  body: JSON.stringify({
    status: 'UNDER_REVIEW',
    actionTaken: 'REQUEST_MORE_INFORMATION',
    reviewNote: 'The reviewing team needs a clearer reference to the original work and its publication record.'
  })
});
assert.equal(review.status, 200);
assert.equal((await review.json()).report.status, 'UNDER_REVIEW');

const updatedPublicStatus = await request(`content-rights/reports/${report.referenceCode}`);
assert.equal(updatedPublicStatus.status, 200);
assert.equal((await updatedPublicStatus.json()).report.status, 'UNDER_REVIEW');

const finalDecision = await request(`admin/content-rights/reports/${stored.id}`, {
  method: 'PATCH',
  headers: adminHeaders,
  body: JSON.stringify({
    status: 'NO_ACTION',
    actionTaken: 'NONE',
    reviewNote: 'No qualifying action is taken on the supplied synthetic evidence; the claimant may submit further details.'
  })
});
assert.equal(finalDecision.status, 200);
assert.equal((await finalDecision.json()).report.status, 'NO_ACTION');

const auditPool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const audit = await auditPool.query(
    "SELECT count(*)::int AS total FROM admin_audit_logs WHERE actor_user_id = (SELECT id FROM users WHERE email = $1) AND resource_type = 'content_rights_report'",
    [adminEmail]
  );
  assert.ok(audit.rows[0].total >= 2, 'admin review decisions must be audited');
} finally {
  await auditPool.end();
}

const finalStatus = await request(`content-rights/reports/${report.referenceCode}`);
assert.equal(finalStatus.status, 200);
assert.equal((await finalStatus.json()).report.status, 'NO_ACTION');

console.log('Content Rights PostgreSQL smoke passed: mandatory claimant declarations, encrypted claimant/evidence fields, private admin review, reference-only public tracking, decision safeguards and audit trail.');
