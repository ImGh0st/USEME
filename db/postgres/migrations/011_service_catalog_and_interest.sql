BEGIN;
ALTER TABLE service_categories
  ADD COLUMN IF NOT EXISTS launch_status text NOT NULL DEFAULT 'AVAILABLE',
  ADD COLUMN IF NOT EXISTS eligibility_note text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS search_keywords text NOT NULL DEFAULT '';
DO $$ BEGIN
  ALTER TABLE service_categories ADD CONSTRAINT service_categories_launch_status_check
    CHECK (launch_status IN ('AVAILABLE','VERIFICATION_REQUIRED','LICENSE_REQUIRED','PARTNER_REQUIRED','REGION_REVIEW_REQUIRED','CATEGORY','DISABLED'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE TABLE IF NOT EXISTS category_interest_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES service_categories(id) ON DELETE CASCADE,
  note varchar(500) NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CONTACTED','RESOLVED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, category_id)
);
CREATE INDEX IF NOT EXISTS idx_category_interest_status ON category_interest_requests(status, created_at DESC);
COMMIT;
