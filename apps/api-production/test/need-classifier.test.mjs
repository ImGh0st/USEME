import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyNeed } from '../dist/needs/need-classifier.js';

test('need classification provides deterministic hints and keeps human review required', () => {
  const result = classifyNeed('I need an electrician to repair wiring in my home.');
  assert.equal(result.category, 'HOME_SERVICES');
  assert.deepEqual(result.matchedCategories, ['HOME_SERVICES']);
  assert.equal(result.requiresClarification, false);
  assert.equal(result.requiresHumanReview, true);
  assert.equal(result.classificationMethod, 'RULE_BASED');
});

test('multi-domain needs are marked for clarification rather than auto-routed', () => {
  const result = classifyNeed('I need a doctor and a driver and a supplier.');
  assert.equal(result.category, 'MULTI_CATEGORY');
  assert.deepEqual(result.matchedCategories, ['TRANSPORT', 'HEALTHCARE', 'PROCUREMENT']);
  assert.equal(result.requiresClarification, true);
  assert.equal(result.requiresHumanReview, true);
});

test('unclassified needs remain general and require human review', () => {
  const result = classifyNeed('I need help with something unusual.');
  assert.equal(result.category, 'GENERAL');
  assert.deepEqual(result.matchedCategories, []);
  assert.equal(result.requiresClarification, true);
});

test('invalid descriptions are rejected', () => {
  assert.throws(() => classifyNeed('  '), /valid need description/);
  assert.throws(() => classifyNeed('x'.repeat(10_001)), /valid need description/);
});
