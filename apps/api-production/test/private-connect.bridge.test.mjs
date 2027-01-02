import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createCallBridge } from '../dist/private-connect/private-connect.service.js';

const CONFIG = {
  provider: 'synthetic-test-provider',
  endpoint: 'https://telephony.example.test/adapter',
  secret: 'synthetic-test-secret-at-least-32-bytes-long',
  sessionMinutes: 20
};

function sign(secret, body) {
  return 'sha256=' + createHmac('sha256', secret).update(body).digest('hex');
}

test('call bridge signs HTTPS requests and returns only provider references to its caller', async () => {
  const calls = [];
  const fakeFetch = async (url, options) => {
    calls.push({ url, options });
    const timestamp = options.headers['x-useme-timestamp'];
    const expected = sign(CONFIG.secret, Buffer.concat([Buffer.from(timestamp + '.'), Buffer.from(options.body)]));
    assert.equal(options.headers['x-useme-signature'], expected);
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal);
    return new Response(JSON.stringify({ accepted: true, providerReference: 'provider-reference-123' }), { status: 200 });
  };
  const bridge = createCallBridge(CONFIG, fakeFetch);
  const reference = await bridge.startPhoneVerification('+919876543210', 'challenge-123');
  assert.equal(reference, 'provider-reference-123');
  assert.equal(calls[0].url, CONFIG.endpoint + '/v1/phone-verifications/start');
  const sent = JSON.parse(Buffer.from(calls[0].options.body).toString('utf8'));
  assert.equal(sent.phoneE164, '+919876543210');
  assert.equal(sent.challengeId, 'challenge-123');
  assert.equal(calls[0].options.redirect, 'error');
});

test('provider code verification accepts only an explicit verified response', async () => {
  const bridge = createCallBridge(CONFIG, async () => new Response(JSON.stringify({ verified: true }), { status: 200 }));
  assert.equal(await bridge.verifyPhone('provider-reference-123', '123456'), true);
  const negative = createCallBridge(CONFIG, async () => new Response(JSON.stringify({ verified: false }), { status: 200 }));
  assert.equal(await negative.verifyPhone('provider-reference-123', '000000'), false);
});

test('masked calls send the verified phone endpoints only to the configured private bridge', async () => {
  let payload;
  const bridge = createCallBridge(CONFIG, async (url, options) => {
    payload = JSON.parse(Buffer.from(options.body).toString('utf8'));
    return new Response(JSON.stringify({ accepted: true, providerReference: 'call-provider-ref-123' }), { status: 200 });
  });
  const reference = await bridge.startMaskedCall({
    sessionId: 'session-123',
    bookingId: 'booking-123',
    fromE164: '+919876543210',
    toE164: '+919123456789',
    expiresAt: new Date(Date.now() + 20 * 60_000).toISOString()
  });
  assert.equal(reference, 'call-provider-ref-123');
  assert.equal(payload.fromE164, '+919876543210');
  assert.equal(payload.toE164, '+919123456789');
});

test('webhook signature uses HMAC-SHA256 and rejects tampering', () => {
  const bridge = createCallBridge(CONFIG, async () => new Response('{}', { status: 200 }));
  const body = Buffer.from(JSON.stringify({ eventId: 'event-12345678', status: 'CONNECTED' }));
  assert.equal(bridge.verifyWebhook(body, sign(CONFIG.secret, body)), true);
  assert.equal(bridge.verifyWebhook(Buffer.from(body.toString('utf8') + ' '), sign(CONFIG.secret, body)), false);
  assert.equal(bridge.verifyWebhook(body, 'sha256=invalid'), false);
});

test('provider failures fail closed without inventing a call result', async () => {
  const bridge = createCallBridge(CONFIG, async () => new Response(JSON.stringify({ accepted: false }), { status: 200 }));
  await assert.rejects(
    bridge.startMaskedCall({
      sessionId: 'session-123', bookingId: 'booking-123',
      fromE164: '+919876543210', toE164: '+919123456789',
      expiresAt: new Date(Date.now() + 20 * 60_000).toISOString()
    }),
    (error) => error.getStatus?.() === 503
  );
});
