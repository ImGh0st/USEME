BEGIN;

-- Additive correction: Prisma records video duration, so make that field
-- available on databases that already applied the original attachment table.
ALTER TABLE booking_attachments
  ADD COLUMN IF NOT EXISTS duration_seconds integer;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'booking_attachments_duration_seconds_check') THEN
    ALTER TABLE booking_attachments
      ADD CONSTRAINT booking_attachments_duration_seconds_check
      CHECK (duration_seconds IS NULL OR duration_seconds BETWEEN 1 AND 45);
  END IF;
END $$;

COMMIT;
