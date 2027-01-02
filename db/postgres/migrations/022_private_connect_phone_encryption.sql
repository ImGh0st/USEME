BEGIN;

-- Verified phone numbers are encrypted at rest; the fingerprint is used for
-- uniqueness and rate-limiting. Existing unverified plaintext values remain
-- untouched until the account owner verifies/replaces them.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS phone_e164_encrypted bytea,
  ADD COLUMN IF NOT EXISTS phone_fingerprint char(64);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone_fingerprint_unique
  ON users(phone_fingerprint) WHERE phone_fingerprint IS NOT NULL;

ALTER TABLE phone_verification_challenges
  ALTER COLUMN phone_e164 DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS phone_e164_encrypted bytea,
  ADD COLUMN IF NOT EXISTS phone_fingerprint char(64);
CREATE INDEX IF NOT EXISTS idx_phone_challenges_fingerprint
  ON phone_verification_challenges(phone_fingerprint, created_at DESC)
  WHERE phone_fingerprint IS NOT NULL;

COMMIT;
