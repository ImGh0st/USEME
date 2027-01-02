import assert from 'node:assert/strict';
import pg from 'pg';
import { grantAdminByEmail } from '../scripts/grant-admin.mjs';

const { Pool } = pg;
const baseUrl = process.env.USEME_API_URL || 'http://127.0.0.1:4200/api';
const origin = new URL(baseUrl).origin;
const suffix = Date.now();
const email = `revenue-admin-${suffix}@example.test`;
const password = 'A-safe-revenue-policy-smoke-2027';
const headers = { 'content-type': 'application/json', 'x-useme-client': 'web', origin };

async function request(path, options = {}) {
  return fetch(new URL(path, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'), options);
}

const registered = await request('auth/register', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    email, displayName: 'Revenue Policy Smoke Admin', password,
    termsAccepted: true, privacyAccepted: true, communityGuidelinesAccepted: true
  })
});
assert.equal(registered.status, 201);
const cookie = registered.headers.get('set-cookie');
assert.ok(cookie?.includes('useme_session='));

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const provisioned = await grantAdminByEmail(pool, email);
  assert.equal(provisioned.granted, true);
} finally {
  await pool.end();
}
const adminHeaders = { ...headers, cookie };

const publicRulesResponse = await request('revenue/rules');
assert.equal(publicRulesResponse.status, 200);
const publicRules = (await publicRulesResponse.json()).rules;
assert.deepEqual(publicRules.map((item) => item.division).sort(), [
  'BUSINESS_SUBSCRIPTION', 'FEATURED_LISTING', 'MEMBERSHIP', 'PAY_PER_USE',
  'POOL_GOODS', 'POOL_PASSENGER', 'SERVICE', 'TRAVEL'
]);
assert.ok(publicRules.every((item) => item.enabled === false));
assert.ok(publicRules.every((item) => item.paymentCollectionConfigured === false));

const forbiddenAdminList = await request('revenue/admin/rules');
assert.equal(forbiddenAdminList.status, 401, 'admin policy is not public');

const adminRulesResponse = await request('revenue/admin/rules', { headers: adminHeaders });
assert.equal(adminRulesResponse.status, 200);
assert.equal((await adminRulesResponse.json()).rules.length, 8);

const shortDisclosure = await request('revenue/admin/rules/SERVICE', {
  method: 'PATCH', headers: adminHeaders,
  body: JSON.stringify({ enabled: false, disclosure: 'Too short' })
});
assert.equal(shortDisclosure.status, 400);

const wrongCollectionMode = await request('revenue/admin/rules/SERVICE', {
  method: 'PATCH', headers: adminHeaders,
  body: JSON.stringify({
    enabled: false, collectionMode: 'SUBSCRIPTION',
    disclosure: 'The service collection policy remains disabled for all customers.'
  })
});
assert.equal(wrongCollectionMode.status, 400);

const passengerOverLimit = await request('revenue/admin/rules/POOL_PASSENGER', {
  method: 'PATCH', headers: adminHeaders,
  body: JSON.stringify({
    enabled: true, providerCommissionBps: 2500, customerFeePaise: 0,
    collectionMode: 'POOL_COMMISSION',
    disclosure: 'Passenger pooling revenue is not authorized for this environment.',
    authorizationNote: 'A test-only authorization note used to verify the route.',
    poolingAuthorityConfirmed: true
  })
});
assert.equal(passengerOverLimit.status, 400, 'passenger pooling commission must obey the protected cap');

const poolingWithoutAuthority = await request('revenue/admin/rules/POOL_GOODS', {
  method: 'PATCH', headers: adminHeaders,
  body: JSON.stringify({
    enabled: true, providerCommissionBps: 500, customerFeePaise: 0,
    collectionMode: 'POOL_COMMISSION',
    disclosure: 'Goods pooling revenue remains disabled until authority is confirmed.',
    authorizationNote: 'A test-only authorization note used to verify the route.',
    poolingAuthorityConfirmed: false
  })
});
assert.equal(poolingWithoutAuthority.status, 400, 'pooling must not be monetized without explicit authority confirmation');

const travelWithoutPartnerAuthorization = await request('revenue/admin/rules/TRAVEL', {
  method: 'PATCH', headers: adminHeaders,
  body: JSON.stringify({
    enabled: true, providerCommissionBps: 100, customerFeePaise: 0,
    collectionMode: 'PARTNER_COMMISSION',
    disclosure: 'Travel provider fees must be disclosed and authorized by the partner.',
    authorizationNote: 'A test-only authorization note used to verify the route.'
  })
});
assert.equal(travelWithoutPartnerAuthorization.status, 400, 'travel provider fees require explicit partner authorization');

const membershipCommission = await request('revenue/admin/rules/MEMBERSHIP', {
  method: 'PATCH', headers: adminHeaders,
  body: JSON.stringify({
    enabled: false, providerCommissionBps: 1, customerFeePaise: 0,
    collectionMode: 'SUBSCRIPTION',
    disclosure: 'Membership fees must be disclosed as a customer subscription charge.'
  })
});
assert.equal(membershipCommission.status, 400, 'subscription policies must not define provider commission');

const enabledService = await request('revenue/admin/rules/SERVICE', {
  method: 'PATCH', headers: adminHeaders,
  body: JSON.stringify({
    enabled: true, providerCommissionBps: 175, customerFeePaise: 0,
    collectionMode: 'TRANSACTION_COMMISSION',
    disclosure: 'Any service commission must be disclosed before customer payment approval.',
    authorizationNote: 'A test-only authorization review note for the policy smoke test.'
  })
});
assert.equal(enabledService.status, 200);
const serviceRule = (await enabledService.json()).rule;
assert.equal(serviceRule.enabled, true);
assert.equal(serviceRule.providerCommissionBps, 175);
assert.equal(serviceRule.paymentCollectionConfigured, false);

const publicAfterEnable = await request('revenue/rules');
assert.equal(publicAfterEnable.status, 200);
const publicServiceRule = (await publicAfterEnable.json()).rules.find((item) => item.division === 'SERVICE');
assert.equal(publicServiceRule.feeStatus, 'CONFIGURED_NOT_A_PAYMENT_CONFIRMATION');
assert.equal(publicServiceRule.paymentCollectionConfigured, false);

const disableService = await request('revenue/admin/rules/SERVICE', {
  method: 'PATCH', headers: adminHeaders,
  body: JSON.stringify({
    enabled: false, providerCommissionBps: 0, customerFeePaise: 0,
    collectionMode: 'TRANSACTION_COMMISSION',
    disclosure: 'Service marketplace charges are disabled in this deployment.'
  })
});
assert.equal(disableService.status, 200);
assert.equal((await disableService.json()).rule.enabled, false);

const finalPublic = await request('revenue/rules');
assert.equal(finalPublic.status, 200);
const finalRule = (await finalPublic.json()).rules.find((item) => item.division === 'SERVICE');
assert.equal(finalRule.enabled, false);
assert.equal(finalRule.feeStatus, 'NO_FEE_ENABLED_IN_THIS_BUILD');

const verifyPool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const audit = await verifyPool.query(
    "SELECT count(*)::int AS total FROM admin_audit_logs WHERE actor_user_id = (SELECT id FROM users WHERE email = $1)",
    [email]
  );
  assert.ok(audit.rows[0].total >= 2, 'revenue changes must be audited');
} finally {
  await verifyPool.end();
}

console.log('Revenue policy PostgreSQL smoke passed: seeded disabled rules, role-protected administration, validated commission/authorization constraints, public disclosure, audit and no fake payment collection.');
