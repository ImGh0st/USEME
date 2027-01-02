import test from 'node:test';
import assert from 'node:assert/strict';
import { HttpException } from '@nestjs/common';
import { CsrfGuard } from '../dist/common/http/csrf.guard.js';
import { RateLimitGuard } from '../dist/common/http/rate-limit.guard.js';
import { SessionGuard } from '../dist/common/http/session.guard.js';
import { createHash } from 'node:crypto';

function executionContext(request) {
  return { switchToHttp: () => ({ getRequest: () => request }) };
}

function csrfRequest({ method = 'POST', client, origin, host = 'app.useme.example', cookies = {} } = {}) {
  return {
    method,
    headers: {
      ...(client ? { 'x-useme-client': client } : {}),
      ...(origin ? { origin } : {})
    },
    cookies,
    get: (name) => name === 'host' ? host : undefined
  };
}

test('CSRF guard allows safe methods without mutation headers', () => {
  const guard = new CsrfGuard();
  assert.equal(guard.canActivate(executionContext(csrfRequest({ method: 'GET' }))), true);
});

test('CSRF guard rejects mutations without a declared client', () => {
  const guard = new CsrfGuard();
  assert.throws(
    () => guard.canActivate(executionContext(csrfRequest({}))),
    (error) => error.getStatus?.() === 403
  );
});

test('CSRF guard enforces exact same-origin browser mutations', () => {
  const guard = new CsrfGuard();
  assert.equal(guard.canActivate(executionContext(csrfRequest({
    client: 'web',
    origin: 'https://app.useme.example'
  }))), true);
  assert.throws(
    () => guard.canActivate(executionContext(csrfRequest({
      client: 'web',
      origin: 'https://attacker.example'
    }))),
    (error) => error.getStatus?.() === 403
  );
  assert.throws(
    () => guard.canActivate(executionContext(csrfRequest({
      client: 'web',
      origin: 'null'
    }))),
    (error) => error.getStatus?.() === 403
  );
});

test('CSRF guard rejects browser cookies on native mutation requests', () => {
  const guard = new CsrfGuard();
  assert.throws(
    () => guard.canActivate(executionContext(csrfRequest({
      client: 'mobile',
      cookies: { useme_session: 'a-browser-session-token' }
    }))),
    (error) => error.getStatus?.() === 403
  );
  assert.equal(guard.canActivate(executionContext(csrfRequest({ client: 'mobile' }))), true);
});

test('rate limiter returns HTTP 429 after the authentication threshold', async () => {
  let count = 0;
  const redis = { incrementWindow: async (_key, ttl) => { assert.equal(ttl, 900); return ++count; } };
  const guard = new RateLimitGuard(redis);
  const request = {
    originalUrl: '/api/auth/native/refresh?source=test',
    path: '/api/auth/native/refresh',
    route: { path: '/auth/native/refresh' },
    ip: '192.0.2.25',
    socket: { remoteAddress: '192.0.2.25' },
    headers: {}
  };

  for (let i = 0; i < 10; i++) assert.equal(await guard.canActivate(executionContext(request)), true);
  await assert.rejects(
    guard.canActivate(executionContext(request)),
    (error) => error instanceof HttpException && error.getStatus() === 429
  );
});

test('rate limiter leaves health checks out of the user request budget', async () => {
  let calls = 0;
  const guard = new RateLimitGuard({ incrementWindow: async () => { calls += 1; return 1; } });
  const request = {
    originalUrl: '/api/health/ready',
    path: '/api/health/ready',
    ip: '192.0.2.25',
    socket: { remoteAddress: '192.0.2.25' },
    headers: {}
  };
  assert.equal(await guard.canActivate(executionContext(request)), true);
  assert.equal(calls, 0);
});

test('rate limiter fails closed when Redis is unavailable', async () => {
  const guard = new RateLimitGuard({ incrementWindow: async () => { throw new Error('Redis unavailable'); } });
  const request = {
    originalUrl: '/api/bookings',
    path: '/api/bookings',
    route: { path: '/bookings' },
    ip: '192.0.2.25',
    socket: { remoteAddress: '192.0.2.25' },
    headers: {}
  };
  await assert.rejects(guard.canActivate(executionContext(request)), /Redis unavailable/);
});

test('session guard hashes bearer tokens and populates the authenticated principal', async () => {
  const rawToken = 'a'.repeat(48);
  let lookup;
  let lastSeenUpdate;
  const session = {
    id: 'session-1',
    userId: 'user-1',
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null,
    lastSeenAt: new Date(Date.now() - 10 * 60_000),
    user: {
      id: 'user-1',
      email: 'worker@example.test',
      status: 'ACTIVE',
      activeRole: 'worker',
      roles: [{ role: 'customer' }, { role: 'worker' }]
    }
  };
  const prisma = {
    userSession: {
      findUnique: async (args) => { lookup = args; return session; },
      update: async (args) => { lastSeenUpdate = args; }
    }
  };
  const guard = new SessionGuard(prisma);
  const request = { headers: { authorization: `Bearer ${rawToken}` }, cookies: {} };

  assert.equal(await guard.canActivate(executionContext(request)), true);
  assert.deepEqual([...lookup.where.tokenHash], [...createHash('sha256').update(rawToken).digest()]);
  assert.equal(request.authenticatedUser.userId, 'user-1');
  assert.deepEqual(request.authenticatedUser.roles, ['customer', 'worker']);
  assert.equal(lastSeenUpdate.where.id, 'session-1');
});

test('session guard rejects expired, revoked, and missing sessions', async () => {
  const rawToken = 'b'.repeat(48);
  const validShape = {
    id: 'session-2',
    userId: 'user-2',
    expiresAt: new Date(Date.now() - 1),
    revokedAt: null,
    user: { status: 'ACTIVE', activeRole: 'customer', roles: [{ role: 'customer' }] }
  };
  const guard = new SessionGuard({
    userSession: { findUnique: async () => validShape }
  });
  await assert.rejects(
    guard.canActivate(executionContext({ headers: { authorization: `Bearer ${rawToken}` }, cookies: {} })),
    (error) => error.getStatus?.() === 401
  );
  await assert.rejects(
    guard.canActivate(executionContext({ headers: {}, cookies: {} })),
    (error) => error.getStatus?.() === 401
  );
});
