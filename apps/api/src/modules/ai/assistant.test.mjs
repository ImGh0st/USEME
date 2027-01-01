import test from 'node:test';
import assert from 'node:assert/strict';
import { AIServiceError, createAIService } from './assistant.mjs';

const successfulResponse = (text) => new Response(JSON.stringify({
  id: 'resp_test_01',
  output: [{ type: 'message', content: [{ type: 'output_text', text }] }]
}), { status: 200, headers: { 'content-type': 'application/json' } });

test('AI stays disabled without server-side credentials and sends no request', async () => {
  let calls = 0;
  const service = createAIService({}, async () => { calls += 1; return successfulResponse('should not run'); });
  assert.equal(service.capabilities().configured, false);
  await assert.rejects(service.assist({
    task: 'SERVICE_REQUEST_DRAFT',
    text: 'Tap leaking',
    consent: true
  }), (error) => error instanceof AIServiceError && error.status === 503);
  assert.equal(calls, 0);
});

test('AI requires explicit consent, limits tasks and blocks protected decisions', async () => {
  const service = createAIService({ aiProviderApiKey: 'test-secret', aiModel: 'mock-model' }, async () => successfulResponse('draft'));
  await assert.rejects(service.assist({ task: 'SERVICE_REQUEST_DRAFT', text: 'Leaking tap' }), (error) => error.status === 400);
  await assert.rejects(service.assist({ task: 'PAYMENT_DECISION', text: 'Should this refund be granted?', consent: true }), (error) => error.status === 403);
  await assert.rejects(service.assist({ task: 'UNLISTED_TASK', text: 'Hello', consent: true }), (error) => error.status === 400);
});

test('AI rejects obvious identity, payment and email data before contacting the provider', async () => {
  let calls = 0;
  const service = createAIService({ aiProviderApiKey: 'test-secret', aiModel: 'mock-model' }, async () => {
    calls += 1;
    return successfulResponse('should not be called');
  });
  const sensitiveInputs = [
    'My Aadhaar number is 1234 5678 9012',
    'PAN card is ABCDE1234F',
    'The CVV is 829',
    'Email me at person@example.com'
  ];
  for (const text of sensitiveInputs) {
    await assert.rejects(service.assist({
      task: 'SERVICE_REQUEST_DRAFT',
      text,
      consent: true
    }), (error) => error instanceof AIServiceError && error.status === 400);
  }
  assert.equal(calls, 0);
});

test('AI calls Responses API with bounded instructions, store=false and human review metadata', async () => {
  let request;
  const service = createAIService({
    aiProviderApiKey: 'server-only-secret',
    aiModel: 'mock-model',
    aiTimeoutMs: 5000
  }, async (url, options) => {
    request = { url, options, body: JSON.parse(options.body) };
    return successfulResponse('The kitchen tap leaks when it is turned on.');
  });

  const result = await service.assist({
    task: 'SERVICE_REQUEST_DRAFT',
    text: 'Tap leaking when on',
    consent: true
  });

  assert.equal(request.url, 'https://api.openai.com/v1/responses');
  assert.equal(request.options.headers.Authorization, 'Bearer server-only-secret');
  assert.equal(request.options.redirect, 'error');
  assert.equal(request.body.store, false);
  assert.equal(request.body.model, 'mock-model');
  assert.match(request.body.instructions, /do not diagnose|uncertain/i);
  assert.equal(result.outputText, 'The kitchen tap leaks when it is turned on.');
  assert.equal(result.requiresHumanReview, true);
  assert.equal(result.storedByUSEME, false);
});

test('translation requires a valid target language and returns canonical language metadata', async () => {
  const service = createAIService({ aiProviderApiKey: 'test-secret', aiModel: 'mock-model' }, async () => successfulResponse('నమస్కారం'));
  await assert.rejects(service.assist({
    task: 'TRANSLATE',
    text: 'Hello',
    consent: true,
    targetLanguage: 'invalid language'
  }), (error) => error.status === 400);

  const result = await service.assist({
    task: 'TRANSLATE',
    text: 'Hello',
    consent: true,
    targetLanguage: 'TE-in'
  });
  assert.equal(result.targetLanguage, 'te-IN');
  assert.equal(result.outputText, 'నమస్కారం');
  assert.equal(result.requiresHumanReview, true);
});

test('AI provider failures are mapped to safe service errors', async () => {
  const throttled = createAIService({ aiProviderApiKey: 'test-secret', aiModel: 'mock-model' }, async () => new Response('', { status: 429 }));
  await assert.rejects(throttled.assist({
    task: 'NEED_CLARIFICATION', text: 'Need a repair', consent: true
  }), (error) => error.status === 429);

  const unavailable = createAIService({ aiProviderApiKey: 'test-secret', aiModel: 'mock-model' }, async () => { throw new Error('network down'); });
  await assert.rejects(unavailable.assist({
    task: 'NEED_CLARIFICATION', text: 'Need a repair', consent: true
  }), (error) => error.status === 502);
});


test('AI refuses to call a provider without an explicit model configuration', async () => {
  let calls = 0;
  const service = createAIService({ aiProviderApiKey: 'server-only-test-key' }, async () => { calls += 1; return successfulResponse('not sent'); });
  await assert.rejects(service.assist({ task: 'SERVICE_REQUEST_DRAFT', text: 'Tap is leaking', consent: true }),
    (error) => error instanceof AIServiceError && error.status === 503 && /model configured/i.test(error.message));
  assert.equal(calls, 0);
});
