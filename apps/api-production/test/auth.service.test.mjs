import test from 'node:test';
import assert from 'node:assert/strict';
import { scryptSync } from 'node:crypto';
import { AuthService } from '../dist/auth/auth.service.js';

const PASSWORD = 'Correct-horse-battery-2027!';
const SALT = '11223344556677889900aabbccddeeff';
const PASSWORD_HASH = `scrypt$${SALT}$${scryptSync(PASSWORD, SALT, 64).toString('hex')}`;

function userFixture(overrides = {}) {
  return {
    id: '2b6d0f65-18f2-46a8-8e7c-98c7ce2e78aa',
    email: 'worker@example.test',
    displayName: 'Test Worker',
    status: 'ACTIVE',
    activeRole: 'worker',
    preferredLanguage: 'en',
    countryCode: 'IN',
    passwordHash: PASSWORD_HASH,
    roles: [{ role: 'customer' }, { role: 'worker' }],
    workerProfile: {
      headline: 'Independent service professional',
      qualificationLevel: 'BASIC',
      verificationStatus: 'UNVERIFIED',
      availability: 'AVAILABLE'
    },
    businessMemberships: [],
    ...overrides
  };
}

test('login creates a hashed session and returns only the raw bearer token once', async () => {
  const user = userFixture();
  const createdSessions = [];
  const createdRefreshTokens = [];
  const prisma = {
    user: { findUnique: async () => user },
    $transaction: async (callback) => callback({
      userSession: { create: async ({ data }) => { createdSessions.push(data); return { id: 'session-1' }; } },
      nativeRefreshToken: { create: async ({ data }) => { createdRefreshTokens.push(data); return { id: 'refresh-1' }; } }
    })
  };
  const service = new AuthService(prisma);
  const result = await service.login(
    { email: ' WORKER@EXAMPLE.TEST ', password: PASSWORD },
    { client: 'mobile', userAgent: 'USEME Android Test', ip: '192.0.2.10' }
  );

  assert.equal(result.user.email, user.email);
  assert.equal(result.user.activeRole, 'worker');
  assert.equal(createdSessions.length, 1);
  assert.equal(typeof result.token, 'string');
  assert.ok(result.token.length >= 32);
  assert.notEqual(createdSessions[0].tokenHash, result.token);
  assert.equal(createdSessions[0].tokenHash.byteLength, 32);
  assert.ok(result.expiresAt instanceof Date);
  assert.equal(createdSessions[0].deviceLabel, 'USEME Android Test');
  assert.equal(createdSessions[0].ipHash.byteLength, 32);
  assert.equal(createdRefreshTokens.length, 1);
  assert.equal(createdRefreshTokens[0].userId, user.id);
  assert.equal(createdRefreshTokens[0].sessionId, 'session-1');
  assert.equal(createdRefreshTokens[0].tokenHash.byteLength, 32);
  assert.ok(result.refreshToken);
  assert.ok(result.refreshExpiresAt instanceof Date);
  assert.ok(result.expiresAt.getTime() <= Date.now() + 15 * 60_000 + 1000);
});

test('login rejects incorrect credentials without creating a session', async () => {
  const user = userFixture();
  let sessionCreates = 0;
  const prisma = {
    user: { findUnique: async () => user },
    userSession: { create: async () => { sessionCreates += 1; } }
  };
  const service = new AuthService(prisma);

  await assert.rejects(
    service.login(
      { email: user.email, password: 'incorrect-password-value' },
      { client: 'web' }
    ),
    (error) => error.getStatus?.() === 401
  );
  assert.equal(sessionCreates, 0);
});

test('login performs a dummy password derivation for unknown accounts', async () => {
  let sessionCreates = 0;
  const prisma = {
    user: { findUnique: async () => null },
    userSession: { create: async () => { sessionCreates += 1; } }
  };
  const service = new AuthService(prisma);

  await assert.rejects(
    service.login(
      { email: 'missing@example.test', password: PASSWORD },
      { client: 'web' }
    ),
    (error) => error.getStatus?.() === 401
  );
  assert.equal(sessionCreates, 0);
});

test('registration requires all policy acknowledgements when configured', async () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalPolicy = process.env.REQUIRE_POLICY_ACCEPTANCE;
  process.env.NODE_ENV = 'test';
  process.env.REQUIRE_POLICY_ACCEPTANCE = 'true';
  let transactionCalls = 0;
  const prisma = {
    $transaction: async (callback) => {
      transactionCalls += 1;
      return callback({});
    }
  };
  try {
    const service = new AuthService(prisma);
    await assert.rejects(
      service.register(
        { email: 'new@example.test', displayName: 'New User', password: PASSWORD, role: 'customer' },
        { client: 'web' }
      ),
      (error) => error.getStatus?.() === 403
    );
    assert.equal(transactionCalls, 0);
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalPolicy === undefined) delete process.env.REQUIRE_POLICY_ACCEPTANCE;
    else process.env.REQUIRE_POLICY_ACCEPTANCE = originalPolicy;
  }
});

test('worker registration atomically creates roles, consent events and a session', async () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalPolicy = process.env.REQUIRE_POLICY_ACCEPTANCE;
  process.env.NODE_ENV = 'test';
  process.env.REQUIRE_POLICY_ACCEPTANCE = 'true';
  const user = userFixture();
  let capturedCreate;
  let capturedConsent;
  let capturedSession;
  let capturedRefreshToken;
  let transactionOptions;
  const tx = {
    user: {
      create: async (args) => { capturedCreate = args; return user; },
      findUniqueOrThrow: async () => user
    },
    privacyConsentEvent: {
      createMany: async (args) => { capturedConsent = args; return { count: 3 }; }
    },
    userSession: {
      create: async (args) => { capturedSession = args; return { id: 'session-2' }; }
    },
    nativeRefreshToken: {
      create: async (args) => { capturedRefreshToken = args; return { id: 'refresh-2' }; }
    }
  };
  const prisma = {
    $transaction: async (callback, options) => {
      transactionOptions = options;
      return callback(tx);
    }
  };

  try {
    const service = new AuthService(prisma);
    const result = await service.register(
      {
        email: 'new-worker@example.test',
        displayName: 'New Worker',
        password: PASSWORD,
        role: 'worker',
        termsAccepted: true,
        privacyAccepted: true,
        communityGuidelinesAccepted: true
      },
      { client: 'mobile', userAgent: 'USEME Test' }
    );

    assert.deepEqual(capturedCreate.data.roles.create.map((item) => item.role), ['customer', 'worker']);
    assert.equal(capturedCreate.data.workerProfile.create.headline, 'Independent service professional');
    assert.equal(capturedConsent.data.length, 3);
    assert.ok(capturedConsent.data.every((item) => item.granted === true));
    assert.equal(capturedSession.data.userId, user.id);
    assert.equal(capturedSession.data.tokenHash.byteLength, 32);
    assert.equal(capturedRefreshToken.data.userId, user.id);
    assert.equal(capturedRefreshToken.data.sessionId, 'session-2');
    assert.equal(capturedRefreshToken.data.tokenHash.byteLength, 32);
    assert.ok(result.refreshToken);
    assert.ok(result.refreshExpiresAt instanceof Date);
    assert.ok(result.expiresAt.getTime() <= Date.now() + 15 * 60_000 + 1000);
    assert.equal(transactionOptions.isolationLevel, 'Serializable');
    assert.equal(result.user.email, user.email);
    assert.ok(result.token);
    assert.ok(result.expiresAt instanceof Date);
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalPolicy === undefined) delete process.env.REQUIRE_POLICY_ACCEPTANCE;
    else process.env.REQUIRE_POLICY_ACCEPTANCE = originalPolicy;
  }
});


test('native refresh rotates once even after the access-token expiry and keeps the family expiry fixed', async () => {
  const user = userFixture();
  const familyId = '0f9f6bb8-a9a4-4e03-b19c-8ee2172a51bb';
  const refreshExpiresAt = new Date(Date.now() + 60 * 24 * 60 * 60_000);
  const current = {
    id: 'refresh-1',
    userId: user.id,
    sessionId: 'native-session-1',
    familyId,
    tokenHash: new Uint8Array(32),
    expiresAt: refreshExpiresAt,
    status: 'ACTIVE',
    revokedAt: null,
    session: {
      id: 'native-session-1',
      userId: user.id,
      revokedAt: null,
      expiresAt: new Date(Date.now() - 1000)
    },
    user
  };
  let refreshLookup;
  let rotationUpdate;
  let accessUpdate;
  let nextRefresh;
  const prisma = {
    $transaction: async (callback) => callback({
      nativeRefreshToken: {
        findUnique: async (args) => { refreshLookup = args; return current; },
        updateMany: async (args) => { rotationUpdate = args; return { count: 1 }; },
        create: async (args) => { nextRefresh = args; return { id: 'refresh-2' }; }
      },
      userSession: {
        updateMany: async (args) => { accessUpdate = args; return { count: 1 }; }
      }
    })
  };

  const service = new AuthService(prisma);
  const result = await service.refreshNative('r'.repeat(64));

  assert.equal(refreshLookup.where.tokenHash.byteLength, 32);
  assert.equal(rotationUpdate.where.id, current.id);
  assert.equal(rotationUpdate.data.status, 'ROTATED');
  assert.ok(rotationUpdate.data.usedAt instanceof Date);
  assert.equal(accessUpdate.where.id, current.sessionId);
  assert.equal(accessUpdate.data.tokenHash.byteLength, 32);
  assert.ok(accessUpdate.data.expiresAt.getTime() > Date.now());
  assert.ok(accessUpdate.data.expiresAt.getTime() <= Date.now() + 15 * 60_000 + 1000);
  assert.equal(nextRefresh.data.userId, user.id);
  assert.equal(nextRefresh.data.sessionId, current.sessionId);
  assert.equal(nextRefresh.data.familyId, familyId);
  assert.equal(nextRefresh.data.expiresAt.getTime(), refreshExpiresAt.getTime());
  assert.equal(nextRefresh.data.tokenHash.byteLength, 32);
  assert.equal(result.user.id, user.id);
  assert.ok(result.token);
  assert.ok(result.refreshToken);
  assert.equal(result.refreshExpiresAt.getTime(), refreshExpiresAt.getTime());
});

test('reusing a rotated native refresh token revokes its active family and session', async () => {
  const user = userFixture();
  const current = {
    id: 'refresh-old',
    userId: user.id,
    sessionId: 'native-session-2',
    familyId: 'a4e0d3a1-8898-4a31-8b21-6d4a1c8876b4',
    status: 'ROTATED',
    revokedAt: null,
    expiresAt: new Date(Date.now() + 60_000),
    session: { id: 'native-session-2', revokedAt: null, expiresAt: new Date(Date.now() + 60_000) },
    user
  };
  const updates = [];
  const securityEvents = [];
  const prisma = {
    $transaction: async (callback) => callback({
      nativeRefreshToken: {
        findUnique: async () => current,
        updateMany: async (args) => { updates.push({ table: 'refresh', args }); return { count: 1 }; }
      },
      userSession: {
        updateMany: async (args) => { updates.push({ table: 'session', args }); return { count: 1 }; }
      },
      authSecurityEvent: {
        create: async (args) => { securityEvents.push(args); return { id: 'security-event-1' }; }
      }
    })
  };
  const service = new AuthService(prisma);

  await assert.rejects(
    service.refreshNative('x'.repeat(64)),
    (error) => error.getStatus?.() === 401
  );
  assert.equal(updates.length, 2);
  assert.ok(updates.some((item) => item.table === 'refresh' && item.args.where.familyId === current.familyId));
  assert.ok(updates.some((item) => item.table === 'session' && item.args.where.id === current.sessionId));
  assert.ok(updates.every((item) => item.args.data.revokedAt instanceof Date));
  assert.equal(securityEvents.length, 1);
  assert.equal(securityEvents[0].data.userId, user.id);
  assert.equal(securityEvents[0].data.sessionId, current.sessionId);
  assert.equal(securityEvents[0].data.familyId, current.familyId);
  assert.equal(securityEvents[0].data.eventType, 'NATIVE_REFRESH_REUSE_DETECTED');
  assert.equal(securityEvents[0].data.metadata.reason, 'ROTATED_TOKEN_REUSED');
  assert.equal(JSON.stringify(securityEvents[0]).includes('x'.repeat(64)), false);
});

test('logout revokes both the native access session and active refresh tokens', async () => {
  const operations = [];
  const prisma = {
    userSession: {
      updateMany: async (args) => { operations.push({ table: 'session', args }); return { count: 1 }; }
    },
    nativeRefreshToken: {
      updateMany: async (args) => { operations.push({ table: 'refresh', args }); return { count: 1 }; }
    },
    $transaction: async (promises) => Promise.all(promises)
  };
  const service = new AuthService(prisma);
  await service.logout('native-session-3');

  assert.equal(operations.length, 2);
  const refresh = operations.find((item) => item.table === 'refresh');
  assert.equal(refresh.args.where.sessionId, 'native-session-3');
  assert.equal(refresh.args.data.status, 'REVOKED');
});


test('a concurrent refresh compare-and-set loss revokes the family and records a replay event', async () => {
  const user = userFixture();
  const current = {
    id: 'refresh-concurrent',
    userId: user.id,
    sessionId: 'native-session-concurrent',
    familyId: '2f2e3fa3-1ef0-4b5b-962a-7ec6bfcd7055',
    status: 'ACTIVE',
    revokedAt: null,
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60_000),
    session: {
      id: 'native-session-concurrent',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 15 * 60_000)
    },
    user
  };
  const refreshUpdates = [];
  const sessionUpdates = [];
  const auditEvents = [];
  const prisma = {
    $transaction: async (callback) => callback({
      nativeRefreshToken: {
        findUnique: async () => current,
        updateMany: async (args) => {
          refreshUpdates.push(args);
          // Simulate another request winning ACTIVE -> ROTATED first.
          return args.where.id === current.id ? { count: 0 } : { count: 1 };
        }
      },
      userSession: {
        updateMany: async (args) => { sessionUpdates.push(args); return { count: 1 }; }
      },
      authSecurityEvent: {
        create: async (args) => { auditEvents.push(args); return { id: 'audit-concurrent' }; }
      }
    })
  };
  const service = new AuthService(prisma);

  await assert.rejects(
    service.refreshNative('c'.repeat(64)),
    (error) => error.getStatus?.() === 401
  );
  assert.equal(refreshUpdates[0].where.id, current.id);
  assert.equal(refreshUpdates[0].data.status, 'ROTATED');
  assert.equal(refreshUpdates[1].where.familyId, current.familyId);
  assert.equal(refreshUpdates[1].data.status, 'REVOKED');
  assert.equal(sessionUpdates.length, 1);
  assert.equal(sessionUpdates[0].where.id, current.sessionId);
  assert.ok(sessionUpdates[0].data.revokedAt instanceof Date);
  assert.equal(auditEvents.length, 1);
  assert.equal(auditEvents[0].data.eventType, 'NATIVE_REFRESH_REUSE_DETECTED');
  assert.equal(auditEvents[0].data.metadata.reason, 'CONCURRENT_REFRESH_REUSE');
});
