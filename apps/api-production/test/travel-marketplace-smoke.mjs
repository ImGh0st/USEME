import assert from 'node:assert/strict';
import pg from 'pg';
import { grantAdminByEmail } from '../scripts/grant-admin.mjs';

const { Pool } = pg;
const baseUrl = process.env.USEME_API_URL || 'http://127.0.0.1:4200/api';
const origin = new URL(baseUrl).origin;
const suffix = Date.now();
const password = 'A-safe-travel-marketplace-smoke-2027';
const headers = { 'content-type': 'application/json', 'x-useme-client': 'web', origin };

async function request(path, options = {}) {
  return fetch(new URL(path, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'), options);
}

async function register(email, displayName, role = 'customer', businessName) {
  const response = await request('auth/register', {
    method: 'POST', headers,
    body: JSON.stringify({
      email, displayName, password, role, businessName,
      termsAccepted: true, privacyAccepted: true, communityGuidelinesAccepted: true
    })
  });
  assert.equal(response.status, 201, `registration should succeed for ${role}`);
  const cookie = response.headers.get('set-cookie');
  assert.ok(cookie?.includes('useme_session='));
  return { cookie, user: (await response.json()).user };
}

const adminEmail = `travel-admin-${suffix}@example.test`;
const admin = await register(adminEmail, 'Travel Smoke Admin');
const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const granted = await grantAdminByEmail(adminPool, adminEmail);
  assert.equal(granted.granted, true);
} finally {
  await adminPool.end();
}
const adminHeaders = { ...headers, cookie: admin.cookie };

const agencyEmail = `travel-agency-${suffix}@example.test`;
const agency = await register(agencyEmail, 'Travel Smoke Agency', 'business', 'Travel Smoke Business');
const agencyHeaders = { ...headers, cookie: agency.cookie };

const agencyCreated = await request('travel/agencies', {
  method: 'POST', headers: agencyHeaders,
  body: JSON.stringify({
    agencyName: 'Travel Smoke Agency',
    registrationType: 'TRAVEL_BUSINESS',
    licenseReference: 'TEST-LICENCE-REFERENCE-ONLY'
  })
});
assert.equal(agencyCreated.status, 201);
const agencyProfile = (await agencyCreated.json()).agency;
assert.equal(agencyProfile.verificationStatus, 'PENDING_REVIEW');

const pendingAgencyAccess = await request('travel/agent/requests', { headers: agencyHeaders });
assert.equal(pendingAgencyAccess.status, 403, 'unverified agencies must not receive customer travel details');

const verifiedAgency = await request(`admin/travel/agencies/${agencyProfile.id}`, {
  method: 'PATCH', headers: adminHeaders,
  body: JSON.stringify({
    status: 'VERIFIED',
    verificationNote: 'A test fixture review confirms the synthetic agency fixture may proceed.'
  })
});
assert.equal(verifiedAgency.status, 200);
assert.equal((await verifiedAgency.json()).agency.verificationStatus, 'VERIFIED');

const partnerListResponse = await request('travel/partners');
assert.equal(partnerListResponse.status, 200);
const partners = (await partnerListResponse.json()).partners;
const flightPartner = partners.find((item) => item.code === 'FLIGHT_PARTNER_REQUIRED');
assert.ok(flightPartner);
assert.equal(flightPartner.status, 'PARTNER_REQUIRED');

const customerEmail = `travel-customer-${suffix}@example.test`;
const customer = await register(customerEmail, 'Travel Smoke Customer');
const customerHeaders = { ...headers, cookie: customer.cookie };

const noConsent = await request('travel/requests', {
  method: 'POST', headers: customerHeaders,
  body: JSON.stringify({
    travelMode: 'FLIGHT', origin: 'Vijayawada', destination: 'Hyderabad',
    departureDate: '2027-01-10', adults: 1, children: 0,
    shareWithVerifiedAgencies: false
  })
});
assert.equal(noConsent.status, 400, 'travel details must not be shared without explicit consent');

const now = new Date();
const departure = new Date(now.getTime() + 5 * 86400000).toISOString().slice(0, 10);
const returnDate = new Date(now.getTime() + 8 * 86400000).toISOString().slice(0, 10);
const createRequest = await request('travel/requests', {
  method: 'POST', headers: customerHeaders,
  body: JSON.stringify({
    travelMode: 'FLIGHT', origin: 'Vijayawada', destination: 'Delhi',
    departureDate: departure, returnDate, adults: 2, children: 1,
    notes: 'Private notes for the synthetic end-to-end test.',
    shareWithVerifiedAgencies: true
  })
});
assert.equal(createRequest.status, 201);
const travelRequest = (await createRequest.json()).request;
assert.equal(travelRequest.origin, 'Vijayawada');
assert.equal(travelRequest.destination, 'Delhi');
assert.equal(travelRequest.status, 'OPEN');

const dataPool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const stored = await dataPool.query(
    'SELECT origin, destination, notes FROM travel_requests WHERE id = $1',
    [travelRequest.id]
  );
  assert.equal(stored.rowCount, 1);
  assert.notEqual(stored.rows[0].origin, 'Vijayawada', 'origin must be encrypted at rest');
  assert.notEqual(stored.rows[0].destination, 'Delhi', 'destination must be encrypted at rest');
  assert.notEqual(stored.rows[0].notes, 'Private notes for the synthetic end-to-end test.', 'notes must be encrypted at rest');
  assert.match(stored.rows[0].origin, /^enc:v1:/);
  assert.match(stored.rows[0].destination, /^enc:v1:/);
  assert.match(stored.rows[0].notes, /^enc:v1:/);
} finally {
  await dataPool.end();
}

const agentQueue = await request('travel/agent/requests', { headers: agencyHeaders });
assert.equal(agentQueue.status, 200);
const queueItems = (await agentQueue.json()).requests;
assert.ok(queueItems.some((item) => item.id === travelRequest.id));
assert.equal(queueItems.find((item) => item.id === travelRequest.id).origin, 'Vijayawada');

const partnerActivated = await request('admin/travel/partners/FLIGHT_PARTNER_REQUIRED', {
  method: 'PATCH', headers: adminHeaders,
  body: JSON.stringify({
    status: 'ACTIVE',
    authorizationConfirmed: true,
    statusNote: 'Synthetic CI fixture authorization; not a real provider contract.'
  })
});
assert.equal(partnerActivated.status, 200);
assert.equal((await partnerActivated.json()).partner.status, 'ACTIVE');

const invalidAvailability = await request(`travel/requests/${travelRequest.id}/offers`, {
  method: 'POST', headers: agencyHeaders,
  body: JSON.stringify({
    partnerCode: 'FLIGHT_PARTNER_REQUIRED',
    summary: 'Synthetic route quote',
    farePaise: 300000,
    availabilityCheckedAt: new Date(Date.now() + 120000).toISOString(),
    validUntil: new Date(Date.now() + 3600000).toISOString(),
    cancellationSummary: 'Synthetic cancellation policy for test.'
  })
});
assert.equal(invalidAvailability.status, 400, 'future availability checks must be rejected');

const offerResponse = await request(`travel/requests/${travelRequest.id}/offers`, {
  method: 'POST', headers: agencyHeaders,
  body: JSON.stringify({
    partnerCode: 'FLIGHT_PARTNER_REQUIRED',
    summary: 'Synthetic itinerary quote; no ticket has been issued.',
    farePaise: 300000,
    taxesPaise: 45000,
    serviceFeePaise: 10000,
    availabilityCheckedAt: new Date(Date.now() - 30000).toISOString(),
    validUntil: new Date(Date.now() + 3600000).toISOString(),
    cancellationSummary: 'Synthetic test cancellation conditions; confirm final terms with the provider.'
  })
});
assert.equal(offerResponse.status, 201);
const offer = (await offerResponse.json()).offer;
assert.equal(offer.status, 'OFFERED');
assert.equal(offer.totalPaise, '355000');
assert.equal(offer.currency, 'INR');

const selected = await request(`travel/requests/${travelRequest.id}/select-offer`, {
  method: 'POST', headers: customerHeaders,
  body: JSON.stringify({ offerId: offer.id })
});
assert.equal(selected.status, 200);
const selectedRequest = (await selected.json()).request;
assert.equal(selectedRequest.status, 'BOOKING_IN_PROGRESS');
assert.equal(selectedRequest.selectedOfferId, offer.id);
assert.equal(selectedRequest.offers.find((item) => item.id === offer.id).status, 'SELECTED');

const repeatSelection = await request(`travel/requests/${travelRequest.id}/select-offer`, {
  method: 'POST', headers: customerHeaders,
  body: JSON.stringify({ offerId: offer.id })
});
assert.equal(repeatSelection.status, 409, 'a travel offer cannot be selected twice');

const reportBooking = await request(`travel/requests/${travelRequest.id}/confirm-booking`, {
  method: 'POST', headers: agencyHeaders,
  body: JSON.stringify({ bookingReference: 'SYNTHETIC-BOOKING-REFERENCE-12345' })
});
assert.equal(reportBooking.status, 200);
const bookingReport = (await reportBooking.json()).booking;
assert.equal(bookingReport.status, 'BOOKING_REPORTED');
assert.equal(bookingReport.providerVerified, false);
assert.match(bookingReport.bookingReferenceMasked, /^SY/);
assert.match(bookingReport.message, /not independently validated/);

const support = await request(`travel/requests/${travelRequest.id}/support`, {
  method: 'POST', headers: customerHeaders,
  body: JSON.stringify({
    caseType: 'REFUND',
    description: 'Please help me understand the provider refund policy for this synthetic test request.'
  })
});
assert.equal(support.status, 202);
const supportCase = (await support.json()).supportCase;
assert.match(supportCase.message, /not submitted to the provider/);

const adminCases = await request('admin/travel/support-cases', { headers: adminHeaders });
assert.equal(adminCases.status, 200);
const cases = (await adminCases.json()).supportCases;
const storedCase = cases.find((item) => item.id === supportCase.id);
assert.ok(storedCase);
assert.match(storedCase.description, /provider refund policy/);

const updateCase = await request(`admin/travel/support-cases/${supportCase.id}`, {
  method: 'PATCH', headers: adminHeaders,
  body: JSON.stringify({ status: 'WAITING_FOR_PARTNER', resolutionNote: 'Waiting for the authorized partner to review the synthetic case.' })
});
assert.equal(updateCase.status, 200);
assert.equal((await updateCase.json()).supportCase.status, 'WAITING_FOR_PARTNER');

const finalDetail = await request(`travel/requests/${travelRequest.id}`, { headers: customerHeaders });
assert.equal(finalDetail.status, 200);
const detail = (await finalDetail.json()).request;
assert.equal(detail.status, 'REFUND_SUPPORT');
assert.equal(detail.supportCases.find((item) => item.id === supportCase.id).status, 'WAITING_FOR_PARTNER');

const intruder = await register(`travel-intruder-${suffix}@example.test`, 'Travel Smoke Intruder');
const hiddenRequest = await request(`travel/requests/${travelRequest.id}`, { headers: { ...headers, cookie: intruder.cookie } });
assert.equal(hiddenRequest.status, 404, 'travel requests must remain requester-private');

console.log('Travel PostgreSQL smoke passed: explicit route-sharing consent, encrypted route data, verified agency access, disabled provider defaults, authorized partner gating, quote selection, masked agent-reported booking, and support workflow.');
