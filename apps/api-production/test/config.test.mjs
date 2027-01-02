import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAppConfig, normalizeEmail } from '../dist/config/app-config.js';

const original = { ...process.env };
function withEnv(values, callback) {
  for (const key of ['NODE_ENV','PORT','DATABASE_URL','REDIS_URL','COOKIE_SECURE','SESSION_DAYS','CORS_ORIGINS','TRUST_PROXY','REQUIRE_POLICY_ACCEPTANCE']) {
    delete process.env[key];
  }
  Object.assign(process.env, values);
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
    CORS_ORIGINS: 'https://app.useme.example/,https://app.useme.example'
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
