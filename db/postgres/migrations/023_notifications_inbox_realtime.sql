BEGIN;

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS read_at timestamptz,
  ADD COLUMN IF NOT EXISTS dedupe_key varchar(160),
  ADD COLUMN IF NOT EXISTS delivery_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_error varchar(500) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe_key
  ON notifications(dedupe_key);
CREATE INDEX IF NOT EXISTS idx_notifications_user_inbox
  ON notifications(user_id, scheduled_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON notifications(user_id, scheduled_at DESC)
  WHERE read_at IS NULL AND channel = 'IN_APP';
CREATE INDEX IF NOT EXISTS idx_notifications_pending_delivery
  ON notifications(scheduled_at, id)
  WHERE status = 'QUEUED' AND channel <> 'IN_APP';

COMMIT;
