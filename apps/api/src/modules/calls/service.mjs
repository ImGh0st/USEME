import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto';
import { recordAudit, withTransaction } from '../../db/database.mjs';
import { AuthError } from '../auth/service.mjs';

const now = () => new Date().toISOString();
const ACTIVE_BOOKING_STATES = new Set(['CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'INSPECTION', 'AWAITING_APPROVAL', 'IN_PROGRESS']);
const TERMINAL_CALL_STATES = new Set(['COMPLETED', 'FAILED', 'CANCELLED', 'EXPIRED']);
const PROVIDER_STATES = new Set(['RINGING', 'CONNECTED', 'COMPLETED', 'FAILED', 'CANCELLED', 'EXPIRED']);
const CALL_TRANSITIONS = {
  REQUESTED: new Set(['INITIATED','RINGING','CONNECTED','COMPLETED','FAILED','CANCELLED','EXPIRED']),
  INITIATED: new Set(['RINGING','CONNECTED','COMPLETED','FAILED','CANCELLED','EXPIRED']),
  RINGING: new Set(['CONNECTED','COMPLETED','FAILED','CANCELLED','EXPIRED']),
  CONNECTED: new Set(['COMPLETED','FAILED','CANCELLED','EXPIRED']),
};

export function normalizePhone(value) {
  const compact = String(value ?? '').trim().replace(/[\s()-]/g, '');
  if (/^\+[1-9]\d{7,14}$/.test(compact)) return compact;
  if (/^[6-9]\d{9}$/.test(compact)) return `+91${compact}`;
  throw new AuthError('Both participants must have a valid verified mobile number before private calling.', 409);
}

export function createWebhookCallBridge(config, fetchImpl = globalThis.fetch) {
  const providerName = String(config.callBridgeProvider || 'unconfigured').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40) || 'unconfigured';
  let endpoint = null;
  try { if (config.callBridgeAdapterUrl) endpoint = new URL(config.callBridgeAdapterUrl); }
  catch { throw new Error('CALL_BRIDGE_ADAPTER_URL must be a valid HTTPS URL.'); }
  if (endpoint && endpoint.protocol !== 'https:') throw new Error('CALL_BRIDGE_ADAPTER_URL must use HTTPS.');
  const configured = () => Boolean(endpoint && config.callBridgeSecret && config.callBridgeSecret.length >= 32);

  return {
    providerName,
    isConfigured: configured,
    async startCall({ sessionId, bookingId, fromE164, toE164, expiresAt }) {
      if (!configured()) throw new AuthError('USEME Private Connect is not configured yet. No personal number was shared. Continue with booking updates or contact platform support.', 503);
      const payload = JSON.stringify({ event: 'start_masked_call', sessionId, bookingId, fromE164, toE164, expiresAt });
      const signature = createHmac('sha256', config.callBridgeSecret).update(payload).digest('hex');
      let response;
      try {
        response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-useme-signature': `sha256=${signature}`, 'x-useme-event': 'start_masked_call' },
          body: payload,
          signal: AbortSignal.timeout(10000),
          redirect: 'error',
        });
      } catch {
        throw new AuthError('The private calling provider is temporarily unreachable. No personal number was shared.', 502);
      }
      if (!response.ok) throw new AuthError('The private calling provider rejected this call. No personal number was shared.', 502);
      let result;
      try { result = await response.json(); } catch { throw new AuthError('The private calling provider returned an invalid response.', 502); }
      const providerReference = String(result.providerReference ?? '').trim();
      if (result.accepted !== true || !providerReference || providerReference.length > 200) {
        throw new AuthError('The private calling provider did not confirm the call request.', 502);
      }
      return { providerReference, status: result.status === 'RINGING' ? 'RINGING' : 'INITIATED' };
    },
    async startPhoneVerification({ challengeId, userId, phoneE164, expiresAt }) {
      if (!configured()) throw new AuthError('Phone verification is not configured yet. Contact the platform administrator.', 503);
      const payload = JSON.stringify({ event: 'start_phone_verification', challengeId, userId, phoneE164, expiresAt });
      const signature = createHmac('sha256', config.callBridgeSecret).update(payload).digest('hex');
      let response;
      try { response = await fetchImpl(endpoint, { method: 'POST', headers: { 'content-type': 'application/json', 'x-useme-signature': `sha256=${signature}`, 'x-useme-event': 'start_phone_verification' }, body: payload, signal: AbortSignal.timeout(10000), redirect: 'error' }); }
      catch { throw new AuthError('Phone verification service is temporarily unavailable.', 502); }
      if (!response.ok) throw new AuthError('Phone verification could not be started.', 502);
      let result; try { result = await response.json(); } catch { throw new AuthError('Phone verification service returned an invalid response.', 502); }
      const providerReference = String(result.providerReference ?? '').trim();
      if (result.accepted !== true || !providerReference || providerReference.length > 200) throw new AuthError('Phone verification was not accepted by the provider.', 502);
      return { providerReference };
    },
    async verifyPhoneCode({ challengeId, providerReference, phoneE164, code }) {
      if (!configured()) throw new AuthError('Phone verification is not configured yet.', 503);
      const payload = JSON.stringify({ event: 'verify_phone_code', challengeId, providerReference, phoneE164, code });
      const signature = createHmac('sha256', config.callBridgeSecret).update(payload).digest('hex');
      let response;
      try { response = await fetchImpl(endpoint, { method: 'POST', headers: { 'content-type': 'application/json', 'x-useme-signature': `sha256=${signature}`, 'x-useme-event': 'verify_phone_code' }, body: payload, signal: AbortSignal.timeout(10000), redirect: 'error' }); }
      catch { throw new AuthError('Phone verification service is temporarily unavailable.', 502); }
      if (!response.ok) throw new AuthError('Phone verification could not be completed.', 502);
      let result; try { result = await response.json(); } catch { throw new AuthError('Phone verification service returned an invalid response.', 502); }
      return result.verified === true;
    },
    verifyWebhook(rawBody, suppliedSignature) {
      if (!configured() || typeof suppliedSignature !== 'string') return false;
      const supplied = suppliedSignature.startsWith('sha256=') ? suppliedSignature.slice(7) : '';
      if (!/^[a-f0-9]{64}$/i.test(supplied)) return false;
      const expected = createHmac('sha256', config.callBridgeSecret).update(rawBody).digest();
      const actual = Buffer.from(supplied, 'hex');
      return actual.length === expected.length && timingSafeEqual(actual, expected);
    },
  };
}

export function createPhoneVerificationService(db, provider) {
  async function start(userId, rawPhone) {
    if (!provider?.startPhoneVerification || !provider?.isConfigured?.()) throw new AuthError('Phone verification is not configured yet.', 503);
    const phoneE164 = normalizePhone(rawPhone);
    const existingNumbers = db.prepare('SELECT id, phone FROM users WHERE phone IS NOT NULL AND id <> ?').all(userId);
    const collision = existingNumbers.some((item) => { try { return normalizePhone(item.phone) === phoneE164; } catch { return false; } });
    if (collision) throw new AuthError('This mobile number is already linked to another account.', 409);
    const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const count = db.prepare('SELECT COUNT(*) AS total FROM phone_verification_challenges WHERE user_id = ? AND created_at >= ?').get(userId, since);
    if (Number(count.total) >= 3) throw new AuthError('You have reached the phone verification limit. Try again later.', 429);
    const numberCount = db.prepare('SELECT COUNT(*) AS total FROM phone_verification_challenges WHERE phone_e164 = ? AND created_at >= ?').get(phoneE164, since);
    if (Number(numberCount.total) >= 3) throw new AuthError('This mobile number has reached its verification request limit. Try again later.', 429);
    const pending = db.prepare("SELECT id FROM phone_verification_challenges WHERE user_id = ? AND phone_e164 = ? AND status = 'PENDING' AND expires_at > ? LIMIT 1").get(userId, phoneE164, now());
    if (pending) throw new AuthError('A verification message was already sent. Use that code or wait for it to expire.', 409);
    const challengeId = randomUUID();
    const createdAt = now();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    db.prepare(`INSERT INTO phone_verification_challenges (id,user_id,phone_e164,provider,provider_reference,status,attempts,expires_at,created_at,updated_at)
      VALUES (?,?,?,?,?,'PENDING',0,?,?,?)`).run(challengeId, userId, phoneE164, provider.providerName || 'configured-bridge', 'PENDING_PROVIDER_REFERENCE', expiresAt, createdAt, createdAt);
    try {
      const result = await provider.startPhoneVerification({ challengeId, userId, phoneE164, expiresAt });
      db.prepare('UPDATE phone_verification_challenges SET provider_reference = ?, updated_at = ? WHERE id = ?').run(result.providerReference, now(), challengeId);
      recordAudit(db, { actorUserId: userId, action: 'PHONE_VERIFICATION_STARTED', resourceType: 'phone_verification', resourceId: challengeId, metadata: { phoneLastFour: phoneE164.slice(-4) } });
      return { challengeId, status: 'PENDING', expiresAt, phoneHint: `•••• ${phoneE164.slice(-4)}` };
    } catch (error) {
      db.prepare("UPDATE phone_verification_challenges SET status = 'FAILED', updated_at = ? WHERE id = ?").run(now(), challengeId);
      throw error instanceof AuthError ? error : new AuthError('Could not start phone verification.', 502);
    }
  }

  async function confirm(userId, challengeId, rawCode) {
    const code = String(rawCode ?? '').trim();
    if (!/^\d{4,8}$/.test(code)) throw new AuthError('Enter the verification code sent to your mobile number.');
    const challenge = db.prepare(`SELECT id,phone_e164 AS phoneE164,provider_reference AS providerReference,status,attempts,expires_at AS expiresAt
      FROM phone_verification_challenges WHERE id = ? AND user_id = ?`).get(challengeId, userId);
    if (!challenge || challenge.status !== 'PENDING') throw new AuthError('Phone verification request is unavailable.', 404);
    if (Date.parse(challenge.expiresAt) <= Date.now()) {
      db.prepare("UPDATE phone_verification_challenges SET status = 'EXPIRED', updated_at = ? WHERE id = ?").run(now(), challengeId);
      throw new AuthError('Verification code expired. Start again.', 410);
    }
    if (Number(challenge.attempts) >= 5) throw new AuthError('Too many incorrect verification attempts.', 429);
    db.prepare('UPDATE phone_verification_challenges SET attempts = attempts + 1, updated_at = ? WHERE id = ?').run(now(), challengeId);
    let verified = false;
    try { verified = await provider.verifyPhoneCode({ challengeId, providerReference: challenge.providerReference, phoneE164: challenge.phoneE164, code }); }
    catch (error) { throw error instanceof AuthError ? error : new AuthError('Phone verification service is unavailable.', 502); }
    if (!verified) {
      if (Number(challenge.attempts) + 1 >= 5) {
        db.prepare("UPDATE phone_verification_challenges SET status = 'FAILED', updated_at = ? WHERE id = ?").run(now(), challengeId);
      }
      throw new AuthError('The verification code is incorrect.', 400);
    }
    const timestamp = now();
    try {
      withTransaction(db, () => {
        db.prepare('UPDATE users SET phone = ?, phone_verified_at = ?, updated_at = ? WHERE id = ?').run(challenge.phoneE164, timestamp, timestamp, userId);
        db.prepare("UPDATE phone_verification_challenges SET status = 'VERIFIED', updated_at = ? WHERE id = ?").run(timestamp, challengeId);
        recordAudit(db, { actorUserId: userId, action: 'PHONE_VERIFIED', resourceType: 'user', resourceId: userId, metadata: { phoneLastFour: challenge.phoneE164.slice(-4) } });
      });
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) throw new AuthError('This mobile number is already linked to another account.', 409);
      throw error;
    }
    return { verified: true, phoneHint: `•••• ${challenge.phoneE164.slice(-4)}` };
  }
  return { start, confirm };
}

export function createCallService(db, provider, config = {}) {
  async function startMaskedCall(bookingId, initiatorUserId) {
    const booking = db.prepare(`SELECT id, customer_user_id AS customerId, worker_user_id AS workerId,
      status FROM bookings WHERE id = ?`).get(bookingId);
    if (!booking) throw new AuthError('Booking not found.', 404);
    const isCustomer = booking.customerId === initiatorUserId;
    const isAssignedWorker = booking.workerId === initiatorUserId;
    if (!isCustomer && !isAssignedWorker) throw new AuthError('Only the customer and selected worker can use private calling.', 403);
    if (!booking.workerId || !ACTIVE_BOOKING_STATES.has(booking.status)) {
      throw new AuthError('Private calling is available only after a worker is selected and while the booking is active.', 409);
    }
    if (!provider?.isConfigured?.()) {
      throw new AuthError('USEME Private Connect is not configured yet. No personal number was shared. Continue with booking updates or contact platform support.', 503);
    }

    const initiator = db.prepare('SELECT phone, phone_verified_at AS phoneVerifiedAt, status FROM users WHERE id = ?').get(initiatorUserId);
    const recipientId = isCustomer ? booking.workerId : booking.customerId;
    const recipient = db.prepare('SELECT phone, phone_verified_at AS phoneVerifiedAt, status FROM users WHERE id = ?').get(recipientId);
    if (!initiator || !recipient || initiator.status !== 'ACTIVE' || recipient.status !== 'ACTIVE') throw new AuthError('A participant account is unavailable.', 409);
    if (!initiator.phone || !initiator.phoneVerifiedAt || !recipient.phone || !recipient.phoneVerifiedAt) {
      throw new AuthError('Both participants must verify their mobile numbers before a masked call can be placed.', 409);
    }
    const fromE164 = normalizePhone(initiator.phone);
    const toE164 = normalizePhone(recipient.phone);

    const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const count = db.prepare('SELECT COUNT(*) AS total FROM booking_call_sessions WHERE initiator_user_id = ? AND created_at >= ?').get(initiatorUserId, since);
    if (Number(count.total) >= 8) throw new AuthError('Private call request limit reached. Try again later.', 429);
    const existing = db.prepare(`SELECT id FROM booking_call_sessions WHERE booking_id = ?
      AND ((initiator_user_id = ? AND recipient_user_id = ?) OR (initiator_user_id = ? AND recipient_user_id = ?))
      AND status IN ('REQUESTED','INITIATED','RINGING','CONNECTED') AND expires_at > ? LIMIT 1`)
      .get(bookingId, initiatorUserId, recipientId, recipientId, initiatorUserId, now());
    if (existing) throw new AuthError('A private call is already active for this booking.', 409);

    const sessionId = randomUUID();
    const createdAt = now();
    const sessionMinutes = Math.max(5, Math.min(30, Number(config.callSessionMinutes) || 20));
    const expiresAt = new Date(Date.now() + sessionMinutes * 60 * 1000).toISOString();
    db.prepare(`INSERT INTO booking_call_sessions
      (id, booking_id, initiator_user_id, recipient_user_id, provider, status, expires_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'REQUESTED', ?, ?, ?)`)
      .run(sessionId, bookingId, initiatorUserId, recipientId, provider.providerName || 'configured-bridge', expiresAt, createdAt, createdAt);

    try {
      // Verified phone numbers cross this single server-side boundary to an authenticated telephony adapter.
      // They are never put in API responses, call-session records, audit metadata or application logs.
      const result = await provider.startCall({ sessionId, bookingId, fromE164, toE164, expiresAt });
      if (!result || !result.providerReference) throw new Error('Invalid call bridge response.');
      const status = result.status === 'RINGING' ? 'RINGING' : 'INITIATED';
      const updatedAt = now();
      db.prepare(`UPDATE booking_call_sessions SET provider_reference = ?, status = ?, updated_at = ? WHERE id = ?`)
        .run(result.providerReference, status, updatedAt, sessionId);
      db.prepare(`INSERT INTO booking_call_events (id, call_session_id, actor_user_id, event_type, metadata_json, created_at)
        VALUES (?, ?, ?, 'CALL_REQUEST_ACCEPTED', ?, ?)`)
        .run(randomUUID(), sessionId, initiatorUserId, JSON.stringify({ provider: provider.providerName, status }), updatedAt);
      recordAudit(db, { actorUserId: initiatorUserId, action: 'MASKED_CALL_REQUESTED', resourceType: 'booking', resourceId: bookingId, metadata: { sessionId, provider: provider.providerName, recipientUserId: recipientId } });
      return { sessionId, bookingId, status, expiresAt, privacy: 'PERSONAL_NUMBERS_HIDDEN' };
    } catch (error) {
      const updatedAt = now();
      db.prepare(`UPDATE booking_call_sessions SET status = 'FAILED', updated_at = ?, ended_at = ? WHERE id = ?`).run(updatedAt, updatedAt, sessionId);
      db.prepare(`INSERT INTO booking_call_events (id, call_session_id, actor_user_id, event_type, metadata_json, created_at)
        VALUES (?, ?, ?, 'CALL_REQUEST_FAILED', '{}', ?)`)
        .run(randomUUID(), sessionId, initiatorUserId, updatedAt);
      if (error instanceof AuthError) throw error;
      throw new AuthError('Private call could not be started. No personal number was exposed.', 502);
    }
  }

  function applyProviderEvent(rawBody, signature) {
    if (!provider?.verifyWebhook?.(rawBody, signature)) throw new AuthError('Invalid telephony webhook signature.', 401);
    let payload;
    try { payload = JSON.parse(rawBody.toString('utf8')); } catch { throw new AuthError('Invalid telephony webhook payload.'); }
    const providerReference = String(payload.providerReference ?? '').trim();
    const providerEventId = String(payload.eventId ?? '').trim();
    const occurredAt = Date.parse(payload.occurredAt);
    const nextStatus = String(payload.status ?? '').toUpperCase();
    if (!providerReference || providerReference.length > 200 || !/^[A-Za-z0-9._:-]{8,120}$/.test(providerEventId) || !Number.isFinite(occurredAt) || Math.abs(Date.now() - occurredAt) > 5 * 60 * 1000 || !PROVIDER_STATES.has(nextStatus)) throw new AuthError('Invalid or stale telephony event.');
    const alreadyProcessed = db.prepare('SELECT id FROM booking_call_events WHERE provider_event_id = ?').get(providerEventId);
    if (alreadyProcessed) return { accepted: true, duplicateOrTerminal: true };
    const call = db.prepare(`SELECT id, booking_id AS bookingId, status FROM booking_call_sessions
      WHERE provider = ? AND provider_reference = ?`).get(provider.providerName, providerReference);
    if (!call) throw new AuthError('Call session not found.', 404);
    if (TERMINAL_CALL_STATES.has(call.status)) return { accepted: true, duplicateOrTerminal: true };
    if (call.status === nextStatus) {
      db.prepare(`INSERT INTO booking_call_events (id, call_session_id, event_type, provider_event_id, metadata_json, created_at) VALUES (?, ?, ?, ?, '{}', ?)` )
        .run(randomUUID(), call.id, `PROVIDER_${nextStatus}_DUPLICATE`, providerEventId, now());
      return { accepted: true, duplicateOrTerminal: true, status: call.status };
    }
    if (!CALL_TRANSITIONS[call.status]?.has(nextStatus)) throw new AuthError('Out-of-order telephony status update was rejected.', 409);
    const updatedAt = now();
    const connectedAt = nextStatus === 'CONNECTED' ? updatedAt : null;
    const endedAt = TERMINAL_CALL_STATES.has(nextStatus) ? updatedAt : null;
    withTransaction(db, () => {
      db.prepare(`UPDATE booking_call_sessions SET status = ?, updated_at = ?,
        connected_at = COALESCE(?, connected_at), ended_at = COALESCE(?, ended_at) WHERE id = ?`)
        .run(nextStatus, updatedAt, connectedAt, endedAt, call.id);
      db.prepare(`INSERT INTO booking_call_events (id, call_session_id, event_type, provider_event_id, metadata_json, created_at)
        VALUES (?, ?, ?, ?, '{}', ?)`)
        .run(randomUUID(), call.id, `PROVIDER_${nextStatus}`, providerEventId, updatedAt);
      recordAudit(db, { action: `MASKED_CALL_${nextStatus}`, resourceType: 'booking', resourceId: call.bookingId, metadata: { sessionId: call.id, provider: provider.providerName } });
    });
    return { accepted: true, status: nextStatus };
  }

  return { startMaskedCall, applyProviderEvent };
}
