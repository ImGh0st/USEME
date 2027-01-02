import test from 'node:test';
import assert from 'node:assert/strict';

const buildPlaceholder = 'postgresql://build:build@127.0.0.1:5432/useme?schema=public';

async function loadConfigWithoutCache() {
  return (await import(`../prisma.config.mjs?test=${Math.random()}`)).default;
}

test('Prisma client generation has a safe local fallback when build-time secrets are absent', async () => {
  const original = process.env.DATABASE_URL;
  try {
    delete process.env.DATABASE_URL;
    const config = await loadConfigWithoutCache();
    assert.equal(config.datasource.url, buildPlaceholder);
    assert.equal(new URL(config.datasource.url).protocol, 'postgresql:');
    assert.equal(new URL(config.datasource.url).hostname, '127.0.0.1');
  } finally {
    if (original === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = original;
  }
});

test('Prisma config prefers the explicitly provided runtime/deployment database URL', async () => {
  const original = process.env.DATABASE_URL;
  const explicitUrl = 'postgresql://useme:test@db.example.invalid:5432/useme?schema=public';
  try {
    process.env.DATABASE_URL = explicitUrl;
    const config = await loadConfigWithoutCache();
    assert.equal(config.datasource.url, explicitUrl);
  } finally {
    if (original === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = original;
  }
});
