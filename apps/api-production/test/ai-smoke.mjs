import assert from 'node:assert/strict';

const baseUrl = process.env.USEME_API_URL || 'http://127.0.0.1:4200/api';
const origin = new URL(baseUrl).origin;
const email = `ai-smoke-${Date.now()}@example.test`;
const password = 'A-safe-useme-ai-smoke-password-2027';
const headers = { 'content-type': 'application/json', 'x-useme-client': 'web', origin };

async function request(path, options = {}) {
  return fetch(new URL(path, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'), options);
}

const registration = await request('auth/register', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    email,
    displayName: 'AI Capability Smoke User',
    password,
    termsAccepted: true,
    privacyAccepted: true,
    communityGuidelinesAccepted: true
  })
});
assert.equal(registration.status, 201);
const cookie = registration.headers.get('set-cookie');
assert.ok(cookie?.includes('useme_session='));

const unauthorized = await request('ai/capabilities');
assert.equal(unauthorized.status, 401, 'AI capability status must require an authenticated user');

const capabilities = await request('ai/capabilities', { headers: { cookie } });
assert.equal(capabilities.status, 200);
const state = await capabilities.json();
assert.equal(state.configured, false);
assert.equal(state.provider, 'UNCONFIGURED');
assert.equal(state.storesPromptOrResponseInUSEME, false);

const disabled = await request('ai/assist', {
  method: 'POST',
  headers: { ...headers, cookie },
  body: JSON.stringify({
    task: 'SERVICE_REQUEST_DRAFT',
    text: 'My kitchen tap is leaking.',
    aiProcessingConsent: true
  })
});
assert.equal(disabled.status, 503, 'an unconfigured provider must fail closed without a fake response');
const error = await disabled.json();
assert.match(error.message, /not configured/);

console.log('AI capability smoke passed: authenticated access, no provider credentials, and fail-closed response with no simulated output.');
