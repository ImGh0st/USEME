import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { createApp } from '../apps/api/server.mjs';
import { createAuthService } from '../apps/api/src/modules/auth/service.mjs';

async function withApp(options, callback) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'useme-ai-assistant-'));
  const app = createApp({
    dbPath: path.join(directory, 'useme.sqlite'),
    uploadDir: path.join(directory, 'uploads'),
    nodeEnv: 'test',
    cookieSecure: false,
    requirePolicyAcceptance: false,
    ...options
  });
  await new Promise((resolve, reject) => {
    app.server.once('error', reject);
    app.server.listen(0, '127.0.0.1', resolve);
  });
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  try {
    await callback({ app, baseUrl, directory });
  } finally {
    await new Promise((resolve) => app.server.close(resolve));
    app.db.close();
    await rm(directory, { recursive: true, force: true });
  }
}

function createAccount(app, email = 'ai-user@example.test') {
  const auth = createAuthService(app.db, app.config);
  return auth.createAccount({
    email,
    displayName: 'AI User',
    password: 'Safe-test-password-2027',
    role: 'customer'
  });
}

function makeRequest(baseUrl, route, options = {}) {
  return fetch(new URL(route, baseUrl), {
    ...options,
    headers: {
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...(options.method && options.method !== 'GET' ? { 'x-useme-client': 'web' } : {}),
      ...(options.headers ?? {})
    }
  });
}

const aiResponse = (text) => new Response(JSON.stringify({
  id: 'resp_useme_test_01',
  output: [{ type: 'message', content: [{ type: 'output_text', text }] }]
}), { status: 200, headers: { 'content-type': 'application/json' } });

test('AI endpoint remains unavailable without a configured provider and does not record consent', async () => {
  let providerCalls = 0;
  await withApp({
    aiFetchImpl: async () => { providerCalls += 1; return aiResponse('Never called'); }
  }, async ({ app, baseUrl }) => {
    const account = createAccount(app);
    const headers = { cookie: `useme_session=${encodeURIComponent(account.token)}` };

    const capabilityResponse = await makeRequest(baseUrl, '/api/global-markets/capabilities');
    assert.equal(capabilityResponse.status, 200);
    const capability = await capabilityResponse.json();
    assert.equal(capability.capabilities.aiAssistant.configured, false);

    const result = await makeRequest(baseUrl, '/api/ai/assist', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        task: 'SERVICE_REQUEST_DRAFT',
        text: 'A tap is leaking',
        aiProcessingConsent: true
      })
    });
    assert.equal(result.status, 503);
    assert.equal(providerCalls, 0);
    assert.equal(app.db.prepare("SELECT COUNT(*) AS count FROM privacy_consent_events WHERE user_id=? AND purpose_code='AI_ASSISTANCE'").get(account.user.id).count, 0);
  });
});

test('AI endpoint requires a session, same-origin mutation guard and explicit per-request consent', async () => {
  await withApp({
    aiProviderApiKey: 'test-server-key',
    aiModel: 'mock-model',
    aiFetchImpl: async () => aiResponse('Draft')
  }, async ({ app, baseUrl }) => {
    const account = createAccount(app);
    const cookie = `useme_session=${encodeURIComponent(account.token)}`;

    const unauthenticated = await makeRequest(baseUrl, '/api/ai/assist', {
      method: 'POST',
      body: JSON.stringify({ task: 'SERVICE_REQUEST_DRAFT', text: 'A leaking tap', aiProcessingConsent: true })
    });
    assert.equal(unauthenticated.status, 401);

    const missingOriginHeader = await fetch(new URL('/api/ai/assist', baseUrl), {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ task: 'SERVICE_REQUEST_DRAFT', text: 'A leaking tap', aiProcessingConsent: true })
    });
    assert.equal(missingOriginHeader.status, 403);

    const missingConsent = await makeRequest(baseUrl, '/api/ai/assist', {
      method: 'POST',
      headers: { cookie },
      body: JSON.stringify({ task: 'SERVICE_REQUEST_DRAFT', text: 'A leaking tap', aiProcessingConsent: false })
    });
    assert.equal(missingConsent.status, 400);
    assert.equal(app.db.prepare("SELECT COUNT(*) AS count FROM privacy_consent_events WHERE user_id=? AND purpose_code='AI_ASSISTANCE'").get(account.user.id).count, 0);
  });
});

test('AI API logs explicit consent and audit metadata without persisting prompt or response text', async () => {
  let received;
  await withApp({
    aiProviderApiKey: 'test-server-key',
    aiModel: 'mock-model',
    aiFetchImpl: async (url, options) => {
      received = { url, options, body: JSON.parse(options.body) };
      return aiResponse('The kitchen tap leaks while running.');
    }
  }, async ({ app, baseUrl }) => {
    const account = createAccount(app);
    const cookie = `useme_session=${encodeURIComponent(account.token)}`;
    const privatePrompt = 'My kitchen tap leaks next to a personal document marked ACCOUNT-SECRET-49382';
    const response = await makeRequest(baseUrl, '/api/ai/assist', {
      method: 'POST',
      headers: { cookie },
      body: JSON.stringify({
        task: 'SERVICE_REQUEST_DRAFT',
        text: privatePrompt,
        aiProcessingConsent: true
      })
    });

    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.assistance.outputText, 'The kitchen tap leaks while running.');
    assert.equal(payload.assistance.requiresHumanReview, true);
    assert.equal(payload.assistance.storedByUSEME, false);
    assert.equal(received.url, 'https://api.openai.com/v1/responses');
    assert.equal(received.options.headers.Authorization, 'Bearer test-server-key');
    assert.equal(received.body.store, false);
    assert.equal(received.body.input, privatePrompt);

    const consent = app.db.prepare("SELECT granted,notice_version FROM privacy_consent_events WHERE user_id=? AND purpose_code='AI_ASSISTANCE'").get(account.user.id);
    assert.equal(consent.granted, 1);
    assert.equal(consent.notice_version, '2027-01');

    const audit = app.db.prepare("SELECT action,metadata_json FROM audit_logs WHERE actor_user_id=? AND action='AI_ASSISTANCE_COMPLETED'").get(account.user.id);
    assert.equal(audit.action, 'AI_ASSISTANCE_COMPLETED');
    assert.equal(audit.metadata_json.includes(privatePrompt), false);
    assert.equal(audit.metadata_json.includes('The kitchen tap leaks while running.'), false);
  });
});
