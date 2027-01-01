import assert from 'node:assert/strict';

const baseUrl = process.env.USEME_API_URL || 'http://127.0.0.1:4200/api';
const origin = new URL(baseUrl).origin;
const email = `smoke-${Date.now()}@example.test`;
const password = 'A-safe-useme-smoke-password-2027';
const headers = {
  'content-type': 'application/json',
  'x-useme-client': 'web',
  origin
};

async function get(path, options = {}) {
  return fetch(new URL(path, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'), options);
}

const live = await get('health/live');
assert.equal(live.status, 200, 'liveness endpoint should return 200');
const livePayload = await live.json();
assert.equal(livePayload.status, 'ok');

const ready = await get('health/ready');
assert.equal(ready.status, 200, 'readiness endpoint should return 200 when PostgreSQL and Redis are available');

const currenciesResponse = await get('global-markets/currencies?locale=te-IN');
assert.equal(currenciesResponse.status, 200);
const currencies = await currenciesResponse.json();
assert.ok(currencies.currencies.some((item) => item.code === 'INR'));
assert.ok(currencies.currencies.some((item) => item.code === 'USD'));

const registerResponse = await get('auth/register', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    email,
    displayName: 'Production Smoke Test',
    password,
    role: 'worker',
    termsAccepted: true,
    privacyAccepted: true,
    communityGuidelinesAccepted: true
  })
});
assert.equal(registerResponse.status, 201);
const cookie = registerResponse.headers.get('set-cookie');
assert.ok(cookie?.includes('useme_session='));
assert.ok(cookie.includes('HttpOnly'));
assert.ok(cookie.includes('SameSite=Lax'));
const registered = await registerResponse.json();
assert.equal(registered.user.email, email);
assert.deepEqual(registered.user.roles.sort(), ['customer','worker']);

const me = await get('auth/me', { headers: { cookie } });
assert.equal(me.status, 200);
const mePayload = await me.json();
assert.equal(mePayload.user.id, registered.user.id);

const defaultPreferences = await get('me/preferences', { headers: { cookie } });
assert.equal(defaultPreferences.status, 200);
const prefPayload = await defaultPreferences.json();
assert.equal(prefPayload.preferences.currency, 'INR');

const updatePreferences = await get('me/preferences', {
  method: 'PATCH',
  headers: { ...headers, cookie },
  body: JSON.stringify({
    locale: 'te-IN',
    currency: 'INR',
    languageProfile: {
      display: 'te-IN',
      reading: 'te-IN',
      speaking: 'te-IN'
    }
  })
});
assert.equal(updatePreferences.status, 200);
const updated = await updatePreferences.json();
assert.equal(updated.preferences.locale, 'te-IN');
assert.equal(updated.preferences.languageProfile.display, 'te-IN');

const categories = await get('services/categories');
assert.equal(categories.status, 200);
const categoryPayload = await categories.json();
assert.ok(Array.isArray(categoryPayload.categories));

const logout = await get('auth/logout', {
  method: 'POST',
  headers: { ...headers, cookie }
});
assert.equal(logout.status, 200);
const afterLogout = await get('auth/me', { headers: { cookie } });
assert.equal(afterLogout.status, 401);

console.log('Production API smoke test passed: health, currency catalogue, registration, session, preferences, category catalogue and logout.');
