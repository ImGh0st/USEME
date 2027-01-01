import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryRateLimiter } from './rate-limiter.mjs';

test('rate limiter enforces limits and resets a bucket after its fixed window', () => {
  let clock = 1_000;
  const limiter = createMemoryRateLimiter({ maxBuckets: 3, now: () => clock });
  assert.equal(limiter.consume('login:client-a', 2, 1000), true);
  assert.equal(limiter.consume('login:client-a', 2, 1000), true);
  assert.equal(limiter.consume('login:client-a', 2, 1000), false);
  clock = 2_000;
  assert.equal(limiter.consume('login:client-a', 2, 1000), true);
  assert.equal(limiter.size(), 1);
});

test('rate limiter prunes expired keys and fails closed at its configured memory cap', () => {
  let clock = 10_000;
  const limiter = createMemoryRateLimiter({ maxBuckets: 2, now: () => clock });
  assert.equal(limiter.consume('ip:a', 5, 100), true);
  assert.equal(limiter.consume('ip:b', 5, 100), true);
  assert.equal(limiter.consume('ip:c', 5, 100), false, 'new identities are denied when the bucket store is full');
  assert.equal(limiter.size(), 2);
  clock += 100;
  assert.equal(limiter.consume('ip:c', 5, 100), true, 'expired buckets are pruned before new identities are admitted');
  assert.equal(limiter.size(), 1);
});

test('rate limiter validates input and does not allocate empty keys', () => {
  const limiter = createMemoryRateLimiter({ maxBuckets: 2 });
  assert.throws(() => limiter.consume('', 1, 1000), /non-empty rate-limit key/i);
  assert.throws(() => limiter.consume('x', 0, 1000), /limit must be/i);
  assert.throws(() => limiter.consume('x', 1, 0), /windowMs must be/i);
  assert.equal(limiter.size(), 0);
  assert.throws(() => createMemoryRateLimiter({ maxBuckets: 0 }), /maxBuckets must be/i);
});
