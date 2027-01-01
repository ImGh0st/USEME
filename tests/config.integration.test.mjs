import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../apps/api/src/config.mjs';

test('PostgreSQL DATABASE_URL fails closed instead of silently selecting SQLite', () => {
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgresql://useme:secret@db:5432/useme';
  try {
    assert.throws(() => loadConfig(), /PostgreSQL runtime is not implemented.*refusing to silently fall back/i);
  } finally {
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
  }
});

test('production configuration refuses insecure session cookies', () => {
  assert.throws(() => loadConfig({
    dbPath: '/tmp/useme-config-test.sqlite',
    nodeEnv: 'production',
    cookieSecure: false,
  }), /COOKIE_SECURE=true is mandatory/i);
});

test('local development defaults to SQLite and non-production cookie settings', () => {
  const previous = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const config = loadConfig({ nodeEnv: 'test' });
    assert.match(config.dbPath, /data[\\/]useme\.sqlite$/);
    assert.equal(config.cookieSecure, false);
  } finally {
    if (previous !== undefined) process.env.DATABASE_URL = previous;
  }
});

test('production requires real public identity, monitored contacts and counsel approval', () => {
  const base = { dbPath: '/tmp/useme-config-public-test.sqlite', nodeEnv: 'production', cookieSecure: true,
    sensitiveDataKey: 'a-real-high-entropy-secret-set-in-a-secret-manager', publicBaseUrl: 'https://useme.example',
    legalEntityName: 'USEME Platform Private Limited', legalEntityAddress: 'Registered office address in India',
    grievanceOfficerName: 'Grievance Officer', grievanceEmail: 'grievance@example.test', privacyEmail: 'privacy@example.test',
    copyrightContactEmail: 'copyright@example.test', safetyContactEmail: 'safety@example.test', legalReviewApproved: false };
  assert.throws(() => loadConfig(base), /LEGAL_REVIEW_APPROVED=true/);
  assert.throws(() => loadConfig({ ...base, legalReviewApproved: true }), /SQLite is a local development adapter/);
  assert.throws(() => loadConfig({ ...base, legalEntityName: '', legalReviewApproved: true }), /legalEntityName/);
});

test('SQLite schema declares each table only once', async () => {
  const { readFile } = await import('node:fs/promises');
  const schema = await readFile(new URL('../apps/api/src/db/schema.mjs', import.meta.url), 'utf8');
  const declarations = [...schema.matchAll(/CREATE TABLE IF NOT EXISTS\s+([a-z0-9_]+)/gi)].map((match) => match[1].toLowerCase());
  const duplicates = declarations.filter((name, index) => declarations.indexOf(name) !== index);
  assert.deepEqual(duplicates, []);
});


test('production rejects missing, short and placeholder encryption secrets', () => {
  const base = { nodeEnv: 'production', cookieSecure: true, dbPath: '/tmp/useme-config-key-test.sqlite',
    sensitiveDataKey: 'a-real-high-entropy-secret-set-in-a-secret-manager', publicBaseUrl: 'https://useme.example',
    legalEntityName: 'USEME Platform Private Limited', legalEntityAddress: 'Registered office address in India',
    grievanceOfficerName: 'Grievance Officer', grievanceEmail: 'grievance@example.test', privacyEmail: 'privacy@example.test',
    copyrightContactEmail: 'copyright@example.test', safetyContactEmail: 'safety@example.test', legalReviewApproved: true };
  assert.throws(() => loadConfig({ ...base, sensitiveDataKey: 'short-secret' }), /at least 32 UTF-8 bytes/i);
  assert.throws(() => loadConfig({ ...base, sensitiveDataKey: 'DEVELOPMENT-ONLY-KEY-CHANGE-BEFORE-PRODUCTION' }), /non-placeholder secret/i);
  assert.throws(() => loadConfig({ ...base, publicBaseUrl: 'https://useme.example/admin' }), /HTTPS origin without credentials, path, query or fragment/i);
});

test('AI endpoint must use HTTPS and an exact public hostname allowlist', () => {
  const base = { nodeEnv: 'test', dbPath: '/tmp/useme-config-ai-test.sqlite', aiProviderApiKey: 'server-only-test-key', aiModel: 'mock-model' };
  assert.throws(() => loadConfig({ ...base, aiEndpoint: 'http://api.openai.com/v1/responses' }), /must use HTTPS/i);
  assert.throws(() => loadConfig({ ...base, aiEndpoint: 'https://evil.example/v1/responses' }), /not in AI_ALLOWED_ENDPOINT_HOSTS/i);
  assert.throws(() => loadConfig({ ...base, aiAllowedEndpointHosts: 'localhost' }), /exact public hostnames/i);
  assert.throws(() => loadConfig({ ...base, aiAllowedEndpointHosts: '*.openai.com' }), /exact public hostnames/i);
  assert.doesNotThrow(() => loadConfig({ ...base, aiEndpoint: 'https://api.openai.com/v1/responses' }));
  assert.doesNotThrow(() => loadConfig({ ...base, aiEndpoint: 'https://ai.example/v1/responses', aiAllowedEndpointHosts: 'ai.example' }));
});

test('invalid numeric runtime settings fail closed instead of becoming NaN or silent clamps', () => {
  const base = { nodeEnv: 'test', dbPath: '/tmp/useme-config-numeric-test.sqlite' };
  assert.throws(() => loadConfig({ ...base, port: 65536 }), /PORT must be an integer/i);
  assert.throws(() => loadConfig({ ...base, sessionDays: 0 }), /SESSION_DAYS must be an integer/i);
  assert.throws(() => loadConfig({ ...base, aiTimeoutMs: 50 }), /AI_REQUEST_TIMEOUT_MS must be an integer/i);
});

test('AI credentials require an explicit provider-supported model', () => {
  assert.throws(() => loadConfig({ nodeEnv: 'test', dbPath: '/tmp/useme-config-ai-model-test.sqlite', aiProviderApiKey: 'server-only-test-key' }), /AI_MODEL must be explicitly configured/i);
});
