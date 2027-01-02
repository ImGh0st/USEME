import test from 'node:test';
import assert from 'node:assert/strict';
import { openSensitiveText, sealSensitiveText } from '../dist/security/sensitive-encryption.js';

const original = process.env.SENSITIVE_DATA_KEY;
function restore() {
  if (original === undefined) delete process.env.SENSITIVE_DATA_KEY;
  else process.env.SENSITIVE_DATA_KEY = original;
}

test('sensitive encryption round-trips without storing plaintext', () => {
  process.env.SENSITIVE_DATA_KEY = 'ci-only-strong-test-encryption-key-2027';
  try {
    const plaintext = 'Private support narrative: customer address and incident detail.';
    const sealed = sealSensitiveText(plaintext);
    assert.match(sealed, /^enc:v1:/);
    assert.equal(sealed.includes(plaintext), false);
    assert.equal(openSensitiveText(sealed), plaintext);
  } finally { restore(); }
});

test('sensitive encryption rejects published example keys even outside production config', () => {
  process.env.SENSITIVE_DATA_KEY = 'CHANGE_ME_TO_A_RANDOM_SECRET_AT_LEAST_32_BYTES';
  assert.throws(() => sealSensitiveText('private payload'), /randomly generated SENSITIVE_DATA_KEY/);
});

test('sensitive encryption fails closed without a sufficiently long key', () => {
  delete process.env.SENSITIVE_DATA_KEY;
  try {
    assert.throws(
      () => sealSensitiveText('must never be stored in plaintext'),
      (error) => error.getStatus?.() === 503
    );
  } finally { restore(); }
});

test('sensitive decryption rejects tampered and unencrypted values', () => {
  process.env.SENSITIVE_DATA_KEY = 'ci-only-strong-test-encryption-key-2027';
  try {
    const sealed = sealSensitiveText('private record');
    const parts = sealed.split(':');
    parts[4] = Buffer.from('tampered').toString('base64url');
    assert.throws(() => openSensitiveText(parts.join(':')));
    assert.throws(() => openSensitiveText('legacy plaintext must not silently decrypt'));
  } finally { restore(); }
});
