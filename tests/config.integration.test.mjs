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
