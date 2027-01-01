export function createMemoryRateLimiter({ maxBuckets = 50_000, now = Date.now } = {}) {
  if (!Number.isSafeInteger(maxBuckets) || maxBuckets < 1 || maxBuckets > 1_000_000) {
    throw new TypeError('maxBuckets must be a positive safe integer no greater than 1,000,000.');
  }
  if (typeof now !== 'function') throw new TypeError('now must be a function.');
  const buckets = new Map();

  function consume(keyInput, limit, windowMs) {
    const key = String(keyInput ?? '');
    if (!key || key.length > 256) throw new TypeError('A non-empty rate-limit key of at most 256 characters is required.');
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1_000_000) throw new TypeError('limit must be a positive safe integer.');
    if (!Number.isSafeInteger(windowMs) || windowMs < 1 || windowMs > 86_400_000) throw new TypeError('windowMs must be between 1 ms and 24 hours.');

    const timestamp = now();
    if (!Number.isFinite(timestamp)) throw new TypeError('The rate-limit clock must return a finite timestamp.');
    let bucket = buckets.get(key);

    if (!bucket || timestamp >= bucket.resetAt) {
      if (!bucket && buckets.size >= maxBuckets) {
        for (const [candidateKey, candidate] of buckets) {
          if (timestamp >= candidate.resetAt) buckets.delete(candidateKey);
          if (buckets.size < maxBuckets) break;
        }
      }
      if (!bucket && buckets.size >= maxBuckets) return false;
      bucket = { count: 0, resetAt: timestamp + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    return bucket.count <= limit;
  }

  return Object.freeze({
    consume,
    size: () => buckets.size,
    maxBuckets
  });
}
