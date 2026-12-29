import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../apps/api/server.mjs';

function client(baseUrl) {
  let cookie = '';
  return {
    async request(pathname, { method = 'GET', body, status, headers = {} } = {}) {
      const requestHeaders = { ...headers };
      if (cookie) requestHeaders.Cookie = cookie;
      if (method !== 'GET') requestHeaders['X-USEME-Client'] = 'web';
      if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';
      const response = await fetch(baseUrl + pathname, { method, headers: requestHeaders, body: body === undefined ? undefined : JSON.stringify(body) });
      const setCookie = response.headers.get('set-cookie'); if (setCookie) cookie = setCookie.split(';')[0];
      const payload = await response.json().catch(() => ({}));
      if (status !== undefined) assert.equal(response.status, status, JSON.stringify(payload));
      return { response, payload };
    },
  };
}
async function setup(t, options = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'useme-rights-test-'));
  const app = createApp({ dbPath: path.join(root, 'rights.sqlite'), uploadDir: path.join(root, 'uploads'), nodeEnv: 'test', cookieSecure: false,
    sensitiveDataKey: 'test-only-sensitive-key-2026-content-rights', bootstrapAdminEmail: 'rights-admin@example.test', bootstrapAdminPassword: 'VeryStrongRightsPassword!2026', ...options });
  t.after(async () => { await new Promise((resolve) => app.server.close(resolve)); app.db.close(); rmSync(root, { recursive: true, force: true }); });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  const admin = client(baseUrl);
  await admin.request('/api/auth/login', { method: 'POST', status: 200, body: { email: 'rights-admin@example.test', password: 'VeryStrongRightsPassword!2026' } });
  return { app, baseUrl, admin, client: () => client(baseUrl) };
}
const reportPayload = {
  reportType: 'COPYRIGHT', claimantName: 'Rights Holder Ltd', claimantEmail: 'rights@example.test', claimantPhone: '+919876543210',
  workDescription: 'Original photograph created by our staff on 2026-10-01; we own the copyright.',
  reportedContentUrl: '/provider/profile/example-copy', originalWorkUrl: 'https://rights.example.test/original.jpg',
  rightsBasis: 'We are the copyright owner and employer of the photographer.', referenceEvidence: 'Original asset metadata and first publication records are available on request.',
  isAuthorizedAgent: false, authorityConfirmed: true, goodFaithConfirmed: true, accuracyConfirmed: true,
};

test('public IP reports are encrypted, reference-tracked and admin-reviewed with reasoned actions', async (t) => {
  const { app, admin, client: newClient } = await setup(t);
  const publicClient = newClient(); const stranger = newClient();
  await stranger.request('/api/auth/register', { method: 'POST', status: 201, body: { email: 'ip-stranger@example.test', displayName: 'IP Stranger', password: 'LongEnoughPassword!55', role: 'customer' } });
  const malformed = await publicClient.request('/api/content-rights/reports', { method: 'POST', body: null });
  assert.equal(malformed.response.status, 400, 'JSON null must be rejected as a client error');
  const invalid = await publicClient.request('/api/content-rights/reports', { method: 'POST', body: { ...reportPayload, goodFaithConfirmed: false } });
  assert.equal(invalid.response.status, 400);
  const created = await publicClient.request('/api/content-rights/reports', { method: 'POST', status: 201, body: reportPayload });
  assert.equal(created.payload.report.status, 'RECEIVED');
  assert.equal(created.payload.report.automaticRemoval, false);
  const referenceCode = created.payload.report.referenceCode;
  const row = app.db.prepare('SELECT * FROM content_rights_reports WHERE reference_code=?').get(referenceCode);
  assert.ok(row.claimant_name_encrypted.startsWith('enc:v1:'));
  assert.ok(!row.claimant_name_encrypted.includes('Rights Holder Ltd'));
  assert.ok(row.reported_content_url_encrypted.startsWith('enc:v1:'));
  const status = await stranger.request(`/api/content-rights/reports/${referenceCode}`);
  assert.equal(status.payload.report.status, 'RECEIVED');
  assert.equal(status.payload.report.claimantEmail, undefined, 'public status endpoint must not disclose claimant information');
  assert.equal((await stranger.request('/api/admin/content-rights/reports')).response.status, 403);
  const queue = await admin.request('/api/admin/content-rights/reports');
  assert.equal(queue.payload.reports.length, 1);
  assert.equal(queue.payload.reports[0].claimantName, 'Rights Holder Ltd');
  const malformedAdmin = await admin.request(`/api/admin/content-rights/reports/${row.id}`, { method: 'PATCH', body: null });
  assert.equal(malformedAdmin.response.status, 400, 'invalid admin payloads must not become internal server errors');
  const tooShort = await admin.request(`/api/admin/content-rights/reports/${row.id}`, { method: 'PATCH', body: { status: 'ACTION_TAKEN', actionTaken: 'CONTENT_REMOVED', reviewNote: 'Removed.' } });
  assert.equal(tooShort.response.status, 400);
  const reviewed = await admin.request(`/api/admin/content-rights/reports/${row.id}`, { method: 'PATCH', status: 200, body: { status: 'ACTION_TAKEN', actionTaken: 'REFERRED_FOR_LEGAL_REVIEW', reviewNote: 'Evidence received and preserved; referred to Indian IP counsel before any restriction decision.' } });
  assert.equal(reviewed.payload.report.status, 'ACTION_TAKEN');
  assert.equal((await publicClient.request(`/api/content-rights/reports/${referenceCode}`)).payload.report.status, 'ACTION_TAKEN');
});

test('public policy pages render without unresolved tokens and registration records required notices when enabled', async (t) => {
  const { baseUrl, client: newClient, app } = await setup(t, { requirePolicyAcceptance: true });
  for (const route of ['/terms', '/privacy', '/copyright', '/community', '/safety', '/copyright/report']) {
    const page = await fetch(`${baseUrl}${route}`);
    assert.equal(page.status, 200, `${route} must be publicly reachable`);
    const body = await page.text();
    if (body.includes('Operating entity') || body.includes('operated by')) assert.ok(body.includes('[LEGAL ENTITY NAME]'), `${route} should show an unconfigured legal-entity placeholder in development`);
    assert.ok(!body.includes('{{'), `${route} must not expose raw template tokens`);
  }
  const user = newClient();
  const missingConsent = await user.request('/api/auth/register', { method: 'POST', body: { email: 'missing-consent@example.test', displayName: 'Missing Consent', password: 'LongEnoughPassword!55', role: 'customer' } });
  assert.equal(missingConsent.response.status, 400);
  await user.request('/api/auth/register', { method: 'POST', status: 201, body: { email: 'with-consent@example.test', displayName: 'With Consent', password: 'LongEnoughPassword!55', role: 'customer', termsAccepted: true, privacyAccepted: true, communityGuidelinesAccepted: true } });
  const consent = app.db.prepare('SELECT purpose_code,granted,notice_version FROM privacy_consent_events WHERE user_id=(SELECT id FROM users WHERE email=?) ORDER BY purpose_code').all('with-consent@example.test');
  assert.deepEqual(consent.map((x) => x.purpose_code), ['COMMUNITY_GUIDELINES', 'PRIVACY_NOTICE_ACKNOWLEDGED', 'TERMS_OF_USE']);
  assert.ok(consent.every((x) => x.granted === 1 && x.notice_version === '2026-12-23'));
});
