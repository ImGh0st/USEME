import assert from 'node:assert/strict';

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
      email, displayName: 'Needs Route Smoke Customer', password,
      termsAccepted: true, privacyAccepted: true, communityGuidelinesAccepted: true
    })
  });
  assert.equal(response.status, 201);
  return response.headers.get('set-cookie');
}

const ownerCookie = await registerCustomer(`needs-owner-${suffix}@example.test`);
const otherCookie = await registerCustomer(`needs-other-${suffix}@example.test`);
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

const otherRead = await request(`needs/${need.id}`, { headers: { cookie: otherCookie } });
assert.equal(otherRead.status, 404, 'another customer must not read this need');

const caseCreated = await request(`needs/${need.id}/cases`, {
  method: 'POST',
  headers: { ...webHeaders, cookie: ownerCookie }
});
assert.equal(caseCreated.status, 201);
const middlemanshipCase = (await caseCreated.json()).case;

const ownCase = await request(`middlemanship/cases/${middlemanshipCase.id}`, {
  headers: { cookie: ownerCookie }
});
assert.equal(ownCase.status, 200);
assert.equal((await ownCase.json()).case.need.id, need.id);

const otherCase = await request(`middlemanship/cases/${middlemanshipCase.id}`, {
  headers: { cookie: otherCookie }
});
assert.equal(otherCase.status, 404, 'another customer must not read this case');

const workerRegistration = await request('auth/native/register', {
  method: 'POST',
  headers: mobileHeaders,
  body: JSON.stringify({
    email: `needs-worker-${suffix}@example.test`,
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
const worker = await request(`middlemanship/cases/${middlemanshipCase.id}`, {
  headers: { ...mobileHeaders, authorization: `Bearer ${workerTokens.accessToken}` }
});
assert.equal(worker.status, 404, 'unassigned workers must not discover customer cases');

const assignment = await request(`middlemanship/cases/${middlemanshipCase.id}/assignments`, {
  method: 'POST',
  headers: { ...webHeaders, cookie: ownerCookie },
  body: JSON.stringify({
    serviceCategory: 'electrician',
    providerId: '00000000-0000-4000-8000-000000000000',
    contractingModel: 'FACILITATOR'
  })
});
assert.equal(assignment.status, 403, 'customers cannot assign providers');

const transition = await request(`middlemanship/cases/${middlemanshipCase.id}/status`, {
  method: 'PATCH',
  headers: { ...webHeaders, cookie: ownerCookie },
  body: JSON.stringify({ status: 'MATCHING', expectedVersion: 1 })
});
assert.equal(transition.status, 403, 'customers cannot run staff case transitions');

const audit = await request(`middlemanship/cases/${middlemanshipCase.id}/audit`, {
  headers: { cookie: ownerCookie }
});
assert.equal(audit.status, 403, 'audit inspection is staff-only');

console.log('Needs/middlemanship route smoke passed: create, ownership, case workflow, worker privacy and staff-only controls.');
