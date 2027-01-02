import test from 'node:test';
import assert from 'node:assert/strict';
import { AiAssistantService } from '../dist/ai/ai.service.js';

const USER_ID = '2b6d0f65-18f2-46a8-8e7c-98c7ce2e78aa';
const savedEnv = { ...process.env };
const savedFetch = globalThis.fetch;

function configureAi({ key = 'test-provider-key', model = 'supported-test-model' } = {}) {
  process.env.AI_PROVIDER_API_KEY = key;
  process.env.AI_MODEL = model;
  process.env.AI_ENDPOINT = 'https://api.openai.com/v1/responses';
  process.env.AI_REQUEST_TIMEOUT_MS = '10000';
}

function restore() {
  for (const key of ['AI_PROVIDER_API_KEY','AI_MODEL','AI_ENDPOINT','AI_REQUEST_TIMEOUT_MS']) {
    delete process.env[key];
  }
  Object.assign(process.env, savedEnv);
  globalThis.fetch = savedFetch;
}

function fakeDependencies() {
  const consentEvents = [];
  const auditEvents = [];
  const rateKeys = [];
  const prisma = {
    privacyConsentEvent: {
      create: async ({ data }) => { consentEvents.push(data); return data; }
    },
    universalAuditEvent: {
      create: async ({ data }) => { auditEvents.push(data); return data; }
    }
  };
  const redis = {
    incrementWindow: async (key, ttl) => {
      rateKeys.push({ key, ttl });
      return 1;
    }
  };
  return { prisma, redis, consentEvents, auditEvents, rateKeys };
}

test('AI capabilities remain unconfigured without server credentials', () => {
  restore();
  const deps = fakeDependencies();
  const service = new AiAssistantService(deps.prisma, deps.redis);
  assert.equal(service.capabilities().configured, false);
  assert.equal(service.capabilities().storesPromptOrResponseInUSEME, false);
});

test('AI assist refuses to call a provider until a key and model are configured', async () => {
  restore();
  const deps = fakeDependencies();
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; throw new Error('must not call'); };
  const service = new AiAssistantService(deps.prisma, deps.redis);
  await assert.rejects(
    service.assist(USER_ID, { task: 'ACCESSIBLE_REWRITE', text: 'Please help.', aiProcessingConsent: true }),
    (error) => error.getStatus?.() === 503
  );
  assert.equal(calls, 0);
  assert.equal(deps.consentEvents.length, 0);
});

test('AI assist rejects protected decisions and sensitive input', async () => {
  configureAi();
  const deps = fakeDependencies();
  const service = new AiAssistantService(deps.prisma, deps.redis);
  await assert.rejects(
    service.assist(USER_ID, { task: 'PAYMENT_DECISION', text: 'Should this refund be paid?', aiProcessingConsent: true }),
    (error) => error.getStatus?.() === 403
  );
  await assert.rejects(
    service.assist(USER_ID, { task: 'ACCESSIBLE_REWRITE', text: 'Contact user@example.com for help.', aiProcessingConsent: true }),
    (error) => error.getStatus?.() === 400
  );
  restore();
});

test('AI assist requires per-request consent and validates target language', async () => {
  configureAi();
  const deps = fakeDependencies();
  const service = new AiAssistantService(deps.prisma, deps.redis);
  await assert.rejects(
    service.assist(USER_ID, { task: 'ACCESSIBLE_REWRITE', text: 'Please make this clearer.', aiProcessingConsent: false }),
    (error) => error.getStatus?.() === 400
  );
  await assert.rejects(
    service.assist(USER_ID, { task: 'TRANSLATE', text: 'Hello', targetLanguage: 'not_a_language_tag', aiProcessingConsent: true }),
    (error) => error.getStatus?.() === 400
  );
  restore();
});

test('AI provider request disables provider-side storage and records consent/audit metadata only', async () => {
  configureAi();
  const deps = fakeDependencies();
  let requestBody;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    requestBody = JSON.parse(options.body);
    assert.equal(options.redirect, 'error');
    return {
      ok: true,
      status: 200,
      json: async () => ({
        id: 'resp-smoke-1',
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'A clear service request draft.' }] }]
      })
    };
  };
  const service = new AiAssistantService(deps.prisma, deps.redis);
  const result = await service.assist(USER_ID, {
    task: 'SERVICE_REQUEST_DRAFT',
    text: 'My kitchen tap is leaking.',
    aiProcessingConsent: true
  });
  assert.equal(requestBody.store, false);
  assert.equal(result.outputText, 'A clear service request draft.');
  assert.equal(result.requiresHumanReview, true);
  assert.equal(result.storedByUSEME, false);
  assert.equal(deps.consentEvents.length, 1);
  assert.equal(deps.consentEvents[0].purposeCode, 'AI_ASSISTANCE');
  assert.equal(deps.auditEvents.length, 1);
  assert.equal(deps.auditEvents[0].eventJson.outputLength, result.outputText.length);
  assert.equal(JSON.stringify(deps.auditEvents).includes('My kitchen tap is leaking.'), false);
  assert.equal(deps.rateKeys[0].ttl, 600);
  restore();
});

test('AI provider errors are converted to safe API errors', async () => {
  configureAi();
  const deps = fakeDependencies();
  globalThis.fetch = async () => ({ ok: false, status: 429 });
  const service = new AiAssistantService(deps.prisma, deps.redis);
  await assert.rejects(
    service.assist(USER_ID, { task: 'ACCESSIBLE_REWRITE', text: 'Please simplify.', aiProcessingConsent: true }),
    (error) => error.getStatus?.() === 429
  );
  restore();
});
