BEGIN;

CREATE TABLE auth_security_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id uuid,
  family_id uuid,
  event_type varchar(64) NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_auth_security_events_user_time
  ON auth_security_events(user_id, created_at DESC);

CREATE INDEX idx_auth_security_events_family_time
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

CREATE TRIGGER trg_auth_security_events_append_only
BEFORE UPDATE OR DELETE ON auth_security_events
FOR EACH ROW EXECUTE FUNCTION useme_reject_auth_security_event_mutation();

COMMIT;
