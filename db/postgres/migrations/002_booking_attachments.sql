-- Private booking evidence uploads. Object bytes live in private object storage;
-- this table stores metadata and opaque object keys only.
BEGIN;
CREATE TABLE IF NOT EXISTS booking_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  uploader_user_id uuid NOT NULL REFERENCES users(id),
  original_filename varchar(120) NOT NULL,
  storage_key varchar(180) NOT NULL UNIQUE,
  media_type text NOT NULL CHECK (media_type IN ('image/jpeg','image/png','image/webp','video/mp4','video/quicktime')),
  media_kind text NOT NULL CHECK (media_kind IN ('IMAGE','VIDEO')),
  file_size_bytes bigint NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 20971520),
  sha256_hex char(64) NOT NULL,
  caption varchar(240) NOT NULL DEFAULT '',
  share_with_providers boolean NOT NULL DEFAULT false,
  scan_status text NOT NULL DEFAULT 'BASIC_VALIDATED_UNSCANNED'
    CHECK (scan_status IN ('BASIC_VALIDATED_UNSCANNED','QUARANTINED','SCANNED_CLEAN','REJECTED')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_booking_attachments_booking ON booking_attachments(booking_id, created_at);
CREATE INDEX IF NOT EXISTS idx_booking_attachments_uploader ON booking_attachments(uploader_user_id, created_at DESC);

CREATE OR REPLACE FUNCTION enforce_booking_attachment_limits() RETURNS trigger AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.booking_id::text, 0));
  IF (SELECT count(*) FROM booking_attachments WHERE booking_id = NEW.booking_id) >= 6 THEN
    RAISE EXCEPTION 'BOOKING_ATTACHMENT_MAX_TOTAL';
  END IF;
  IF NEW.media_kind = 'IMAGE' AND (SELECT count(*) FROM booking_attachments WHERE booking_id = NEW.booking_id AND media_kind = 'IMAGE') >= 5 THEN
    RAISE EXCEPTION 'BOOKING_ATTACHMENT_MAX_IMAGES';
  END IF;
  IF NEW.media_kind = 'VIDEO' AND (SELECT count(*) FROM booking_attachments WHERE booking_id = NEW.booking_id AND media_kind = 'VIDEO') >= 1 THEN
    RAISE EXCEPTION 'BOOKING_ATTACHMENT_MAX_VIDEOS';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_booking_attachment_limits ON booking_attachments;
CREATE TRIGGER trg_booking_attachment_limits BEFORE INSERT ON booking_attachments
FOR EACH ROW EXECUTE FUNCTION enforce_booking_attachment_limits();
COMMIT;
