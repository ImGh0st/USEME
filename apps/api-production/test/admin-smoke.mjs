import assert from 'node:assert/strict';
import pg from 'pg';
import { grantAdminByEmail } from '../scripts/grant-admin.mjs';

const { Pool } = pg;
const baseUrl = process.env.USEME_API_URL || 'http://127.0.0.1:4200/api';
const origin = new URL(baseUrl).origin;
const suffix = Date.now();
const password = 'A-safe-useme-admin-smoke-password-2027';
const headers = { 'content-type': 'application/json', 'x-useme-client': 'web', origin };

async function request(path, options = {}) {
  return fetch(new URL(path, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'), options);
}

const regularEmail = `admin-smoke-${suffix}@example.test`;
const registered = await request('auth/register', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    email: regularEmail,
    displayName: 'Admin Control Centre Smoke',
    password,
    termsAccepted: true,
    privacyAccepted: true,
    communityGuidelinesAccepted: true
  })
});
assert.equal(registered.status, 201);
const cookie = registered.headers.get('set-cookie');
assert.ok(cookie?.includes('useme_session='));

const deniedBeforeProvisioning = await request('admin/users', { headers: { cookie } });
assert.equal(deniedBeforeProvisioning.status, 403, 'a normal account must not enter the admin control centre');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let firstGrant;
let repeatedGrant;
try {
  firstGrant = await grantAdminByEmail(pool, regularEmail);
  repeatedGrant = await grantAdminByEmail(pool, regularEmail);
} finally {
  await pool.end();
}
assert.equal(firstGrant.granted, true);
assert.equal(repeatedGrant.granted, false, 'admin provisioning must be idempotent');

const adminHeaders = { ...headers, cookie };
for (const endpoint of ['admin/overview', 'admin/users', 'admin/bookings', 'admin/categories', 'admin/category-interests', 'admin/reviews']) {
  const response = await request(endpoint, { headers: adminHeaders });
  assert.equal(response.status, 200, `administrator endpoint ${endpoint} should be accessible`);
  const payload = await response.json();
  assert.ok(payload && typeof payload === 'object');
}

const divisionResponse = await request('admin/categories', {
  method: 'POST',
  headers: adminHeaders,
  body: JSON.stringify({
    name: 'Smoke Test Division',
    slug: `smoke-division-${suffix}`,
    description: 'Temporary category created by the PostgreSQL admin HTTP smoke test.'
  })
});
assert.equal(divisionResponse.status, 201);
const division = (await divisionResponse.json()).category;
assert.equal(division.launchStatus, 'CATEGORY');

const childResponse = await request('admin/categories', {
  method: 'POST',
  headers: adminHeaders,
  body: JSON.stringify({
    name: 'Smoke Test Service',
    slug: `smoke-service-${suffix}`,
    description: 'A child service for validating guarded service activation.',
    parentId: division.id
  })
});
assert.equal(childResponse.status, 201);
const child = (await childResponse.json()).category;
assert.equal(child.parentId, division.id);
assert.equal(child.launchStatus, 'AVAILABLE');

const invalidDivisionActivation = await request(`admin/categories/${division.id}/launch-status`, {
  method: 'PATCH',
  headers: adminHeaders,
  body: JSON.stringify({
    launchStatus: 'AVAILABLE',
    reviewNote: 'A division itself cannot be directly bookable.'
  })
});
assert.equal(invalidDivisionActivation.status, 400, 'a division must not be directly bookable');

const activation = await request(`admin/categories/${child.id}/launch-status`, {
  method: 'PATCH',
  headers: adminHeaders,
  body: JSON.stringify({
    launchStatus: 'VERIFICATION_REQUIRED',
    reviewNote: 'Verify provider qualifications before enabling this service category.'
  })
});
assert.equal(activation.status, 200);
assert.equal((await activation.json()).category.launchStatus, 'VERIFICATION_REQUIRED');

const customerEmail = `interest-customer-${suffix}@example.test`;
const customerRegister = await request('auth/register', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    email: customerEmail,
    displayName: 'Service Interest Smoke Customer',
    password,
    termsAccepted: true,
    privacyAccepted: true,
    communityGuidelinesAccepted: true
  })
});
assert.equal(customerRegister.status, 201);
const customerCookie = customerRegister.headers.get('set-cookie');
assert.ok(customerCookie?.includes('useme_session='));

const customerInterest = await request('marketplace/category-interest', {
  method: 'POST',
  headers: { ...headers, cookie: customerCookie },
  body: JSON.stringify({
    categoryId: child.id,
    note: 'Please notify me when the provider licence checks are complete.'
  })
});
assert.equal(customerInterest.status, 201);
const createdInterest = (await customerInterest.json()).interest;
assert.equal(createdInterest.categoryId, child.id);
assert.equal(createdInterest.status, 'OPEN');

const refreshedInterestQueue = await request('admin/category-interests', { headers: adminHeaders });
assert.equal(refreshedInterestQueue.status, 200);
assert.ok((await refreshedInterestQueue.json()).interests.some((item) => item.id === createdInterest.id));

const reviewedInterest = await request(`admin/category-interests/${createdInterest.id}`, {
  method: 'PATCH',
  headers: adminHeaders,
  body: JSON.stringify({
    status: 'CONTACTED',
    note: 'We contacted the customer with the current verification requirements.'
  })
});
assert.equal(reviewedInterest.status, 200);
assert.equal((await reviewedInterest.json()).interest.status, 'CONTACTED');

const repeatedInterest = await request('marketplace/category-interest', {
  method: 'POST',
  headers: { ...headers, cookie: customerCookie },
  body: JSON.stringify({
    categoryId: child.id,
    note: 'Please keep me updated on this service category.'
  })
});
assert.equal(repeatedInterest.status, 201);
assert.equal((await repeatedInterest.json()).interest.id, createdInterest.id, 'repeat submissions must upsert one interest per customer and category');

const disable = await request(`admin/categories/${child.id}`, {
  method: 'PATCH',
  headers: adminHeaders,
  body: JSON.stringify({ active: false })
});
assert.equal(disable.status, 200);
assert.equal((await disable.json()).category.active, false);

const reenable = await request(`admin/categories/${child.id}`, {
  method: 'PATCH',
  headers: adminHeaders,
  body: JSON.stringify({ active: true })
});
assert.equal(reenable.status, 200);
assert.equal((await reenable.json()).category.active, true);

console.log('PostgreSQL admin smoke passed: non-admin denial, audited operator provisioning, overview, users, bookings, categories, service-interest/review queues and controlled category activation.');
