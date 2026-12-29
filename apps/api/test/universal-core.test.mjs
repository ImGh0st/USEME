import test from 'node:test';
import assert from 'node:assert/strict';

import {
  classifyNeed,
  createNeed
} from '../src/modules/universal-needs/service.mjs';

import {
  createMasterCase,
  addAssignment,
  transitionCase
} from '../src/modules/middlemanship/service.mjs';

import {
  createLanguageProfile,
  preserveTranslation
} from '../src/modules/language/service.mjs';

import {
  createMarketProfile,
  canActivateMarket,
  activateMarket
} from '../src/modules/global-markets/service.mjs';

import {
  authorizeAIAction
} from '../src/platform/ai-policy.mjs';

test('Need classification preserves original description', () => {
  const result = classifyNeed({
    description: 'I need an electrician'
  });

  assert.equal(result.category, 'HOME_SERVICES');
  assert.equal(result.originalDescription, 'I need an electrician');
});

test('Need creation requires valid description', () => {
  assert.throws(() => createNeed({ description: '' }));
});

test('Master case requires customer and need', () => {
  assert.throws(() => createMasterCase({}));
});

test('Master case supports independent provider assignments', () => {
  const master = createMasterCase({
    customerId: 'customer-1',
    needId: 'need-1'
  });

  const updated = addAssignment(master, {
    serviceCategory: 'PACKING',
    providerId: 'provider-1'
  });

  assert.equal(updated.assignments.length, 1);
  assert.equal(master.assignments.length, 0);
});

test('Master case enforces state transitions', () => {
  const master = createMasterCase({
    customerId: 'customer-1',
    needId: 'need-1'
  });

  assert.throws(() => transitionCase(master, 'SETTLED'));

  const matching = transitionCase(master, 'MATCHING');
  assert.equal(matching.status, 'MATCHING');
});

test('Language profile canonicalizes supported locale tags', () => {
  const profile = createLanguageProfile({
    display: 'en-us',
    speaking: 'te-IN'
  });

  assert.equal(profile.display, 'en-US');
  assert.equal(profile.speaking, 'te-IN');
});

test('High-stakes translation requires human confirmation', () => {
  const result = preserveTranslation('Original', 'Translated', {
    sourceLanguage: 'te',
    targetLanguage: 'hi',
    confidence: 0.99,
    highStakes: true
  });

  assert.equal(result.requiresHumanConfirmation, true);
  assert.equal(result.original, 'Original');
});

test('Market activation requires all approvals', () => {
  const market = createMarketProfile({
    countryCode: 'IN',
    currency: 'INR'
  });

  assert.equal(canActivateMarket(market), false);
  assert.throws(() => activateMarket(market));
});

test('Fully approved market can activate', () => {
  const market = createMarketProfile({
    countryCode: 'IN',
    currency: 'INR',
    legalEntityApproved: true,
    privacyApproved: true,
    paymentsApproved: true,
    taxApproved: true,
    providerRulesApproved: true
  });

  assert.equal(activateMarket(market).status, 'ACTIVE');
});

test('AI cannot autonomously execute protected financial actions', () => {
  const result = authorizeAIAction({
    authorityLevel: 4,
    action: 'PAYOUT'
  });

  assert.equal(result.allowed, false);
  assert.equal(result.requiresHumanApproval, true);
});
