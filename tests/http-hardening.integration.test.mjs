import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../apps/api/server.mjs';

function request(port, requestPath, hostHeader = 'localhost') {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: requestPath,
      method: 'GET',
      headers: { Host: hostHeader },
      timeout: 3000
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8')
      }));
    });
    req.on('timeout', () => req.destroy(new Error('HTTP test request timed out.')));
    req.on('error', reject);
    req.end();
  });
}

test('HTTP parser ignores Host for routing and safely rejects malformed or network-path request targets', async (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'useme-http-hardening-'));
  const app = createApp({
    dbPath: path.join(directory, 'useme.sqlite'),
    uploadDir: path.join(directory, 'uploads'),
    nodeEnv: 'test',
    cookieSecure: false,
    requirePolicyAcceptance: false
  });
  await new Promise((resolve, reject) => {
    app.server.once('error', reject);
    app.server.listen(0, '127.0.0.1', resolve);
  });
  const port = app.server.address().port;
  t.after(async () => {
    await new Promise((resolve) => app.server.close(resolve));
    app.db.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const live = await request(port, '/healthz');
  assert.equal(live.status, 200, 'liveness probes are public and do not require a session');
  assert.deepEqual(JSON.parse(live.body).status, 'ok');

  const ready = await request(port, '/readyz');
  assert.equal(ready.status, 200, 'readiness probes confirm that the configured database can be queried');
  assert.equal(JSON.parse(ready.body).service, 'useme-api');

  const legacyReady = await request(port, '/api/health');
  assert.equal(legacyReady.status, 200, 'the existing health route remains available without authentication');
  assert.equal(Object.hasOwn(JSON.parse(legacyReady.body), 'environment'), false, 'health must not disclose deployment configuration');

  const ordinary = await request(port, '/', 'attacker-controlled.example');
  assert.equal(ordinary.status, 200);
  assert.match(ordinary.headers['content-security-policy'] ?? '', /default-src 'self'/);

  const malformed = await request(port, '/%E0%A4%A');
  assert.equal(malformed.status, 400);
  assert.match(malformed.body, /Invalid request target/);

  const networkPath = await request(port, '//attacker.example/');
  assert.equal(networkPath.status, 400);
  assert.match(networkPath.body, /Invalid request target/);

  const afterRejectedRequests = await request(port, '/');
  assert.equal(afterRejectedRequests.status, 200, 'a malformed request must not crash the server');
});
