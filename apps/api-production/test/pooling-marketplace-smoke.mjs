import assert from 'node:assert/strict';
import pg from 'pg';
import { grantAdminByEmail } from '../scripts/grant-admin.mjs';

const { Pool } = pg;
const baseUrl = process.env.USEME_API_URL || 'http://127.0.0.1:4200/api';
const origin = new URL(baseUrl).origin;
const suffix = Date.now();
const password = 'A-safe-pooling-marketplace-smoke-2027';
const headers = { 'content-type': 'application/json', 'x-useme-client': 'web', origin };

async function request(path, options = {}) {
  return fetch(new URL(path, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'), options);
}

async function register(email, displayName, role = 'customer') {
  const response = await request('auth/register', {
    method: 'POST', headers,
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

const worker = await register(`pool-worker-${suffix}@example.test`, 'Pooling Smoke Worker', 'worker');
const workerHeaders = { ...headers, cookie: worker.cookie };
const admin = await register(`pool-admin-${suffix}@example.test`, 'Pooling Smoke Admin');
const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const granted = await grantAdminByEmail(adminPool, `pool-admin-${suffix}@example.test`);
  assert.equal(granted.granted, true);
} finally {
  await adminPool.end();
}
const adminHeaders = { ...headers, cookie: admin.cookie };

const publicRules = await request('pool/rules?region=IN-AP');
assert.equal(publicRules.status, 200);
const rulePayload = await publicRules.json();
assert.equal(rulePayload.regionCode, 'IN-AP');
const carRule = rulePayload.rules.find((item) => item.poolKind === 'PASSENGER' && item.vehicleClass === 'CAR');
assert.ok(carRule);
assert.equal(carRule.status, 'PENDING_LEGAL_REVIEW');
assert.equal(carRule.available, false);

const adminRules = await request('admin/pool/rules', { headers: adminHeaders });
assert.equal(adminRules.status, 200);
const rules = (await adminRules.json()).rules;
assert.ok(rules.some((item) => item.regionCode === 'IN-AP' && item.poolKind === 'GOODS' && item.vehicleClass === 'TRUCK'));
assert.ok(rules.every((item) => item.status !== 'ACTIVE'), 'no pooling market is active by default');

const vehicleResponse = await request('pool/vehicles', {
  method: 'POST', headers: workerHeaders,
  body: JSON.stringify({
    vehicleClass: 'CAR',
    usageType: 'PRIVATE_NON_TRANSPORT',
    registrationNumber: 'AP09AB1234',
    seatCapacity: 5
  })
});
assert.equal(vehicleResponse.status, 201);
const vehicle = (await vehicleResponse.json()).vehicle;
assert.equal(vehicle.registrationLast4, '1234');
assert.equal(vehicle.verificationStatus, 'PENDING_REVIEW');

const duplicateVehicle = await request('pool/vehicles', {
  method: 'POST', headers: workerHeaders,
  body: JSON.stringify({
    vehicleClass: 'CAR',
    usageType: 'PRIVATE_NON_TRANSPORT',
    registrationNumber: 'AP09AB1234',
    seatCapacity: 5
  })
});
assert.equal(duplicateVehicle.status, 409, 'registration fingerprint must prevent duplicate vehicle registration');

const testPool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const stored = await testPool.query(
    'SELECT registration_encrypted, registration_fingerprint FROM pool_vehicles WHERE id = $1',
    [vehicle.id]
  );
  assert.equal(stored.rowCount, 1);
  assert.match(stored.rows[0].registration_encrypted, /^enc:v1:/);
  assert.notEqual(stored.rows[0].registration_encrypted, 'AP09AB1234');
  assert.match(stored.rows[0].registration_fingerprint, /^[a-f0-9]{64}$/);
} finally {
  await testPool.end();
}

const invalidVaultReference = await request(`pool/vehicles/${vehicle.id}/documents`, {
  method: 'POST', headers: workerHeaders,
  body: JSON.stringify({ documentType: 'DRIVER_LICENCE', privateVaultReference: 'https://public.example.test/license.pdf' })
});
assert.equal(invalidVaultReference.status, 400, 'public URLs must not be accepted as private document vault references');

const requiredDocuments = ['DRIVER_LICENCE', 'REGISTRATION', 'MOTOR_INSURANCE', 'STATE_POOL_AUTHORIZATION'];
const documentRows = [];
for (const type of requiredDocuments) {
  const submitted = await request(`pool/vehicles/${vehicle.id}/documents`, {
    method: 'POST', headers: workerHeaders,
    body: JSON.stringify({ documentType: type, privateVaultReference: `vault://ci/pooling/${type.toLowerCase()}-001` })
  });
  assert.equal(submitted.status, 201);
  const document = (await submitted.json()).document;
  assert.equal(document.status, 'PENDING_REVIEW');
  documentRows.push(document);
}

const vaultPool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const docs = await vaultPool.query(
    'SELECT provider_reference FROM pool_vehicle_documents WHERE vehicle_id = $1',
    [vehicle.id]
  );
  assert.equal(docs.rowCount, requiredDocuments.length);
  assert.ok(docs.rows.every((item) => /^enc:v1:/.test(item.provider_reference)));
} finally {
  await vaultPool.end();
}

const adminVehicles = await request('admin/pool/vehicles', { headers: adminHeaders });
assert.equal(adminVehicles.status, 200);
assert.ok((await adminVehicles.json()).vehicles.some((item) => item.id === vehicle.id && item.registrationLast4 === '1234'));

const adminDocuments = await request(`admin/pool/vehicles/${vehicle.id}/documents`, { headers: adminHeaders });
assert.equal(adminDocuments.status, 200);
const docsForReview = (await adminDocuments.json()).documents;
assert.equal(docsForReview.length, requiredDocuments.length);
assert.ok(docsForReview.every((item) => item.hasPrivateVaultReference));

const prematureVerification = await request(`admin/pool/vehicles/${vehicle.id}/documents/${documentRows[0].id}`, {
  method: 'PATCH', headers: adminHeaders,
  body: JSON.stringify({ status: 'VERIFIED', reviewNote: 'Synthetic check without an evidence acknowledgement.' })
});
assert.equal(prematureVerification.status, 409, 'documents must not be verified without explicit evidence review');

for (const document of documentRows) {
  const reviewed = await request(`admin/pool/vehicles/${vehicle.id}/documents/${document.id}`, {
    method: 'PATCH', headers: adminHeaders,
    body: JSON.stringify({
      status: 'VERIFIED',
      evidenceChecked: true,
      reviewNote: 'Synthetic CI-only evidence review; never use this fixture as real vehicle authorization.'
    })
  });
  assert.equal(reviewed.status, 200);
  assert.equal((await reviewed.json()).document.status, 'VERIFIED');
}

const workerVehicles = await request('pool/vehicles/me', { headers: workerHeaders });
assert.equal(workerVehicles.status, 200);
assert.equal((await workerVehicles.json()).vehicles.find((item) => item.id === vehicle.id).verificationStatus, 'VERIFIED');

const departureAt = new Date(Date.now() + 2 * 86400000).toISOString();
const tripInput = {
  poolKind: 'PASSENGER',
  vehicleId: vehicle.id,
  regionCode: 'IN-AP',
  originArea: 'Vijayawada',
  destinationArea: 'Hyderabad',
  departureAt,
  notes: 'Synthetic CI trip; no transport service is actually operated.',
  contributionMode: 'COST_SHARE',
  contributionAmountPaise: 10000,
  estimatedTripCostPaise: 50000,
  seatsOffered: 2
};

const draftTripResponse = await request('pool/trips', {
  method: 'POST', headers: workerHeaders,
  body: JSON.stringify(tripInput)
});
assert.equal(draftTripResponse.status, 201);
const draftTrip = (await draftTripResponse.json()).trip;
assert.equal(draftTrip.status, 'DRAFT');
assert.match(draftTrip.publicationReason, /not legally enabled/i);

const hiddenDraft = await request(`pool/trips/${draftTrip.id}`, { headers: { ...headers, cookie: admin.cookie } });
assert.equal(hiddenDraft.status, 404, 'draft trips must not be visible to non-host accounts');

const noEvidenceActivation = await request('admin/pool/rules/IN-AP/PASSENGER/CAR', {
  method: 'PATCH', headers: adminHeaders,
  body: JSON.stringify({
    status: 'ACTIVE',
    legalReviewReference: 'CI-LEGAL-REFERENCE',
    transportAuthorityReference: 'CI-AUTHORITY-REFERENCE',
    aggregatorLicenceReference: 'CI-LICENCE-REFERENCE',
    insuranceReviewReference: 'CI-INSURANCE-REFERENCE',
    reviewNote: 'A synthetic note without evidence confirmation is not sufficient for activation.'
  })
});
assert.equal(noEvidenceActivation.status, 409, 'market activation must require explicit evidence confirmation');

const activatedRule = await request('admin/pool/rules/IN-AP/PASSENGER/CAR', {
  method: 'PATCH', headers: adminHeaders,
  body: JSON.stringify({
    status: 'ACTIVE',
    operatingMode: 'DIRECT_AGGREGATOR',
    legalReviewReference: 'CI-LEGAL-REVIEW-FIXTURE',
    transportAuthorityReference: 'CI-TRANSPORT-AUTH-FIXTURE',
    aggregatorLicenceReference: 'CI-AGGREGATOR-LIC-FIXTURE',
    insuranceReviewReference: 'CI-INSURANCE-REVIEW-FIXTURE',
    reviewNote: 'Synthetic CI fixture activation only; this is not a real transport permit, licence or insurance approval.',
    evidenceChecked: true
  })
});
assert.equal(activatedRule.status, 200);
assert.equal((await activatedRule.json()).rule.status, 'ACTIVE');

const tripResponse = await request('pool/trips', {
  method: 'POST', headers: workerHeaders,
  body: JSON.stringify(tripInput)
});
assert.equal(tripResponse.status, 201);
const trip = (await tripResponse.json()).trip;
assert.equal(trip.status, 'PUBLISHED');
assert.equal(trip.seatsRemaining, 2);
assert.equal(trip.contributionAmountPaise, '10000');

const publicTrips = await request('pool/trips?region=IN-AP&origin=Vijayawada&destination=Hyderabad&kind=PASSENGER');
assert.equal(publicTrips.status, 200);
assert.ok((await publicTrips.json()).trips.some((item) => item.id === trip.id));

const customer = await register(`pool-customer-${suffix}@example.test`, 'Pooling Smoke Customer');
const customerHeaders = { ...headers, cookie: customer.cookie };

const selfJoin = await request(`pool/trips/${trip.id}/requests`, {
  method: 'POST', headers: workerHeaders,
  body: JSON.stringify({ quantity: 1, message: 'Host must not join own trip.' })
});
assert.equal(selfJoin.status, 403, 'workers without customer role must not use the customer join endpoint');

const joinResponse = await request(`pool/trips/${trip.id}/requests`, {
  method: 'POST', headers: customerHeaders,
  body: JSON.stringify({ quantity: 2, message: 'Synthetic passenger request for CI only.' })
});
assert.equal(joinResponse.status, 201);
const joinRequest = (await joinResponse.json()).request;
assert.equal(joinRequest.status, 'PENDING');
assert.equal(joinRequest.amountPaise, '20000');
assert.match(joinRequest.message, /No payment is collected/);

const joinPool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const row = await joinPool.query(
    'SELECT seats_remaining, status FROM pool_trips WHERE id = $1',
    [trip.id]
  );
  assert.equal(Number(row.rows[0].seats_remaining), 2, 'pending request must not reserve seats');
  assert.equal(row.rows[0].status, 'PUBLISHED');
} finally {
  await joinPool.end();
}

const duplicateJoin = await request(`pool/trips/${trip.id}/requests`, {
  method: 'POST', headers: customerHeaders,
  body: JSON.stringify({ quantity: 1, message: 'Duplicate request test.' })
});
assert.equal(duplicateJoin.status, 409, 'one join request per user per trip must be enforced');

const hostView = await request(`pool/trips/${trip.id}`, { headers: workerHeaders });
assert.equal(hostView.status, 200);
assert.ok((await hostView.json()).trip.requests.some((item) => item.id === joinRequest.id && item.requesterUserId === customer.user.id));

const accepted = await request(`pool/trips/${trip.id}/requests/${joinRequest.id}/respond`, {
  method: 'POST', headers: workerHeaders,
  body: JSON.stringify({ decision: 'ACCEPT' })
});
assert.equal(accepted.status, 200);
const acceptedTrip = (await accepted.json()).trip;
assert.equal(acceptedTrip.status, 'FULL');
assert.equal(acceptedTrip.seatsRemaining, 0);
assert.equal(acceptedTrip.requests.find((item) => item.id === joinRequest.id).status, 'ACCEPTED');

const publicAfterFull = await request('pool/trips?region=IN-AP');
assert.equal(publicAfterFull.status, 200);
assert.ok(!(await publicAfterFull.json()).trips.some((item) => item.id === trip.id));

const cancelTrip = await request(`pool/trips/${trip.id}/cancel`, {
  method: 'POST', headers: workerHeaders,
  body: JSON.stringify({ reason: 'Synthetic CI trip fixture has completed its workflow test.' })
});
assert.equal(cancelTrip.status, 200);
assert.equal((await cancelTrip.json()).trip.status, 'CANCELLED');

const customerTrips = await request('pool/trips/me', { headers: customerHeaders });
assert.equal(customerTrips.status, 200);
assert.equal((await customerTrips.json()).joined.find((item) => item.id === trip.id).myRequest.status, 'CANCELLED');

const intrusion = await register(`pool-intruder-${suffix}@example.test`, 'Pooling Smoke Intruder');
const draftAfterCancel = await request(`pool/trips/${draftTrip.id}`, { headers: { ...headers, cookie: intrusion.cookie } });
assert.equal(draftAfterCancel.status, 404);

const auditPool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const audit = await auditPool.query(
    "SELECT count(*)::int AS total FROM admin_audit_logs WHERE actor_user_id = (SELECT id FROM users WHERE email = $1) AND resource_type IN ('pool_market_rule','pool_vehicle_document')",
    [`pool-admin-${suffix}@example.test`]
  );
  assert.ok(audit.rows[0].total >= requiredDocuments.length + 1, 'market and vehicle-document reviews must be audited');
} finally {
  await auditPool.end();
}

console.log('Pooling PostgreSQL smoke passed: disabled regional gates, encrypted registrations and vault refs, manual document review, host privacy, capacity-safe join acceptance, cancellation, role boundaries and no payment collection.');
