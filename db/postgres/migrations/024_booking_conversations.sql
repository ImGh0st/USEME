BEGIN;

CREATE TABLE IF NOT EXISTS booking_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
  last_message_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS booking_conversation_members (
  conversation_id uuid NOT NULL REFERENCES booking_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_at timestamptz,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS conversation_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES booking_conversations(id) ON DELETE CASCADE,
  sender_user_id uuid NOT NULL REFERENCES users(id),
  body_encrypted text NOT NULL,
  dedupe_key varchar(160),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT conversation_messages_dedupe_unique UNIQUE (conversation_id, dedupe_key)
);

CREATE INDEX IF NOT EXISTS idx_conversation_messages_timeline
  ON conversation_messages(conversation_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_booking_conversation_members_unread
  ON booking_conversation_members(conversation_id, user_id, last_read_at);

COMMIT;
