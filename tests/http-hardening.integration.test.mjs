import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../apps/api/server.mjs';

function rawRequest(port, requestPath, hostHeader = 'localhost') {
  return new Promise((resolve, reject) => {
    const request = http.request({
      hostname: '127.0.0.1',
      port,
      path: requestPath,
      method: 'GET',
      headers: { Host: hostHeader }
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({
        status: response.statusCode,
        headers: response.headers,
        body: Buffer.concat(chunks).toString('utf8')
      }));
    });
    request.on('error', reject);
    request.end();
  });
}

test('HTTP parser ignores Host for routing and handles malformed or absolute request targets safely', async (t) => {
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

  const ordinary = await rawRequest(port, '/', 'attacker-controlled.example');
  assert.equal(ordinary.status, 200);
  assert.match(ordinary.headers['content-security-policy'] ?? '', /default-src 'self'/);

  const malformed = await rawRequest(port, '/%E0%A4%A');
  assert.equal(malformed.status, 400);
  assert.match(malformed.body, /Invalid request target/);

  const absoluteForm = await rawRequest(port, 'http://attacker.example/');
  assert.equal(absoluteForm.status, 400);
  assert.match(absoluteForm.body, /Invalid request target/);

  const afterRejectedRequests = await rawRequest(port, '/');
  assert.equal(afterRejectedRequests.status, 200, 'a malformed request must not crash the server');
});
