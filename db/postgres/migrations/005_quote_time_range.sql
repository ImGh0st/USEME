-- Worker-provided repair-duration range; legacy estimated_minutes remains compatible.
BEGIN;
ALTER TABLE booking_offers ADD COLUMN IF NOT EXISTS estimated_min_minutes integer
  CHECK (estimated_min_minutes IS NULL OR estimated_min_minutes BETWEEN 1 AND 10080);
ALTER TABLE booking_offers ADD COLUMN IF NOT EXISTS estimated_max_minutes integer
  CHECK (estimated_max_minutes IS NULL OR estimated_max_minutes BETWEEN 1 AND 10080);
COMMIT;
