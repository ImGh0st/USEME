BEGIN;

ALTER TABLE native_refresh_tokens
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_native_refresh_session'
      AND conrelid = 'public.native_refresh_tokens'::regclass
  ) THEN
    ALTER TABLE native_refresh_tokens
      ADD CONSTRAINT fk_native_refresh_session
      FOREIGN KEY (session_id) REFERENCES user_sessions(id) ON DELETE CASCADE;
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_native_refresh_session_expiry
  ON native_refresh_tokens(session_id, expires_at);

CREATE INDEX IF NOT EXISTS idx_native_refresh_live_session
  ON native_refresh_tokens(session_id, expires_at)
  WHERE status = 'ACTIVE' AND revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS auth_security_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL, -- pseudonymous UUID only; no FK so account erasure cannot mutate this append-only record
  session_id uuid,
  family_id uuid,
  event_type varchar(64) NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_security_events_user_time
  ON auth_security_events(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_auth_security_events_family_time
  ON auth_security_events(family_id, created_at DESC)
  WHERE family_id IS NOT NULL;

CREATE OR REPLACE FUNCTION useme_reject_auth_security_event_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'auth_security_events is append-only';
END;
$$;

DROP TRIGGER IF EXISTS trg_auth_security_events_append_only ON auth_security_events;
CREATE TRIGGER trg_auth_security_events_append_only
BEFORE UPDATE OR DELETE ON auth_security_events
FOR EACH ROW EXECUTE FUNCTION useme_reject_auth_security_event_mutation();

COMMIT;
