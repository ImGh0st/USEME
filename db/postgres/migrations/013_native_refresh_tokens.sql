BEGIN;

CREATE TABLE native_refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES user_sessions(id) ON DELETE CASCADE,
  family_id uuid NOT NULL,
  token_hash bytea NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'ROTATED', 'REVOKED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz,
  revoked_at timestamptz,
  CHECK (octet_length(token_hash) = 32),
  CHECK (expires_at > created_at)
);

CREATE INDEX idx_native_refresh_family_status
  ON native_refresh_tokens(family_id, status);

CREATE INDEX idx_native_refresh_user_expiry
  ON native_refresh_tokens(user_id, expires_at);

CREATE INDEX idx_native_refresh_live_session
  ON native_refresh_tokens(session_id, expires_at)
  WHERE status = 'ACTIVE' AND revoked_at IS NULL;

COMMIT;
