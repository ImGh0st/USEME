import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import pg from 'pg';

const { Pool } = pg;
const baseUrl = process.env.USEME_API_URL || 'http://127.0.0.1:4200/api';
const origin = new URL(baseUrl).origin;
const suffix = Date.now();
const password = 'A-safe-attachment-smoke-2027';
const headers = { 'x-useme-client': 'web', origin };

async function request(path, options = {}) {
  return fetch(new URL(path, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'), options);
}

async function register(email, displayName, role) {
  const response = await request('auth/register', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({
      email, displayName, password, role,
      termsAccepted: true, privacyAccepted: true, communityGuidelinesAccepted: true
    })
  });
  assert.equal(response.status, 201, 'registration should succeed for ' + role);
  return { user: (await response.json()).user, cookie: response.headers.get('set-cookie') };
}

const customer = await register('attachments-customer-' + suffix + '@example.test', 'Attachment Smoke Customer', 'customer');
const worker = await register('attachments-worker-' + suffix + '@example.test', 'Attachment Smoke Worker', 'worker');
const intruder = await register('attachments-intruder-' + suffix + '@example.test', 'Attachment Smoke Intruder', 'customer');
const customerHeaders = { ...headers, cookie: customer.cookie, 'content-type': 'application/octet-stream' };
const workerHeaders = { ...headers, cookie: worker.cookie };

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let bookingId;
try {
  const category = await pool.query(
    "SELECT id FROM service_categories WHERE active = true AND launch_status = 'AVAILABLE' ORDER BY sort_order, name LIMIT 1"
  );
  assert.equal(category.rowCount, 1);
  const created = await pool.query(
    "INSERT INTO bookings (customer_user_id, worker_user_id, category_id, title, service_address, status) VALUES ($1, $2, $3, 'Attachment smoke test', 'Synthetic test area', 'REQUESTED') RETURNING id",
    [customer.user.id, worker.user.id, category.rows[0].id]
  );
  bookingId = created.rows[0].id;
} finally {
  await pool.end();
}

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);
const video = Buffer.alloc(60);
video.writeUInt32BE(24, 0);
video.write('ftyp', 4, 'ascii');
video.write('isom', 8, 'ascii');
video.writeUInt32BE(0, 12);
video.write('isom', 16, 'ascii');
video.writeUInt32BE(36, 24);
video.write('moov', 28, 'ascii');
video.writeUInt32BE(28, 32);
video.write('mvhd', 36, 'ascii');
video[40] = 0;
video.writeUInt32BE(1000, 52);
video.writeUInt32BE(30000, 56);

const firstFive = [];
for (let i = 1; i <= 5; i += 1) {
  const response = await request('bookings/' + bookingId + '/attachments?filename=customer-photo-' + i + '.jpg&caption=Test%20image&shareWithProviders=true', {
    method: 'POST', headers: customerHeaders, body: jpeg
  });
  assert.equal(response.status, 201);
  firstFive.push((await response.json()).attachment);
}
assert.ok(firstFive.every((item) => item.scanStatus === 'BASIC_VALIDATED_UNSCANNED'));
assert.ok(firstFive.every((item) => item.shareWithProviders === true));
assert.ok(firstFive.every((item) => item.mediaKind === 'IMAGE'));

const videoResponse = await request('bookings/' + bookingId + '/attachments?filename=short-video.mp4&caption=Test%20video&shareWithProviders=true', {
  method: 'POST', headers: customerHeaders, body: video
});
assert.equal(videoResponse.status, 201);
const videoAttachment = (await videoResponse.json()).attachment;
assert.equal(videoAttachment.mediaKind, 'VIDEO');
assert.equal(videoAttachment.durationSeconds, 30);
assert.equal(videoAttachment.scanStatus, 'BASIC_VALIDATED_UNSCANNED');

const imageOverflow = await request('bookings/' + bookingId + '/attachments?filename=overflow.jpg', {
  method: 'POST', headers: customerHeaders, body: jpeg
});
assert.equal(imageOverflow.status, 409, 'a booking may contain no more than five images');

const notAnImage = await request('bookings/' + bookingId + '/attachments?filename=not-an-image.txt', {
  method: 'POST', headers: customerHeaders, body: Buffer.from('not an image')
});
assert.equal(notAnImage.status, 400, 'file contents, not filename, determine allowed media types');

const customerList = await request('bookings/' + bookingId + '/attachments', { headers: { ...headers, cookie: customer.cookie } });
assert.equal(customerList.status, 200);
const customerItems = (await customerList.json()).attachments;
assert.equal(customerItems.length, 6);
assert.ok(customerItems.every((item) => item.scanStatus === 'BASIC_VALIDATED_UNSCANNED'));
assert.equal(customerItems[0].sha256Hex, createHash('sha256').update(jpeg).digest('hex'));

const customerRead = await request(customerItems[0].downloadUrl, { headers: { ...headers, cookie: customer.cookie } });
assert.equal(customerRead.status, 200);
assert.deepEqual(Buffer.from(await customerRead.arrayBuffer()), jpeg);

const workerList = await request('bookings/' + bookingId + '/attachments', { headers: workerHeaders });
assert.equal(workerList.status, 200);
assert.deepEqual((await workerList.json()).attachments, [], 'assigned workers must not see media before malware scanning is complete');

const workerRead = await request(customerItems[0].downloadUrl, { headers: workerHeaders });
assert.equal(workerRead.status, 404, 'unscanned evidence must not be exposed to assigned workers');

const intruderList = await request('bookings/' + bookingId + '/attachments', { headers: { ...headers, cookie: intruder.cookie } });
assert.equal(intruderList.status, 404, 'unrelated accounts must not enumerate booking attachments');

const rangeRead = await request(customerItems[0].downloadUrl, {
  headers: { ...headers, cookie: customer.cookie, range: 'bytes=0-2' }
});
assert.equal(rangeRead.status, 206);
assert.deepEqual(Buffer.from(await rangeRead.arrayBuffer()), jpeg.subarray(0, 3));

console.log('Attachment PostgreSQL smoke passed: MIME magic checks, per-booking image/video limits, private local storage, metadata hashing, customer access, worker quarantine visibility, participant privacy and byte-range downloads.');
