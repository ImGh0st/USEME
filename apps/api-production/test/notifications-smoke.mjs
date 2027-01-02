import assert from 'node:assert/strict';
import { createClient } from 'redis';
import pg from 'pg';

const { Pool } = pg;
const baseUrl = process.env.USEME_API_URL || 'http://127.0.0.1:4200/api';
const origin = new URL(baseUrl).origin;
const suffix = Date.now();
const password = 'A-safe-notification-inbox-smoke-2027';
const headers = { 'content-type': 'application/json', 'x-useme-client': 'web', origin };

async function request(path, options = {}) {
  return fetch(new URL(path, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'), options);
}

async function register(email, displayName) {
  const response = await request('auth/register', {
    method: 'POST', headers,
    body: JSON.stringify({
      email, displayName, password,
      termsAccepted: true, privacyAccepted: true, communityGuidelinesAccepted: true
    })
  });
  assert.equal(response.status, 201);
  return { user: (await response.json()).user, cookie: response.headers.get('set-cookie') };
}

const owner = await register('notifications-owner-' + suffix + '@example.test', 'Notification Inbox Owner');
const other = await register('notifications-other-' + suffix + '@example.test', 'Notification Inbox Other');
const ownerHeaders = { ...headers, cookie: owner.cookie };
const otherHeaders = { ...headers, cookie: other.cookie };
const categoryPool = new Pool({ connectionString: process.env.DATABASE_URL });
let categoryId;
try {
  const category = await categoryPool.query(
    "SELECT id FROM service_categories WHERE active = true AND launch_status = 'AVAILABLE' ORDER BY sort_order, name LIMIT 1"
  );
  assert.equal(category.rowCount, 1);
  categoryId = category.rows[0].id;
} finally {
  await categoryPool.end();
}
const bookingCreated = await request('bookings', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    categoryId,
    title: 'Notification producer smoke booking',
    description: 'Synthetic booking to verify the booking-created notification producer.',
    serviceAddress: 'Synthetic service area, CI only',
    urgency: 'NORMAL'
  })
});
assert.equal(bookingCreated.status, 201);
const booking = (await bookingCreated.json()).booking;
const dedupeKey = 'ci-notification-smoke:' + suffix;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let notificationId;
try {
  const created = await pool.query(
    "INSERT INTO notifications (user_id, channel, template_key, payload, status, sent_at, dedupe_key) VALUES ($1, 'IN_APP', 'BOOKING_STATUS_CHANGED', $2::jsonb, 'DELIVERED', now(), $3) RETURNING id",
    [owner.user.id, JSON.stringify({ bookingId: 'synthetic-booking-id', status: 'CONFIRMED' }), dedupeKey]
  );
  notificationId = created.rows[0].id;
} finally {
  await pool.end();
}

const initialList = await request('notifications?limit=25', { headers: ownerHeaders });
assert.equal(initialList.status, 200);
const items = (await initialList.json()).notifications;
assert.ok(items.some((item) => item.id === notificationId));
const createdBookingNotification = items.find((item) => item.templateKey === 'BOOKING_CREATED' && item.payload.bookingId === booking.id);
assert.ok(createdBookingNotification, 'creating a booking must persist an in-app customer notification');
const item = items.find((entry) => entry.id === notificationId);
assert.equal(item.templateKey, 'BOOKING_STATUS_CHANGED');
assert.equal(item.payload.status, 'CONFIRMED');
assert.equal(item.status, 'DELIVERED');
assert.equal(item.readAt, null);

const unread = await request('notifications?unreadOnly=true', { headers: ownerHeaders });
assert.equal(unread.status, 200);
assert.ok((await unread.json()).notifications.some((entry) => entry.id === notificationId));
const unreadCount = await request('notifications/unread-count', { headers: ownerHeaders });
assert.equal(unreadCount.status, 200);
const initialUnreadCount = (await unreadCount.json()).unreadCount;
assert.ok(initialUnreadCount >= 1);

const hidden = await request('notifications', { headers: otherHeaders });
assert.equal(hidden.status, 200);
assert.ok(!(await hidden.json()).notifications.some((entry) => entry.id === notificationId));

const foreignRead = await request('notifications/' + notificationId + '/read', {
  method: 'PATCH', headers: otherHeaders, body: '{}'
});
assert.equal(foreignRead.status, 404, 'another account cannot read a notification it does not own');

const marked = await request('notifications/' + notificationId + '/read', {
  method: 'PATCH', headers: ownerHeaders, body: '{}'
});
assert.equal(marked.status, 200);
assert.equal((await marked.json()).changed, true);
const repeated = await request('notifications/' + notificationId + '/read', {
  method: 'PATCH', headers: ownerHeaders, body: '{}'
});
assert.equal(repeated.status, 200);
assert.equal((await repeated.json()).changed, false);

const unreadAfter = await request('notifications/unread-count', { headers: ownerHeaders });
assert.equal(unreadAfter.status, 200);
const postReadCount = (await unreadAfter.json()).unreadCount;
assert.ok(postReadCount <= initialUnreadCount - 1);

const bulkPool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  await bulkPool.query(
    "INSERT INTO notifications (user_id, channel, template_key, payload, status, sent_at, dedupe_key) VALUES ($1, 'IN_APP', 'BOOKING_CANCELLED', '{}'::jsonb, 'DELIVERED', now(), $2)",
    [owner.user.id, dedupeKey + ':bulk']
  );
} finally {
  await bulkPool.end();
}
const readAll = await request('notifications/read-all', { method: 'PATCH', headers: ownerHeaders, body: '{}' });
assert.equal(readAll.status, 200);
assert.equal((await readAll.json()).unreadCount, 0);

const redis = createClient({ url: process.env.REDIS_URL });
await redis.connect();
const abort = new AbortController();
let streamReader;
try {
  const streamResponse = await request('notifications/stream', { headers: ownerHeaders, signal: abort.signal });
  assert.equal(streamResponse.status, 200);
  assert.match(streamResponse.headers.get('content-type') ?? '', /text\/event-stream/);
  streamReader = streamResponse.body.getReader();
  await new Promise((resolve) => setTimeout(resolve, 150));
  const streamEvent = { id: 'realtime-' + suffix, templateKey: 'BOOKING_STATUS_CHANGED', createdAt: new Date().toISOString() };
  await redis.publish('useme:user-notifications:' + owner.user.id, JSON.stringify(streamEvent));
  const result = await Promise.race([
    streamReader.read(),
    new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out waiting for realtime notification event.')), 5000))
  ]);
  assert.equal(result.done, false);
  assert.ok(new TextDecoder().decode(result.value).includes(streamEvent.id));
} finally {
  abort.abort();
  await streamReader?.cancel().catch(() => undefined);
  await redis.quit();
}

console.log('Notifications PostgreSQL/Redis smoke passed: user-scoped inbox, unread counts, idempotent read state, account isolation and per-user SSE delivery.');
