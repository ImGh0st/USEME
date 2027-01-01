import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { createApp } from '../apps/api/server.mjs';
import { createAuthService } from '../apps/api/src/modules/auth/service.mjs';

test('global currency catalogue and authenticated regional preferences API', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'useme-globalization-'));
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

  const address = app.server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const auth = createAuthService(app.db, app.config);
  const account = auth.createAccount({
    email: 'regional-preferences@example.test',
    displayName: 'Regional Preferences',
    password: 'Safe-test-password-2027',
    role: 'customer'
  });
  const cookie = `useme_session=${encodeURIComponent(account.token)}`;

  async function request(route, options = {}) {
    return fetch(new URL(route, baseUrl), {
      ...options,
      headers: {
        ...(options.body ? { 'content-type': 'application/json' } : {}),
        ...(options.method && options.method !== 'GET' ? { 'x-useme-client': 'web' } : {}),
        ...(options.headers ?? {})
      }
    });
  }

  try {
    const catalogueResponse = await request('/api/global-markets/currencies?locale=te-IN');
    assert.equal(catalogueResponse.status, 200);
    const catalogue = await catalogueResponse.json();
    assert.ok(catalogue.currencies.length >= 150);
    assert.ok(catalogue.currencies.some((item) => item.code === 'INR'));
    assert.ok(catalogue.currencies.some((item) => item.code === 'USD'));
    assert.equal(catalogue.exchangeRates.configured, false);

    const invalidLocale = await request('/api/global-markets/currencies?locale=not-a-locale');
    assert.equal(invalidLocale.status, 400);

    const unauthenticated = await request('/api/me/preferences');
    assert.equal(unauthenticated.status, 401);

    const update = await request('/api/me/preferences', {
      method: 'PATCH',
      headers: { cookie },
      body: JSON.stringify({
        countryCode: 'IN',
        locale: 'te-IN',
        currency: 'INR',
        timeZone: 'Asia/Kolkata',
        languageProfile: {
          display: 'te-IN',
          reading: 'te-IN',
          speaking: 'te-IN',
          translationTarget: 'hi-IN',
          voiceAssistant: 'te-IN',
          search: 'en-IN',
          notifications: 'te-IN',
          subtitles: 'te-IN'
        }
      })
    });
    assert.equal(update.status, 200);
    const updated = await update.json();
    assert.equal(updated.preferences.locale, 'te-IN');
    assert.equal(updated.preferences.languageProfile.translationTarget, 'hi-IN');

    const readBack = await request('/api/me/preferences', { headers: { cookie } });
    assert.equal(readBack.status, 200);
    const saved = await readBack.json();
    assert.equal(saved.preferences.currency, 'INR');
    assert.equal(saved.preferences.languageProfile.speaking, 'te-IN');

    const invalidUpdate = await request('/api/me/preferences', {
      method: 'PATCH',
      headers: { cookie },
      body: JSON.stringify({ currency: 'ZZZ' })
    });
    assert.equal(invalidUpdate.status, 400);

    const afterInvalidUpdate = await request('/api/me/preferences', { headers: { cookie } });
    const unchanged = await afterInvalidUpdate.json();
    assert.equal(unchanged.preferences.currency, 'INR');
    assert.equal(unchanged.preferences.locale, 'te-IN');

    const capabilitiesResponse = await request('/api/global-markets/capabilities');
    assert.equal(capabilitiesResponse.status, 200);
    const capabilities = await capabilitiesResponse.json();
    assert.deepEqual(capabilities.capabilities.userInterfaceTranslationLocales, ['en','te-IN','hi-IN','ta-IN','bn-IN','kn-IN','ml-IN','mr-IN','gu-IN','pa-IN','ur-IN']);
    assert.equal(capabilities.capabilities.machineTranslation.configured, false);
  } finally {
    await new Promise((resolve) => app.server.close(resolve));
    app.db.close();
    await rm(directory, { recursive: true, force: true });
  }
});
