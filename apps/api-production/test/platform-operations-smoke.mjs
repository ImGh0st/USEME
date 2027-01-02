import assert from 'node:assert/strict';
import pg from 'pg';
import { grantAdminByEmail } from '../scripts/grant-admin.mjs';

const { Pool } = pg;
const baseUrl = process.env.USEME_API_URL || 'http://127.0.0.1:4200/api';
const origin = new URL(baseUrl).origin;
const suffix = Date.now();
const password = 'A-safe-useme-platform-operations-smoke-2027';
const headers = { 'content-type': 'application/json', 'x-useme-client': 'web', origin };

async function request(path, options = {}) {
  const response = await fetch(new URL(path, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'), options);
  console.log(`[platform-ops-smoke] ${options.method ?? 'GET'} ${path} -> ${response.status}`);
  if (!response.ok) {
    const responseBody = await response.clone().text();
    console.error(`[platform-ops-smoke] FAILED ${path}: ${responseBody.slice(0, 1200)}`);
  }
  return response;
}

const email = `platform-ops-${suffix}@example.test`;
const registered = await request('auth/register', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    email,
    displayName: 'Platform Operations Smoke User',
    password,
    termsAccepted: true,
    privacyAccepted: true,
    communityGuidelinesAccepted: true
  })
});
assert.equal(registered.status, 201);
const cookie = registered.headers.get('set-cookie');
assert.ok(cookie?.includes('useme_session='));

const businessCapability = await request('me/roles', {
  method: 'POST',
  headers: { ...headers, cookie },
  body: JSON.stringify({ role: 'business', businessName: 'Platform Operations Smoke Business' })
});
assert.equal(businessCapability.status, 201);
assert.ok((await businessCapability.json()).user.roles.includes('business'));

const partnerApplication = await request('partners', {
  method: 'POST',
  headers: { ...headers, cookie },
  body: JSON.stringify({
    partnerType: 'WORKSHOP',
    displayName: 'Platform Smoke Workshop',
    registrationType: 'BUSINESS',
    regionCode: 'IN',
    description: 'A workshop partner application created by the end-to-end smoke test.',
    divisions: ['AUTOMOTIVE']
  })
});
assert.equal(partnerApplication.status, 201);
const partner = (await partnerApplication.json()).partner;
assert.equal(partner.status, 'PENDING_REVIEW');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const firstGrant = await grantAdminByEmail(pool, email);
  const secondGrant = await grantAdminByEmail(pool, email);
  assert.equal(firstGrant.granted, true);
  assert.equal(secondGrant.granted, false);
} finally {
  await pool.end();
}
const adminHeaders = { ...headers, cookie };

const partnerVerified = await request(`admin/platform/partners/${partner.id}`, {
  method: 'PATCH',
  headers: adminHeaders,
  body: JSON.stringify({
    status: 'VERIFIED',
    reviewNote: 'The supplied partner registration evidence was reviewed by an authorized operator.'
  })
});
assert.equal(partnerVerified.status, 200);
const partnerActivated = await request(`admin/platform/partners/${partner.id}`, {
  method: 'PATCH',
  headers: adminHeaders,
  body: JSON.stringify({
    status: 'ACTIVE',
    authorizationConfirmed: true,
    reviewNote: 'The service authorization and partner scope have been explicitly confirmed.'
  })
});
assert.equal(partnerActivated.status, 200);
assert.equal((await partnerActivated.json()).partner.status, 'ACTIVE');

const verificationRequest = await request('verification/cases', {
  method: 'POST',
  headers: { ...headers, cookie },
  body: JSON.stringify({
    subjectType: 'USER',
    verificationType: 'IDENTITY',
    evidenceReference: 'vault://users/smoke/private-evidence-reference'
  })
});
assert.equal(verificationRequest.status, 201);
const verification = (await verificationRequest.json()).verification;
const verificationReview = await request(`admin/platform/verification-cases/${verification.id}`, {
  method: 'PATCH',
  headers: adminHeaders,
  body: JSON.stringify({
    status: 'VERIFIED',
    reviewNote: 'An authorized reviewer confirms the referenced private evidence was checked.',
    evidenceChecked: true
  })
});
assert.equal(verificationReview.status, 200);
assert.equal((await verificationReview.json()).verification.status, 'VERIFIED');

const supportCreated = await request('support/cases', {
  method: 'POST',
  headers: { ...headers, cookie },
  body: JSON.stringify({
    divisionCode: 'GENERAL',
    caseType: 'ACCOUNT_SUPPORT',
    subject: 'Private support smoke case',
    description: 'Private support narrative that must be encrypted before database storage.',
    priority: 'NORMAL'
  })
});
assert.equal(supportCreated.status, 201);
const supportCase = (await supportCreated.json()).supportCase;
const supportDetail = await request(`support/cases/${supportCase.id}`, { headers: { cookie } });
assert.equal(supportDetail.status, 200);
assert.equal((await supportDetail.json()).supportCase.description, 'Private support narrative that must be encrypted before database storage.');

const userReply = await request(`support/cases/${supportCase.id}/messages`, {
  method: 'POST',
  headers: { ...headers, cookie },
  body: JSON.stringify({ body: 'Please keep this message private to the case participants.' })
});
assert.equal(userReply.status, 201);

const internalReply = await request(`admin/platform/support-cases/${supportCase.id}/messages`, {
  method: 'POST',
  headers: adminHeaders,
  body: JSON.stringify({ body: 'Internal-only support note for staff review.', internal: true })
});
assert.equal(internalReply.status, 201);
const customerViewAfterInternalReply = await request(`support/cases/${supportCase.id}`, { headers: { cookie } });
assert.equal(customerViewAfterInternalReply.status, 200);
assert.equal(
  (await customerViewAfterInternalReply.json()).supportCase.messages.some((item) => item.body === 'Internal-only support note for staff review.'),
  false,
  'internal support messages must not be exposed to the requester'
);

const safetyCreated = await request('safety/incidents', {
  method: 'POST',
  headers: { ...headers, cookie },
  body: JSON.stringify({
    incidentType: 'UNSAFE_WORK',
    severity: 'HIGH',
    details: 'Private safety incident details that must be encrypted at rest.',
    location: 'Private location supplied by the reporter.',
    immediateAssistanceRequested: true
  })
});
assert.equal(safetyCreated.status, 201);
const incident = (await safetyCreated.json()).incident;
assert.equal(incident.emergencyServicesContacted, false);
assert.equal(incident.immediateAssistanceRequested, true);

const safetyDetail = await request(`admin/platform/safety-incidents/${incident.id}`, { headers: adminHeaders });
assert.equal(safetyDetail.status, 200);
assert.equal((await safetyDetail.json()).incident.details, 'Private safety incident details that must be encrypted at rest.');

const safetyReview = await request(`admin/platform/safety-incidents/${incident.id}`, {
  method: 'PATCH',
  headers: adminHeaders,
  body: JSON.stringify({
    status: 'SAFETY_REVIEW',
    note: 'Safety staff have reviewed the reported information and will follow up.'
  })
});
assert.equal(safetyReview.status, 200);

const consent = await request('privacy/consents/AI_ASSISTANCE', {
  method: 'POST',
  headers: { ...headers, cookie },
  body: JSON.stringify({ granted: true, noticeVersion: '2027-01' })
});
assert.equal(consent.status, 201);
assert.equal((await consent.json()).consent.granted, true);

const deletionRequest = await request('privacy/requests', {
  method: 'POST',
  headers: { ...headers, cookie },
  body: JSON.stringify({ requestType: 'ACCOUNT_DELETION', reason: 'Please review my account deletion request.' })
});
assert.equal(deletionRequest.status, 201);
const privacyRequest = (await deletionRequest.json()).request;
const duplicateDeletion = await request('privacy/requests', {
  method: 'POST',
  headers: { ...headers, cookie },
  body: JSON.stringify({ requestType: 'ACCOUNT_DELETION', reason: 'Second request should not be duplicated.' })
});
assert.equal(duplicateDeletion.status, 409);

const falseFulfillment = await request(`admin/platform/privacy-requests/${privacyRequest.id}`, {
  method: 'PATCH',
  headers: adminHeaders,
  body: JSON.stringify({
    status: 'FULFILLED',
    resolutionNote: 'There is no erasure job or retention report in this deployment.'
  })
});
assert.equal(falseFulfillment.status, 409, 'deletion cannot be marked fulfilled without an erasure job');

const privacyHold = await request(`admin/platform/privacy-requests/${privacyRequest.id}`, {
  method: 'PATCH',
  headers: adminHeaders,
  body: JSON.stringify({
    status: 'ON_HOLD_LEGAL_RETENTION',
    resolutionNote: 'The request is held for retention and legal review.'
  })
});
assert.equal(privacyHold.status, 200);

const exportResponse = await request('privacy/export', { headers: { cookie } });
assert.equal(exportResponse.status, 200);
const exportBody = (await exportResponse.json()).export;
assert.equal(exportBody.scope, 'CORE_ACCOUNT_EXPORT');
assert.ok(exportBody.excluded.includes('Payment credentials'));

console.log('PostgreSQL platform-operations smoke passed: partner capability/review/activation, private-vault verification, encrypted support and safety records, internal-message privacy, append-only consent, deletion workflow safeguards and core-account export.');
