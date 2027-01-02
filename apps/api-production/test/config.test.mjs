import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAppConfig, normalizeEmail } from '../dist/config/app-config.js';

const original = { ...process.env };
function withEnv(values, callback) {
  for (const key of ['NODE_ENV','PORT','DATABASE_URL','REDIS_URL','COOKIE_SECURE','SESSION_DAYS','CORS_ORIGINS','TRUST_PROXY','REQUIRE_POLICY_ACCEPTANCE','AI_PROVIDER_API_KEY','AI_MODEL','AI_ENDPOINT','AI_ALLOWED_ENDPOINT_HOSTS','AI_REQUEST_TIMEOUT_MS','SENSITIVE_DATA_KEY','PRIVATE_ATTACHMENT_DIR','CALL_BRIDGE_PROVIDER','CALL_BRIDGE_ADAPTER_URL','CALL_BRIDGE_SECRET','CALL_SESSION_MINUTES']) {
    delete process.env[key];
  }
  Object.assign(process.env, { PRIVATE_ATTACHMENT_DIR: '/tmp/useme-test-private-attachments' }, values);
  try { callback(); }
  finally {
    for (const key of Object.keys(process.env)) {
      if (!(key in original)) delete process.env[key];
    }
    Object.assign(process.env, original);
  }
}

test('production API accepts only PostgreSQL and Redis connection URLs', () => {
  withEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://useme:secret@localhost:5432/useme',
    REDIS_URL: 'redis://localhost:6379'
  }, () => {
    const config = loadAppConfig();
    assert.equal(config.nodeEnv, 'test');
    assert.equal(config.port, 4200);
    assert.equal(config.cookieSecure, false);
  });

  withEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'file:./data/useme.sqlite',
    REDIS_URL: 'redis://localhost:6379'
  }, () => {
    assert.throws(() => loadAppConfig(), /requires PostgreSQL/);
  });
});

test('production refuses insecure cookies and missing HTTPS CORS origins', () => {
  withEnv({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://useme:secret@localhost:5432/useme',
    REDIS_URL: 'rediss://redis.example:6380',
    COOKIE_SECURE: 'false',
    CORS_ORIGINS: 'https://app.useme.example'
  }, () => {
    assert.throws(() => loadAppConfig(), /COOKIE_SECURE=true/);
  });

  withEnv({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://useme:secret@localhost:5432/useme',
    REDIS_URL: 'rediss://redis.example:6380',
    COOKIE_SECURE: 'true'
  }, () => {
    assert.throws(() => loadAppConfig(), /CORS_ORIGINS/);
  });
});

test('CORS settings accept only normalized origins, never credentials or URL paths', () => {
  withEnv({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://useme:secret@localhost:5432/useme',
    REDIS_URL: 'rediss://redis.example:6380',
    COOKIE_SECURE: 'true',
    CORS_ORIGINS: 'https://app.useme.example/,https://app.useme.example',
    SENSITIVE_DATA_KEY: 'test-only-key-with-more-than-32-bytes-2027'
  }, () => {
    const config = loadAppConfig();
    assert.deepEqual(config.corsOrigins, ['https://app.useme.example']);
  });

  for (const invalidOrigin of [
    'https://app.useme.example/path',
    'https://user:secret@app.useme.example',
    'https://app.useme.example?debug=true',
    'https://app.useme.example#fragment',
    'http://app.useme.example'
  ]) {
    withEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://useme:secret@localhost:5432/useme',
      REDIS_URL: 'rediss://redis.example:6380',
      COOKIE_SECURE: 'true',
      CORS_ORIGINS: invalidOrigin
    }, () => {
      assert.throws(() => loadAppConfig(), /CORS_ORIGINS|HTTPS/);
    });
  }
});


test('AI provider credentials require a supported model and exact HTTPS host allowlist', () => {
  const base = {
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://useme:secret@localhost:5432/useme',
    REDIS_URL: 'redis://localhost:6379',
    AI_PROVIDER_API_KEY: 'server-only-test-key',
    AI_MODEL: 'provider-supported-model',
    AI_ENDPOINT: 'https://api.openai.com/v1/responses',
    AI_ALLOWED_ENDPOINT_HOSTS: 'api.openai.com',
    AI_REQUEST_TIMEOUT_MS: '12000'
  };
  withEnv(base, () => {
    const config = loadAppConfig();
    assert.equal(config.aiProviderApiKey, 'server-only-test-key');
    assert.equal(config.aiModel, 'provider-supported-model');
    assert.equal(config.aiEndpoint, 'https://api.openai.com/v1/responses');
    assert.deepEqual(config.aiAllowedEndpointHosts, ['api.openai.com']);
    assert.equal(config.aiTimeoutMs, 12000);
  });
  withEnv({ ...base, AI_MODEL: '' }, () => {
    assert.throws(() => loadAppConfig(), /AI_MODEL must be explicitly configured/);
  });
  withEnv({ ...base, AI_ENDPOINT: 'https://attacker.example/v1/responses' }, () => {
    assert.throws(() => loadAppConfig(), /host is not in AI_ALLOWED_ENDPOINT_HOSTS/);
  });
  withEnv({ ...base, AI_ALLOWED_ENDPOINT_HOSTS: '*.openai.com' }, () => {
    assert.throws(() => loadAppConfig(), /exact public hostnames/);
  });
  withEnv({ ...base, AI_ENDPOINT: 'http://api.openai.com/v1/responses' }, () => {
    assert.throws(() => loadAppConfig(), /must use HTTPS/);
  });
  withEnv({ ...base, AI_REQUEST_TIMEOUT_MS: '999999' }, () => {
    assert.throws(() => loadAppConfig(), /AI_REQUEST_TIMEOUT_MS/);
  });
});


test('production requires a sufficiently strong sensitive-data encryption key', () => {
  withEnv({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://useme:secret@localhost:5432/useme',
    REDIS_URL: 'rediss://redis.example:6380',
    COOKIE_SECURE: 'true',
    CORS_ORIGINS: 'https://app.useme.example'
  }, () => {
    assert.throws(() => loadAppConfig(), /SENSITIVE_DATA_KEY must be at least 32 bytes/);
  });
  withEnv({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://useme:secret@localhost:5432/useme',
    REDIS_URL: 'rediss://redis.example:6380',
    COOKIE_SECURE: 'true',
    CORS_ORIGINS: 'https://app.useme.example',
    SENSITIVE_DATA_KEY: 'a-valid-production-secret-with-more-than-32-bytes'
  }, () => {
    assert.ok(loadAppConfig().sensitiveDataKey.length >= 32);
  });
  withEnv({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://useme:secret@localhost:5432/useme',
    REDIS_URL: 'rediss://redis.example:6380',
    COOKIE_SECURE: 'true',
    CORS_ORIGINS: 'https://app.useme.example',
    SENSITIVE_DATA_KEY: 'CHANGE_ME_TO_A_RANDOM_SECRET_AT_LEAST_32_BYTES'
  }, () => {
    assert.throws(() => loadAppConfig(), /must be a randomly generated secret/);
  });
});

test('invalid configuration is rejected and email addresses are canonicalized', () => {
  withEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://useme:secret@localhost:5432/useme',
    REDIS_URL: 'http://localhost:6379'
  }, () => {
    assert.throws(() => loadAppConfig(), /redis:\/\/ or rediss:\/\//);
  });
  assert.equal(normalizeEmail('  USER@Example.COM '), 'user@example.com');
  assert.throws(() => normalizeEmail('not-an-email'), /valid email address/);
});


test('production requires an absolute private attachment storage directory', () => {
  withEnv({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://useme:secret@localhost:5432/useme',
    REDIS_URL: 'rediss://redis.example:6380',
    COOKIE_SECURE: 'true',
    CORS_ORIGINS: 'https://app.useme.example',
    SENSITIVE_DATA_KEY: 'a-valid-production-secret-with-more-than-32-bytes'
  }, () => {
    delete process.env.PRIVATE_ATTACHMENT_DIR;
    assert.throws(() => loadAppConfig(), /PRIVATE_ATTACHMENT_DIR must be an absolute persistent storage path/);
  });
  withEnv({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://useme:secret@localhost:5432/useme',
    REDIS_URL: 'rediss://redis.example:6380',
    COOKIE_SECURE: 'true',
    CORS_ORIGINS: 'https://app.useme.example',
    SENSITIVE_DATA_KEY: 'a-valid-production-secret-with-more-than-32-bytes',
    PRIVATE_ATTACHMENT_DIR: 'relative/storage/path'
  }, () => {
    assert.throws(() => loadAppConfig(), /PRIVATE_ATTACHMENT_DIR must be an absolute persistent storage path/);
  });
});


test('telephony provider settings fail closed unless endpoint and secret are configured together', () => {
  const base = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://useme:secret@localhost:5432/useme',
    REDIS_URL: 'rediss://redis.example:6380',
    COOKIE_SECURE: 'true',
    CORS_ORIGINS: 'https://app.useme.example',
    SENSITIVE_DATA_KEY: 'a-valid-production-secret-with-more-than-32-bytes',
    PRIVATE_ATTACHMENT_DIR: '/var/lib/useme/private-attachments'
  };
  withEnv({ ...base, CALL_BRIDGE_ADAPTER_URL: 'https://telephony.example.test/adapter' }, () => {
    assert.throws(() => loadAppConfig(), /must be configured together/);
  });
  withEnv({ ...base, CALL_BRIDGE_ADAPTER_URL: 'http://telephony.example.test/adapter', CALL_BRIDGE_SECRET: 'a-provider-secret-that-is-at-least-32-bytes-long', CALL_BRIDGE_PROVIDER: 'example' }, () => {
    assert.throws(() => loadAppConfig(), /must be HTTPS on a public hostname/);
  });
  withEnv({ ...base, CALL_BRIDGE_ADAPTER_URL: 'https://telephony.example.test/adapter', CALL_BRIDGE_SECRET: 'short', CALL_BRIDGE_PROVIDER: 'example' }, () => {
    assert.throws(() => loadAppConfig(), /CALL_BRIDGE_SECRET must be at least 32 bytes/);
  });
  withEnv({ ...base, CALL_BRIDGE_ADAPTER_URL: 'https://telephony.example.test/adapter', CALL_BRIDGE_SECRET: 'a-provider-secret-that-is-at-least-32-bytes-long', CALL_BRIDGE_PROVIDER: 'example', CALL_SESSION_MINUTES: '3' }, () => {
    assert.throws(() => loadAppConfig(), /CALL_SESSION_MINUTES must be an integer from 5 through 30/);
  });
  withEnv({ ...base, CALL_BRIDGE_ADAPTER_URL: 'https://telephony.example.test/adapter', CALL_BRIDGE_SECRET: 'a-provider-secret-that-is-at-least-32-bytes-long', CALL_BRIDGE_PROVIDER: 'example', CALL_SESSION_MINUTES: '25' }, () => {
    const config = loadAppConfig();
    assert.equal(config.callBridgeProvider, 'example');
    assert.equal(config.callSessionMinutes, 25);
  });
});
