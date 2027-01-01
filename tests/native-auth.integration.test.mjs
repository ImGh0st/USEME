import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../apps/api/server.mjs';

async function setup(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'useme-native-auth-'));
  const app = createApp({
    dbPath: path.join(root, 'test.sqlite'),
    uploadDir: path.join(root, 'uploads'),
    nodeEnv: 'test',
    cookieSecure: false,
    sessionDays: 2
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => {
    await new Promise((resolve) => app.server.close(resolve));
    app.db.close();
    rmSync(root, { recursive: true, force: true });
  });
  return {
    db: app.db,
    async request(pathname, { method = 'GET', body, accessToken, status } = {}) {
      const headers = {};
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
      const response = await fetch(baseUrl + pathname, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body)
      });
      const payload = await response.json().catch(() => ({}));
      if (status !== undefined) assert.equal(response.status, status, JSON.stringify(payload));
      return { response, payload };
    }
  };
}

const credentials = {
  email: 'native@example.test',
  displayName: 'Native Test User',
  password: 'SafeNativePassword!234',
  role: 'worker'
};

test('native registration issues bearer credentials and refresh rotation detects replay', async (t) => {
  const api = await setup(t);
  const registration = await api.request('/api/auth/native/register', {
    method: 'POST', body: credentials, status: 201
  });
  const initial = registration.payload.tokens;
  assert.equal(registration.payload.user.email, credentials.email);
  assert.equal(initial.tokenType, 'Bearer');
  assert.ok(initial.accessToken);
  assert.ok(initial.refreshToken);
  assert.notEqual(initial.accessToken, initial.refreshToken);

  const profile = await api.request('/api/me', { accessToken: initial.accessToken, status: 200 });
  assert.equal(profile.payload.user.id, registration.payload.user.id);

  const changedRole = await api.request('/api/me/active-role', {
    method: 'POST', body: { role: 'customer' }, accessToken: initial.accessToken, status: 200
  });
  assert.equal(changedRole.payload.user.activeRole, 'customer');

  const rotated = await api.request('/api/auth/native/refresh', {
    method: 'POST', body: { refreshToken: initial.refreshToken }, status: 200
  });
  const next = rotated.payload.tokens;
  assert.ok(next.accessToken);
  assert.ok(next.refreshToken);
  assert.notEqual(next.refreshToken, initial.refreshToken);

  await api.request('/api/me', { accessToken: initial.accessToken, status: 401 });
  await api.request('/api/me', { accessToken: next.accessToken, status: 200 });

  // A previously rotated token is never accepted again and revokes the entire token family.
  await api.request('/api/auth/native/refresh', {
    method: 'POST', body: { refreshToken: initial.refreshToken }, status: 401
  });
  await api.request('/api/me', { accessToken: next.accessToken, status: 401 });
  await api.request('/api/auth/native/refresh', {
    method: 'POST', body: { refreshToken: next.refreshToken }, status: 401
  });
});

test('native login and logout revoke access and refresh credentials', async (t) => {
  const api = await setup(t);
  await api.request('/api/auth/native/register', { method: 'POST', body: credentials, status: 201 });
  const login = await api.request('/api/auth/native/login', {
    method: 'POST',
    body: { email: credentials.email, password: credentials.password },
    status: 200
  });
  const tokens = login.payload.tokens;
  await api.request('/api/auth/native/logout', {
    method: 'POST', accessToken: tokens.accessToken, status: 200
  });
  await api.request('/api/me', { accessToken: tokens.accessToken, status: 401 });
  await api.request('/api/auth/native/refresh', {
    method: 'POST', body: { refreshToken: tokens.refreshToken }, status: 401
  });
});

test('native bearer authentication is required for non-browser writes', async (t) => {
  const api = await setup(t);
  await api.request('/api/me/active-role', {
    method: 'POST', body: { role: 'worker' }, status: 403
  });
});

test('suspended accounts cannot refresh a native device session', async (t) => {
  const api = await setup(t);
  const registered = await api.request('/api/auth/native/register', {
    method: 'POST', body: credentials, status: 201
  });
  api.db.prepare("UPDATE users SET status='SUSPENDED' WHERE id=?").run(registered.payload.user.id);
  await api.request('/api/auth/native/refresh', {
    method: 'POST', body: { refreshToken: registered.payload.tokens.refreshToken }, status: 401
  });
  await api.request('/api/me', { accessToken: registered.payload.tokens.accessToken, status: 401 });
});
