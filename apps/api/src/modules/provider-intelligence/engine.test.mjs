import test from 'node:test';
import assert from 'node:assert/strict';

import {
  scoreProvider,
  rankProviders,
  explainMatch,
} from './engine.mjs';

const need = {
  category: 'HOME_SERVICES',
  matchedCategories: ['HOME_SERVICES'],
  location: { latitude: 16.5062, longitude: 80.6480 },
  maxDistanceKm: 50,
};

const provider = {
  id: 'provider-1',
  status: 'ACTIVE',
  verified: true,
  available: true,
  categories: ['HOME_SERVICES'],
  location: { latitude: 16.51, longitude: 80.65 },
  rating: 4.5,
  responseRate: 90,
};

test('verified eligible provider receives a match score', () => {
  const result = scoreProvider(provider, need);
  assert.equal(result.eligible, true);
  assert.ok(result.score > 0);
});

test('unverified provider is rejected', () => {
  const result = scoreProvider({ ...provider, verified: false }, need);
  assert.equal(result.eligible, false);
  assert.ok(result.reasons.includes('IDENTITY_OR_BUSINESS_NOT_VERIFIED'));
});

test('suspended provider is rejected', () => {
  const result = scoreProvider({ ...provider, suspended: true }, need);
  assert.equal(result.eligible, false);
});

test('wrong category is rejected', () => {
  const result = scoreProvider({
    ...provider,
    categories: ['TRANSPORT'],
  }, need);
  assert.equal(result.eligible, false);
});

test('unavailable provider is rejected', () => {
  const result = scoreProvider({ ...provider, available: false }, need);
  assert.equal(result.eligible, false);
});

test('unverified required qualification is rejected', () => {
  const result = scoreProvider({
    ...provider,
    qualified: false,
  }, { ...need, requiresQualification: true });
  assert.equal(result.eligible, false);
});

test('unverified required license is rejected', () => {
  const result = scoreProvider({
    ...provider,
    licenseVerified: false,
  }, { ...need, requiresLicense: true });
  assert.equal(result.eligible, false);
});

test('provider outside service distance is rejected', () => {
  const result = scoreProvider({
    ...provider,
    location: { latitude: 20, longitude: 80 },
  }, need);
  assert.equal(result.eligible, false);
});

test('ranking is descending and removes duplicate providers', () => {
  const results = rankProviders([
    provider,
    { ...provider, id: 'provider-2', rating: 2 },
    provider,
  ], need);

  assert.equal(results.length, 2);
  assert.ok(results[0].score >= results[1].score);
});

test('invalid weights are rejected', () => {
  assert.throws(
    () => scoreProvider(provider, need, { weights: { category: -100, verification: 0, availability: 0, location: 0, quality: 0, responsiveness: 0 } }),
    /positive total/
  );
});

test('match explanation is safe and structured', () => {
  const result = explainMatch(scoreProvider(provider, need));
  assert.equal(result.providerId, provider.id);
  assert.equal(result.eligible, true);
  assert.ok(Array.isArray(result.reasons));
});
