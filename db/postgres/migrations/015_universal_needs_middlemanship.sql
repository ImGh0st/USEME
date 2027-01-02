-- Universal Needs and Middlemanship persistence.
-- These records coordinate providers; they do not make USEME a contracting
-- principal. Non-facilitator contracting models require explicit verified
-- partner authority in the application service.

BEGIN;

CREATE TABLE IF NOT EXISTS universal_needs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference varchar(32) NOT NULL UNIQUE,
  customer_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 10000),
  category varchar(80) NOT NULL DEFAULT 'GENERAL',
  matched_categories jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(matched_categories) = 'array'),
  location_json jsonb,
  budget_minor bigint CHECK (budget_minor IS NULL OR budget_minor >= 0),
  currency char(3),
  urgency varchar(16) NOT NULL DEFAULT 'NORMAL'
    CHECK (urgency IN ('LOW','NORMAL','HIGH','URGENT','EMERGENCY')),
  status varchar(32) NOT NULL DEFAULT 'REQUESTED'
    CHECK (status IN ('DRAFT','REQUESTED','CLARIFICATION_REQUIRED','MATCHING','QUOTED','ACCEPTED','IN_PROGRESS','COMPLETED','CANCELLED','DISPUTED','ON_HOLD')),
  original_language varchar(64),
  classification_method varchar(32) NOT NULL DEFAULT 'RULE_BASED',
  requires_clarification boolean NOT NULL DEFAULT false,
  requires_human_review boolean NOT NULL DEFAULT true,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata_json) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT universal_needs_budget_currency_pair CHECK (
    budget_minor IS NULL OR currency IS NOT NULL
  ),
  CONSTRAINT universal_needs_currency_code CHECK (
    currency IS NULL OR currency ~ '^[A-Z]{3}$'
  ),
  CONSTRAINT universal_needs_owner_unique UNIQUE (id, customer_id)
);

CREATE INDEX IF NOT EXISTS idx_universal_needs_customer_created
  ON universal_needs(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_universal_needs_status_created
  ON universal_needs(status, created_at DESC);

CREATE TABLE IF NOT EXISTS middlemanship_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_number varchar(32) NOT NULL UNIQUE,
  need_id uuid NOT NULL,
  customer_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status varchar(32) NOT NULL DEFAULT 'REQUESTED'
    CHECK (status IN ('DRAFT','REQUESTED','MATCHING','QUOTED','ACCEPTED','CONFIRMED','IN_PROGRESS','COMPLETED','SETTLED','CANCELLED','EXPIRED','DISPUTED','REFUND_PENDING','REFUNDED','FAILED','ON_HOLD')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT middlemanship_case_need_owner_fk
    FOREIGN KEY (need_id, customer_id)
    REFERENCES universal_needs(id, customer_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_middlemanship_cases_customer_created
  ON middlemanship_cases(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_middlemanship_cases_status_updated
  ON middlemanship_cases(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS provider_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES middlemanship_cases(id) ON DELETE CASCADE,
  service_category varchar(120) NOT NULL,
  provider_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  contracting_model varchar(24) NOT NULL DEFAULT 'FACILITATOR'
    CHECK (contracting_model IN ('FACILITATOR','AUTHORIZED_AGENT','RESELLER_OPERATOR')),
  status varchar(24) NOT NULL DEFAULT 'PROPOSED'
    CHECK (status IN ('PROPOSED','ACCEPTED','DECLINED','ACTIVE','COMPLETED','CANCELLED')),
  quote_minor bigint CHECK (quote_minor IS NULL OR quote_minor >= 0),
  currency char(3),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT provider_assignment_quote_currency_pair CHECK (
    quote_minor IS NULL OR currency IS NOT NULL
  ),
  CONSTRAINT provider_assignment_currency_code CHECK (
    currency IS NULL OR currency ~ '^[A-Z]{3}$'
  )
);

CREATE INDEX IF NOT EXISTS idx_provider_assignments_case_created
  ON provider_assignments(case_id, created_at);
CREATE INDEX IF NOT EXISTS idx_provider_assignments_provider_status
  ON provider_assignments(provider_id, status);

CREATE TABLE IF NOT EXISTS universal_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aggregate_type varchar(32) NOT NULL,
  aggregate_id uuid NOT NULL,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  event_type varchar(48) NOT NULL,
  event_json jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(event_json) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_universal_audit_aggregate_created
  ON universal_audit_events(aggregate_type, aggregate_id, created_at);

CREATE OR REPLACE FUNCTION useme_reject_universal_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Universal audit events are append-only'
    USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS trg_universal_audit_events_immutable ON universal_audit_events;
CREATE TRIGGER trg_universal_audit_events_immutable
BEFORE UPDATE OR DELETE ON universal_audit_events
FOR EACH ROW
EXECUTE FUNCTION useme_reject_universal_audit_mutation();

COMMIT;
