-- Booking-scoped call masking. Personal phone numbers are deliberately not stored in call tables.
BEGIN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified_at timestamptz;
ALTER TABLE booking_attachments ADD COLUMN IF NOT EXISTS duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds BETWEEN 1 AND 45);
CREATE TABLE IF NOT EXISTS booking_call_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  initiator_user_id uuid NOT NULL REFERENCES users(id),
  recipient_user_id uuid NOT NULL REFERENCES users(id),
  provider varchar(40) NOT NULL,
  provider_reference varchar(200),
  status text NOT NULL CHECK (status IN ('REQUESTED','INITIATED','RINGING','CONNECTED','COMPLETED','FAILED','CANCELLED','EXPIRED')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  connected_at timestamptz,
  ended_at timestamptz,
  CHECK (initiator_user_id <> recipient_user_id)
);
CREATE INDEX IF NOT EXISTS idx_booking_calls_booking ON booking_call_sessions(booking_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_booking_calls_expiry ON booking_call_sessions(status, expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_booking_calls_provider_reference ON booking_call_sessions(provider, provider_reference) WHERE provider_reference IS NOT NULL;
DROP INDEX IF EXISTS idx_booking_calls_one_live_pair;
CREATE UNIQUE INDEX idx_booking_calls_one_live_pair ON booking_call_sessions(booking_id, LEAST(initiator_user_id, recipient_user_id), GREATEST(initiator_user_id, recipient_user_id))
  WHERE status IN ('REQUESTED','INITIATED','RINGING','CONNECTED');
CREATE TABLE IF NOT EXISTS phone_verification_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  phone_e164 varchar(16) NOT NULL,
  provider varchar(40) NOT NULL,
  provider_reference varchar(200) NOT NULL,
  status text NOT NULL CHECK (status IN ('PENDING','VERIFIED','FAILED','EXPIRED')),
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_phone_challenges_user ON phone_verification_challenges(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_phone_challenges_number ON phone_verification_challenges(phone_e164, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_phone_challenges_expiry ON phone_verification_challenges(status, expires_at);
CREATE TABLE IF NOT EXISTS booking_call_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  call_session_id uuid NOT NULL REFERENCES booking_call_sessions(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES users(id),
  event_type text NOT NULL,
  provider_event_id varchar(120) UNIQUE,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_booking_call_events_session ON booking_call_events(call_session_id, created_at);
COMMIT;
