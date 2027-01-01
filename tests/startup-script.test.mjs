import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('npm start preserves the host-supplied production mode', async () => {
  const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(packageJson.scripts.start, 'node --env-file-if-exists=.env apps/api/server.mjs');
  assert.doesNotMatch(packageJson.scripts.start, /NODE_ENV\s*=\s*development/i);
});

test('Docker image defaults to production and exposes a readiness healthcheck', async () => {
  const dockerfile = await readFile(new URL('../Dockerfile', import.meta.url), 'utf8');
  assert.match(dockerfile, /^ENV NODE_ENV=production/m);
  assert.match(dockerfile, /\/readyz/);
  assert.match(dockerfile, /HEALTHCHECK/);
});
