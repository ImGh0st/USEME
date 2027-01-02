import test from 'node:test';
import assert from 'node:assert/strict';
import { RateLimitGuard } from '../dist/common/http/rate-limit.guard.js';

function createContext(request) {
  return {
    switchToHttp: () => ({
      getRequest: () => request
    })
  };
}

test('Google Routes calculation has a strict per-actor billing-abuse limit', async () => {
  const buckets = new Map();
  const redis = {
    incrementWindow: async (key, seconds) => {
      assert.equal(seconds, 60);
      const count = (buckets.get(key) ?? 0) + 1;
      buckets.set(key, count);
      return count;
    }
  };
  const guard = new RateLimitGuard(redis);
  const context = createContext({
    method: 'POST',
    originalUrl: '/api/maps/routes/compute',
    path: '/api/maps/routes/compute',
    ip: '192.0.2.10',
    authenticatedUser: { userId: 'customer-1' },
    socket: { remoteAddress: '192.0.2.10' }
  });

  for (let index = 0; index < 15; index += 1) {
    assert.equal(await guard.canActivate(context), true);
  }
  await assert.rejects(
    guard.canActivate(context),
    (error) => error.getStatus() === 429
  );
});

test('ordinary API requests retain the standard rate limit rather than the maps billing limit', async () => {
  const buckets = new Map();
  const redis = {
    incrementWindow: async (key) => {
      const count = (buckets.get(key) ?? 0) + 1;
      buckets.set(key, count);
      return count;
    }
  };
  const guard = new RateLimitGuard(redis);
  const context = createContext({
    method: 'POST',
    originalUrl: '/api/bookings',
    path: '/api/bookings',
    ip: '192.0.2.11',
    authenticatedUser: { userId: 'customer-2' },
    socket: { remoteAddress: '192.0.2.11' }
  });

  for (let index = 0; index < 16; index += 1) {
    assert.equal(await guard.canActivate(context), true);
  }
});
