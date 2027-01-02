import assert from 'node:assert/strict';
import pg from 'pg';
import { grantAdminByEmail } from '../scripts/grant-admin.mjs';

const { Pool } = pg;
const baseUrl = process.env.USEME_API_URL || 'http://127.0.0.1:4200/api';
const origin = new URL(baseUrl).origin;
const suffix = Date.now();
const password = 'A-safe-worker-protection-smoke-2027';
const headers = { 'content-type': 'application/json', 'x-useme-client': 'web', origin };

async function request(path, options = {}) {
  return fetch(new URL(path, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'), options);
}

async function register(email, displayName, role = 'customer') {
  const response = await request('auth/register', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      email, displayName, password, role,
      termsAccepted: true, privacyAccepted: true, communityGuidelinesAccepted: true
    })
  });
  assert.equal(response.status, 201, `registration should succeed for ${role}`);
  const cookie = response.headers.get('set-cookie');
  assert.ok(cookie?.includes('useme_session='));
  return { cookie, user: (await response.json()).user };
}

const workerEmail = `worker-protection-${suffix}@example.test`;
const worker = await register(workerEmail, 'Worker Protection Smoke', 'worker');
const workerHeaders = { ...headers, cookie: worker.cookie };

const optionsResponse = await request('worker/protection/options', { headers: workerHeaders });
assert.equal(optionsResponse.status, 200);
const options = (await optionsResponse.json()).options;
assert.deepEqual(options.map((item) => item.code), ['WORK_ACCIDENT', 'HEALTH_INSURANCE', 'FAMILY_HEALTH']);
assert.ok(options.every((item) => item.coverageActive === false));

const noConsent = await request('worker/protection/interests', {
  method: 'POST', headers: workerHeaders,
  body: JSON.stringify({ productCode: 'WORK_ACCIDENT', consent: false })
});
assert.equal(noConsent.status, 400, 'interest cannot be stored without explicit consent');

const interestResponse = await request('worker/protection/interests', {
  method: 'POST', headers: workerHeaders,
  body: JSON.stringify({ productCode: 'WORK_ACCIDENT', consent: true })
});
assert.equal(interestResponse.status, 201);
const interest = (await interestResponse.json()).interest;
assert.equal(interest.status, 'WAITLISTED_PARTNER_REQUIRED');
assert.equal(interest.coverageActive, false);
assert.match(interest.message, /No policy has been issued/);

const incidentDescription = 'Private worker incident narrative used only by the PostgreSQL smoke test.';
const incidentLocation = 'Private test location; not a real address.';
const incidentResponse = await request('worker/protection/incidents', {
  method: 'POST', headers: workerHeaders,
  body: JSON.stringify({
    incidentType: 'WORK_INJURY',
    occurredAt: new Date(Date.now() - 60_000).toISOString(),
    description: incidentDescription,
    locationText: incidentLocation,
    assistanceRequired: true
  })
});
assert.equal(incidentResponse.status, 201);
const incident = (await incidentResponse.json()).incident;
assert.equal(incident.workerUserId, worker.user.id);
assert.equal(incident.description, incidentDescription);
assert.equal(incident.locationText, incidentLocation);
assert.equal(incident.assistanceRequired, true);
assert.equal(incident.status, 'REPORTED_TO_USEME');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const stored = await pool.query(
    'SELECT description, location_text FROM worker_incidents WHERE id = $1',
    [incident.id]
  );
  assert.equal(stored.rowCount, 1);
  assert.notEqual(stored.rows[0].description, incidentDescription, 'incident narrative must be encrypted at rest');
  assert.notEqual(stored.rows[0].location_text, incidentLocation, 'incident location must be encrypted at rest');
  assert.match(stored.rows[0].description, /^enc:v1:/);
  assert.match(stored.rows[0].location_text, /^enc:v1:/);
} finally {
  await pool.end();
}

const duplicateIncident = await request('worker/protection/incidents', {
  method: 'POST', headers: workerHeaders,
  body: JSON.stringify({
    incidentType: 'WORK_INJURY',
    occurredAt: 'invalid-date',
    description: 'This request must be rejected.'
  })
});
assert.equal(duplicateIncident.status, 400, 'invalid incident dates must be rejected');

const supportResponse = await request(`worker/protection/incidents/${incident.id}/support`, {
  method: 'POST', headers: workerHeaders,
  body: JSON.stringify({ caseType: 'DOCUMENT_CHECKLIST' })
});
assert.equal(supportResponse.status, 201);
const supportCase = (await supportResponse.json()).supportCase;
assert.equal(supportCase.status, 'PENDING_HUMAN_REVIEW');
assert.match(supportCase.message, /not an insurer claim submission/);

const duplicateSupport = await request(`worker/protection/incidents/${incident.id}/support`, {
  method: 'POST', headers: workerHeaders,
  body: JSON.stringify({ caseType: 'DOCUMENT_CHECKLIST' })
});
assert.equal(duplicateSupport.status, 201);
assert.equal((await duplicateSupport.json()).supportCase.id, supportCase.id, 'repeated support request must be idempotent');

const workerList = await request('worker/protection', { headers: workerHeaders });
assert.equal(workerList.status, 200);
const workerData = await workerList.json();
assert.ok(workerData.interests.some((item) => item.id === interest.id));
assert.ok(workerData.incidents.some((item) => item.id === incident.id && item.description === incidentDescription));
assert.ok(workerData.supportCases.some((item) => item.id === supportCase.id));

const adminEmail = `worker-protection-admin-${suffix}@example.test`;
const admin = await register(adminEmail, 'Worker Protection Admin');
const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const provisioned = await grantAdminByEmail(adminPool, adminEmail);
  assert.equal(provisioned.granted, true);
} finally {
  await adminPool.end();
}
const adminHeaders = { ...headers, cookie: admin.cookie };

const adminIncidents = await request('admin/worker-protection/incidents', { headers: adminHeaders });
assert.equal(adminIncidents.status, 200);
assert.ok((await adminIncidents.json()).incidents.some((item) => item.id === incident.id && item.locationText === incidentLocation));

const reviewedIncident = await request(`admin/worker-protection/incidents/${incident.id}`, {
  method: 'PATCH', headers: adminHeaders,
  body: JSON.stringify({ status: 'SAFETY_REVIEW' })
});
assert.equal(reviewedIncident.status, 200);
assert.equal((await reviewedIncident.json()).incident.status, 'SAFETY_REVIEW');

const invalidExternalReferral = await request(`admin/worker-protection/incidents/${incident.id}`, {
  method: 'PATCH', headers: adminHeaders,
  body: JSON.stringify({ status: 'REFERRED_TO_INSURER' })
});
assert.equal(invalidExternalReferral.status, 400, 'admin must not claim an insurer referral that is not integrated');

const adminCases = await request('admin/worker-protection/support-cases', { headers: adminHeaders });
assert.equal(adminCases.status, 200);
assert.ok((await adminCases.json()).supportCases.some((item) => item.id === supportCase.id));

const resolveCase = await request(`admin/worker-protection/support-cases/${supportCase.id}`, {
  method: 'PATCH', headers: adminHeaders,
  body: JSON.stringify({ status: 'RESOLVED', resolutionNote: 'Reviewed the worker request and provided the approved document checklist.' })
});
assert.equal(resolveCase.status, 200);
assert.equal((await resolveCase.json()).supportCase.status, 'RESOLVED');

const customerEmail = `worker-protection-customer-${suffix}@example.test`;
const customer = await register(customerEmail, 'Worker Protection Customer');
const forbidden = await request('worker/protection', { headers: { ...headers, cookie: customer.cookie } });
assert.equal(forbidden.status, 403, 'customer without worker capability must not read worker protection data');

const finalWorkerData = await request('worker/protection', { headers: workerHeaders });
assert.equal(finalWorkerData.status, 200);
const finalPayload = await finalWorkerData.json();
assert.equal(finalPayload.incidents.find((item) => item.id === incident.id).status, 'SAFETY_REVIEW');
assert.equal(finalPayload.supportCases.find((item) => item.id === supportCase.id).status, 'RESOLVED');

console.log('Worker Protection PostgreSQL smoke passed: worker consent, encrypted incident data, support workflow, role boundaries, admin review and truthful no-provider/no-coverage states.');
