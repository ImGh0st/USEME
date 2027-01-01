-- Native mobile session lifecycle: short-lived access credentials and one-time refresh rotation.
-- Rotated token hashes are retained for the refresh-token family lifetime so reuse can revoke the device session.
CREATE TABLE IF NOT EXISTS native_refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  family_id uuid NOT NULL,
  token_hash bytea NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ROTATED','REVOKED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_native_refresh_family ON native_refresh_tokens(family_id, status);
CREATE INDEX IF NOT EXISTS idx_native_refresh_expiry ON native_refresh_tokens(expires_at);
COMMENT ON TABLE native_refresh_tokens IS 'Native device refresh-token rotation and reuse detection; only hashes are stored, with historical rotated hashes retained until expiry.';
