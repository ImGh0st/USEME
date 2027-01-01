import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../apps/api/server.mjs';

function rawRequest(port, requestPath, hostHeader = 'localhost') {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port }, () => {
      socket.end(`GET ${requestPath} HTTP/1.1\r\nHost: ${hostHeader}\r\nConnection: close\r\n\r\n`);
    });
    const chunks = [];
    socket.on('data', (chunk) => chunks.push(chunk));
    socket.on('error', reject);
    socket.on('end', () => {
      const raw = Buffer.concat(chunks).toString('latin1');
      const separator = raw.indexOf('\r\n\r\n');
      const head = separator < 0 ? raw : raw.slice(0, separator);
      const body = separator < 0 ? '' : raw.slice(separator + 4);
      const status = Number(head.match(/^HTTP\/1\.\d\s+(\d+)/)?.[1] ?? 0);
      const headerLines = head.split('\r\n').slice(1);
      const headers = Object.fromEntries(headerLines.map((line) => {
        const index = line.indexOf(':');
        return index < 0 ? ['', ''] : [line.slice(0, index).trim().toLowerCase(), line.slice(index + 1).trim()];
      }));
      resolve({ status, headers, body });
    });
  });
}

test('HTTP parser ignores Host for routing and safely rejects malformed or absolute request targets', async (t) => {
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
