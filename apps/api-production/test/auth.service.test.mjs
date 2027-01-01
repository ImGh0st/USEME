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
  const prisma = {
    user: { findUnique: async () => user },
    userSession: { create: async ({ data }) => { createdSessions.push(data); return { id: 'session-1' }; } }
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
