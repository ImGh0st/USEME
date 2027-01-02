import assert from 'node:assert/strict';
import pg from 'pg';

const { Pool } = pg;
const baseUrl = process.env.USEME_API_URL || 'http://127.0.0.1:4200/api';
const origin = new URL(baseUrl).origin;
const suffix = Date.now();
const password = 'A-safe-private-connect-smoke-2027';
const headers = { 'content-type': 'application/json', 'x-useme-client': 'web', origin };

async function request(path, options = {}) {
  return fetch(new URL(path, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'), options);
}

async function register(email, displayName, role, phoneE164) {
  const response = await request('auth/register', {
    method: 'POST', headers,
    body: JSON.stringify({
      email, displayName, password, role, ...(phoneE164 ? { phoneE164 } : {}),
      termsAccepted: true, privacyAccepted: true, communityGuidelinesAccepted: true
    })
  });
  assert.equal(response.status, 201);
  return { user: (await response.json()).user, cookie: response.headers.get('set-cookie') };
}

const customer = await register('private-connect-customer-' + suffix + '@example.test', 'Private Connect Customer', 'customer', '+919876543210');
const worker = await register('private-connect-worker-' + suffix + '@example.test', 'Private Connect Worker', 'worker');
const intruder = await register('private-connect-intruder-' + suffix + '@example.test', 'Private Connect Intruder', 'customer');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let bookingId;
try {
  const category = await pool.query(
    "SELECT id FROM service_categories WHERE active = true AND launch_status = 'AVAILABLE' ORDER BY sort_order, name LIMIT 1"
  );
  assert.equal(category.rowCount, 1);
  const booking = await pool.query(
    "INSERT INTO bookings (customer_user_id, worker_user_id, category_id, title, service_address, status) VALUES ($1, $2, $3, 'Private Connect smoke', 'Synthetic test area', 'CONFIRMED') RETURNING id",
    [customer.user.id, worker.user.id, category.rows[0].id]
  );
  bookingId = booking.rows[0].id;
  const counts = await pool.query(
    'SELECT count(*)::int AS calls FROM booking_call_sessions WHERE booking_id = $1',
    [bookingId]
  );
  assert.equal(counts.rows[0].calls, 0);
} finally {
  await pool.end();
}

const customerHeaders = { ...headers, cookie: customer.cookie };
const workerHeaders = { ...headers, cookie: worker.cookie };
const intruderHeaders = { ...headers, cookie: intruder.cookie };

const phoneStatus = await request('me/phone-verification', { headers: customerHeaders });
assert.equal(phoneStatus.status, 200);
assert.equal((await phoneStatus.json()).verified, false);

const startVerification = await request('me/phone-verification/start', {
  method: 'POST',
  headers: customerHeaders,
  body: JSON.stringify({ phone: '+919876543210' })
});
assert.equal(startVerification.status, 503, 'phone verification must fail closed without an approved provider');

const privateCall = await request('bookings/' + bookingId + '/private-connect', {
  method: 'POST', headers: customerHeaders, body: JSON.stringify({})
});
assert.equal(privateCall.status, 503, 'masked calls must fail closed when the telephony provider is not configured');

const workerCall = await request('bookings/' + bookingId + '/private-connect', {
  method: 'POST', headers: workerHeaders, body: JSON.stringify({})
});
assert.equal(workerCall.status, 503);

const intruderCall = await request('bookings/' + bookingId + '/private-connect', {
  method: 'POST', headers: intruderHeaders, body: JSON.stringify({})
});
assert.equal(intruderCall.status, 404, 'unrelated accounts must not learn whether a booking exists or telephony is configured');

const verifyDb = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const challenges = await verifyDb.query(
    'SELECT count(*)::int AS total FROM phone_verification_challenges WHERE user_id = $1',
    [customer.user.id]
  );
  assert.equal(challenges.rows[0].total, 0, 'unconfigured provider must not create pretend challenges');
  const calls = await verifyDb.query(
    'SELECT count(*)::int AS total FROM booking_call_sessions WHERE booking_id = $1',
    [bookingId]
  );
  assert.equal(calls.rows[0].total, 0, 'unconfigured provider must not create pretend call sessions');
  const phone = await verifyDb.query(
    'SELECT phone_e164, phone_e164_encrypted, phone_fingerprint, phone_verified_at FROM users WHERE id = $1',
    [customer.user.id]
  );
  assert.equal(phone.rows[0].phone_e164, null, 'account registration must not store the raw phone number');
  assert.ok(Buffer.isBuffer(phone.rows[0].phone_e164_encrypted), 'encrypted phone value must be stored as PostgreSQL bytea');
  assert.match(phone.rows[0].phone_e164_encrypted.toString('utf8'), /^enc:v1:/, 'unverified phone details must be encrypted at rest');
  assert.match(phone.rows[0].phone_fingerprint, /^[a-f0-9]{64}$/, 'phone uniqueness must use a keyed fingerprint');
  assert.equal(phone.rows[0].phone_verified_at, null, 'registration must not mark a phone verified');
} finally {
  await verifyDb.end();
}

console.log('Private Connect PostgreSQL smoke passed: unconfigured telephony and phone verification fail closed, booking privacy is enforced, and no fictitious challenges/calls or plaintext phone numbers are stored.');
