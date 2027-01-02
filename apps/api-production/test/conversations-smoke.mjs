import assert from 'node:assert/strict';
import pg from 'pg';

const { Pool } = pg;
const baseUrl = process.env.USEME_API_URL || 'http://127.0.0.1:4200/api';
const origin = new URL(baseUrl).origin;
const suffix = Date.now();
const password = 'A-safe-booking-conversation-smoke-2027';
const headers = { 'content-type': 'application/json', 'x-useme-client': 'web', origin };

async function request(path, options = {}) {
  return fetch(new URL(path, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'), options);
}

async function register(email, displayName, role) {
  const response = await request('auth/register', {
    method: 'POST', headers,
    body: JSON.stringify({
      email, displayName, password, role,
      termsAccepted: true, privacyAccepted: true, communityGuidelinesAccepted: true
    })
  });
  assert.equal(response.status, 201, 'registration must succeed for ' + role);
  return { user: (await response.json()).user, cookie: response.headers.get('set-cookie') };
}

async function readSseFrame(
  reader,
  matches,
  timeoutMessage,
  timeoutMs = 5000
) {
  const decoder = new TextDecoder();
  let pending = '';
  while (true) {
    const result = await Promise.race([
      reader.read(),
      new Promise((_, reject) => setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs))
    ]);
    if (result.done) throw new Error('SSE stream closed before the expected event arrived.');
    pending += decoder.decode(result.value, { stream: true });
    const frames = pending.split(/\\r?\\n\\r?\\n/);
    pending = frames.pop() ?? '';
    for (const frame of frames) {
      if (matches(frame)) return frame;
    }
  }
}

const customer = await register('conversation-customer-' + suffix + '@example.test', 'Conversation Smoke Customer', 'customer');
const worker = await register('conversation-worker-' + suffix + '@example.test', 'Conversation Smoke Worker', 'worker');
const intruder = await register('conversation-intruder-' + suffix + '@example.test', 'Conversation Smoke Intruder', 'customer');
const customerHeaders = { ...headers, cookie: customer.cookie };
const workerHeaders = { ...headers, cookie: worker.cookie };
const intruderHeaders = { ...headers, cookie: intruder.cookie };

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let bookingId;
try {
  const category = await pool.query(
    "SELECT id FROM service_categories WHERE active = true AND launch_status = 'AVAILABLE' ORDER BY sort_order, name LIMIT 1"
  );
  assert.equal(category.rowCount, 1);
  const booking = await pool.query(
    "INSERT INTO bookings (customer_user_id, worker_user_id, category_id, title, service_address, status) VALUES ($1, $2, $3, 'Conversation smoke test', 'Synthetic area', 'CONFIRMED') RETURNING id",
    [customer.user.id, worker.user.id, category.rows[0].id]
  );
  bookingId = booking.rows[0].id;
} finally {
  await pool.end();
}

const conversationPath = 'bookings/' + bookingId + '/conversation';
const customerConversation = await request(conversationPath, { headers: customerHeaders });
const workerConversation = await request(conversationPath, { headers: workerHeaders });
assert.equal(customerConversation.status, 200);
assert.equal(workerConversation.status, 200);
const conversation = (await customerConversation.json()).conversation;
assert.equal((await workerConversation.json()).conversation.id, conversation.id);
assert.equal(conversation.members.length, 2);

const intruderConversation = await request(conversationPath, { headers: intruderHeaders });
assert.equal(intruderConversation.status, 404, 'unrelated accounts must not access booking chat');

const sseAbort = new AbortController();
let sseReader;
let sentMessage;
try {
  const stream = await request(conversationPath + '/stream', {
    headers: customerHeaders,
    signal: sseAbort.signal
  });
  assert.equal(stream.status, 200);
  assert.match(stream.headers.get('content-type') ?? '', /text\/event-stream/);
  sseReader = stream.body.getReader();
  const readyFrame = await readSseFrame(
    sseReader,
    (frame) => frame.includes('event: ready') && frame.includes('"ready":true'),
    'Timed out waiting for booking conversation subscription readiness.'
  );
  assert.ok(readyFrame.includes('event: ready'));

  const sent = await request(conversationPath + '/messages', {
    method: 'POST',
    headers: workerHeaders,
    body: JSON.stringify({
      body: 'Private synthetic message with no phone number or external contact details.',
      dedupeKey: 'conversation-smoke-message-' + suffix
    })
  });
  assert.equal(sent.status, 201);
  sentMessage = (await sent.json()).message;
  assert.equal(sentMessage.senderUserId, worker.user.id);

  const eventFrame = await readSseFrame(
    sseReader,
    (frame) => frame.includes(sentMessage.id),
    'Timed out waiting for booking chat SSE event.'
  );
  assert.ok(eventFrame.includes(sentMessage.id));
} finally {
  sseAbort.abort();
  await sseReader?.cancel().catch(() => undefined);
}

const history = await request(conversationPath + '/messages?limit=20', { headers: customerHeaders });
assert.equal(history.status, 200);
const items = (await history.json()).messages;
const received = items.find((item) => item.id === sentMessage.id);
assert.ok(received);
assert.equal(received.body, 'Private synthetic message with no phone number or external contact details.');

const duplicate = await request(conversationPath + '/messages', {
  method: 'POST', headers: workerHeaders,
  body: JSON.stringify({
    body: 'A retry must not create a second copy.',
    dedupeKey: 'conversation-smoke-message-' + suffix
  })
});
assert.equal(duplicate.status, 201);
assert.equal((await duplicate.json()).duplicate, true);

const database = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const stored = await database.query(
    'SELECT body_encrypted FROM conversation_messages WHERE id = $1',
    [sentMessage.id]
  );
  assert.equal(stored.rowCount, 1);
  assert.match(stored.rows[0].body_encrypted, /^enc:v1:/);
  assert.notEqual(stored.rows[0].body_encrypted, received.body);
} finally {
  await database.end();
}

const notificationList = await request('notifications', { headers: customerHeaders });
assert.equal(notificationList.status, 200);
assert.ok((await notificationList.json()).notifications.some((item) =>
  item.templateKey === 'BOOKING_MESSAGE_RECEIVED' && item.payload.messageId === sentMessage.id
));

const read = await request(conversationPath + '/read', {
  method: 'PATCH', headers: customerHeaders, body: '{}'
});
assert.equal(read.status, 200);
assert.ok((await read.json()).readAt);

const cancelledPool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  await cancelledPool.query("UPDATE bookings SET status = 'CANCELLED' WHERE id = $1", [bookingId]);
} finally {
  await cancelledPool.end();
}
const blocked = await request(conversationPath + '/messages', {
  method: 'POST', headers: customerHeaders,
  body: JSON.stringify({ body: 'This message must be blocked after cancellation.' })
});
assert.equal(blocked.status, 409);

console.log('Booking conversation PostgreSQL/Redis smoke passed: booking participant isolation, encrypted history, deduplicated sends, per-user notifications, read receipts and SSE delivery.');
