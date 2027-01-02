import assert from 'node:assert/strict';
import pg from 'pg';
import { grantAdminByEmail } from '../scripts/grant-admin.mjs';

const { Pool } = pg;
const baseUrl = process.env.USEME_API_URL || 'http://127.0.0.1:4200/api';
const origin = new URL(baseUrl).origin;
const suffix = Date.now();
const password = 'A-safe-useme-middlemanship-smoke-2027';
const webHeaders = { 'content-type': 'application/json', 'x-useme-client': 'web', origin };
const mobileHeaders = { 'content-type': 'application/json', 'x-useme-client': 'mobile' };

async function request(path, options = {}) {
  return fetch(new URL(path, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'), options);
}

async function registerCustomer(email) {
  const response = await request('auth/register', {
    method: 'POST',
    headers: webHeaders,
    body: JSON.stringify({
      email,
      displayName: 'Needs Route Smoke Customer',
      password,
      termsAccepted: true,
      privacyAccepted: true,
      communityGuidelinesAccepted: true
    })
  });
  assert.equal(response.status, 201);
  return response.headers.get('set-cookie');
}

const publicAdminAttempt = await request('auth/register', {
  method: 'POST',
  headers: webHeaders,
  body: JSON.stringify({
    email: 'public-admin-' + suffix + '@example.test',
    displayName: 'Public Admin Attempt',
    password,
    role: 'admin',
    termsAccepted: true,
    privacyAccepted: true,
    communityGuidelinesAccepted: true
  })
});
assert.equal(publicAdminAttempt.status, 400, 'public registration must reject administrator as an unsupported role');

const ownerCookie = await registerCustomer('needs-owner-' + suffix + '@example.test');
const otherCookie = await registerCustomer('needs-other-' + suffix + '@example.test');
assert.ok(ownerCookie?.includes('useme_session='));

const created = await request('needs', {
  method: 'POST',
  headers: { ...webHeaders, cookie: ownerCookie },
  body: JSON.stringify({
    description: 'I need an electrician to repair household wiring.',
    location: { city: 'Test City', country: 'IN' },
    budgetMinor: 125000,
    currency: 'INR',
    urgency: 'NORMAL',
    originalLanguage: 'en'
  })
});
assert.equal(created.status, 201);
const need = (await created.json()).need;
assert.equal(need.category, 'HOME_SERVICES');
assert.equal(need.requiresHumanReview, true);
assert.equal(need.budgetMinor, '125000');

const ownList = await request('needs', { headers: { cookie: ownerCookie } });
assert.equal(ownList.status, 200);
assert.ok((await ownList.json()).needs.some((item) => item.id === need.id));

const otherRead = await request('needs/' + need.id, { headers: { cookie: otherCookie } });
assert.equal(otherRead.status, 404, 'another customer must not read this need');

const caseCreated = await request('needs/' + need.id + '/cases', {
  method: 'POST',
  headers: { ...webHeaders, cookie: ownerCookie }
});
assert.equal(caseCreated.status, 201);
const middlemanshipCase = (await caseCreated.json()).case;
const casePath = 'middlemanship/cases/' + middlemanshipCase.id;

const repeatedCase = await request('needs/' + need.id + '/cases', { method: 'POST', headers: { ...webHeaders, cookie: ownerCookie } });
assert.equal(repeatedCase.status, 201);
assert.equal((await repeatedCase.json()).case.id, middlemanshipCase.id);

const repeatedCase = await request('needs/' + need.id + '/cases', { method: 'POST', headers: { ...webHeaders, cookie: ownerCookie } });
assert.equal(repeatedCase.status, 201);
assert.equal((await repeatedCase.json()).case.id, middlemanshipCase.id);

const ownCase = await request(casePath, { headers: { cookie: ownerCookie } });
assert.equal(ownCase.status, 200);
assert.equal((await ownCase.json()).case.need.id, need.id);

const otherCase = await request(casePath, { headers: { cookie: otherCookie } });
assert.equal(otherCase.status, 404, 'another customer must not read this case');

const workerRegistration = await request('auth/native/register', {
  method: 'POST',
  headers: mobileHeaders,
  body: JSON.stringify({
    email: 'needs-worker-' + suffix + '@example.test',
    displayName: 'Unassigned Smoke Worker',
    password,
    role: 'worker',
    termsAccepted: true,
    privacyAccepted: true,
    communityGuidelinesAccepted: true
  })
});
assert.equal(workerRegistration.status, 201);
const workerTokens = (await workerRegistration.json()).tokens;
const workerHeaders = { ...mobileHeaders, authorization: 'Bearer ' + workerTokens.accessToken };

const unassignedCase = await request(casePath, { headers: workerHeaders });
assert.equal(unassignedCase.status, 404, 'unassigned workers must not discover customer cases');
const workerQueueBefore = await request('middlemanship/cases', { headers: workerHeaders });
assert.equal(workerQueueBefore.status, 200);
assert.equal((await workerQueueBefore.json()).cases.some((item) => item.id === middlemanshipCase.id), false);
const workerQueueBefore = await request('middlemanship/cases', { headers: workerHeaders });
assert.equal(workerQueueBefore.status, 200);
assert.equal((await workerQueueBefore.json()).cases.some((item) => item.id === middlemanshipCase.id), false);

const workerMe = await request('auth/me', { headers: workerHeaders });
assert.equal(workerMe.status, 200);
const workerUserId = (await workerMe.json()).user.id;
const categoriesResponse = await request('services/categories');
assert.equal(categoriesResponse.status, 200);

function flatten(items) {
  return items.flatMap((item) => [item, ...flatten(item.children || [])]);
}
const assignmentCategory = flatten((await categoriesResponse.json()).categories)
  .find((item) => item.slug === 'handyman-service' && item.launchStatus === 'AVAILABLE');
assert.ok(assignmentCategory, 'the service catalogue must contain an available category');

const skill = await request('workers/me/skills', {
  method: 'POST',
  headers: workerHeaders,
  body: JSON.stringify({
    categoryId: assignmentCategory.id,
    skillName: 'General handyman',
    proficiency: 'BASIC'
  })
});
assert.equal(skill.status, 201);

const availability = await request('workers/me/availability', {
  method: 'PATCH',
  headers: workerHeaders,
  body: JSON.stringify({ availability: 'AVAILABLE' })
});
assert.equal(availability.status, 200);

const deniedAssignment = await request(casePath + '/assignments', {
  method: 'POST',
  headers: { ...webHeaders, cookie: ownerCookie },
  body: JSON.stringify({
    serviceCategory: assignmentCategory.id,
    providerId: workerUserId,
    contractingModel: 'FACILITATOR'
  })
});
assert.equal(deniedAssignment.status, 403, 'customers must not assign providers');

const deniedTransition = await request(casePath + '/status', {
  method: 'PATCH',
  headers: { ...webHeaders, cookie: ownerCookie },
  body: JSON.stringify({ status: 'MATCHING', expectedVersion: 1 })
});
assert.equal(deniedTransition.status, 403, 'customers must not transition staff-managed cases');

const deniedAudit = await request(casePath + '/audit', { headers: { cookie: ownerCookie } });
assert.equal(deniedAudit.status, 403, 'audit inspection must be staff-only');

const ownerMe = await request('auth/me', { headers: { cookie: ownerCookie } });
assert.equal(ownerMe.status, 200);
const ownerEmail = (await ownerMe.json()).user.email;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let firstGrant;
let repeatedGrant;
try {
  firstGrant = await grantAdminByEmail(pool, ownerEmail);
  repeatedGrant = await grantAdminByEmail(pool, ownerEmail);
} finally {
  await pool.end();
}
assert.equal(firstGrant.granted, true);
assert.equal(repeatedGrant.granted, false, 'repeated admin provisioning must be idempotent');
const adminQueue = await request('middlemanship/cases', { headers: { cookie: ownerCookie } });
assert.equal(adminQueue.status, 200);
assert.ok((await adminQueue.json()).cases.some((item) => item.id === middlemanshipCase.id));
const adminQueue = await request('middlemanship/cases', { headers: { cookie: ownerCookie } });
assert.equal(adminQueue.status, 200);
assert.ok((await adminQueue.json()).cases.some((item) => item.id === middlemanshipCase.id));

const adminAssignment = await request(casePath + '/assignments', {
  method: 'POST',
  headers: { ...webHeaders, cookie: ownerCookie },
  body: JSON.stringify({
    serviceCategory: assignmentCategory.id,
    providerId: workerUserId,
    contractingModel: 'FACILITATOR',
    quoteMinor: 125000,
    currency: 'INR'
  })
});
assert.equal(adminAssignment.status, 201);
const assignment = (await adminAssignment.json()).assignment;
assert.equal(assignment.status, 'PROPOSED');
const workerQueueAfter = await request('middlemanship/cases', { headers: workerHeaders });
assert.equal(workerQueueAfter.status, 200);
assert.ok((await workerQueueAfter.json()).cases.some((item) => item.id === middlemanshipCase.id));
const workerQueueAfter = await request('middlemanship/cases', { headers: workerHeaders });
assert.equal(workerQueueAfter.status, 200);
assert.ok((await workerQueueAfter.json()).cases.some((item) => item.id === middlemanshipCase.id));

const pendingLocation = await request(casePath, { headers: workerHeaders });
assert.equal(pendingLocation.status, 200);
assert.equal((await pendingLocation.json()).case.need.location, null, 'proposed providers must not see location');

const workerResponse = await request('middlemanship/assignments/' + assignment.id + '/respond', {
  method: 'PATCH',
  headers: workerHeaders,
  body: JSON.stringify({ status: 'ACCEPTED' })
});
assert.equal(workerResponse.status, 200);
assert.equal((await workerResponse.json()).assignment.status, 'ACCEPTED');

const acceptedLocation = await request(casePath, { headers: workerHeaders });
assert.equal(acceptedLocation.status, 200);
assert.deepEqual((await acceptedLocation.json()).case.need.location, { city: 'Test City', country: 'IN' });

const adminTransition = await request(casePath + '/status', {
  method: 'PATCH',
  headers: { ...webHeaders, cookie: ownerCookie },
  body: JSON.stringify({ status: 'QUOTED', expectedVersion: 2 })
});
assert.equal(adminTransition.status, 200);
assert.equal((await adminTransition.json()).transition.status, 'QUOTED');

const adminAudit = await request(casePath + '/audit', { headers: { cookie: ownerCookie } });
assert.equal(adminAudit.status, 200);
const events = (await adminAudit.json()).events;
assert.ok(events.length >= 4, 'case audit must include creation, assignment, response and transition');

console.log('Needs/middlemanship route smoke passed: ownership, worker privacy, audited admin provisioning, assignment, acceptance and staff-only controls.');
