-- A single universal need must map to at most one middlemanship case.
-- This makes retries/idempotent submissions safe across concurrent requests.
BEGIN;
CREATE UNIQUE INDEX IF NOT EXISTS uq_middlemanship_cases_need_id
  ON middlemanship_cases(need_id);
COMMIT;
