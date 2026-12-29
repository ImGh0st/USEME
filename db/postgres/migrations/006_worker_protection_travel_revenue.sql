BEGIN;

-- Worker Protection: incident narrative and location are encrypted by the API
-- before storage. Key management/rotation belongs in the production secrets vault.
CREATE TABLE IF NOT EXISTS worker_protection_interests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  worker_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_code text NOT NULL CHECK (product_code IN ('WORK_ACCIDENT','HEALTH_INSURANCE','FAMILY_HEALTH')),
  status text NOT NULL DEFAULT 'WAITLISTED_PARTNER_REQUIRED',
  consent_version text NOT NULL,
  consent_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(worker_user_id, product_code)
);
CREATE TABLE IF NOT EXISTS worker_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  worker_user_id uuid NOT NULL REFERENCES users(id),
  booking_id uuid REFERENCES bookings(id),
  incident_type text NOT NULL,
  occurred_at timestamptz NOT NULL,
  description text NOT NULL,
  location_text text NOT NULL DEFAULT '',
  assistance_required boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'REPORTED_TO_USEME',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_worker_incidents_worker ON worker_incidents(worker_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_worker_incidents_status ON worker_incidents(status, created_at DESC);
CREATE TABLE IF NOT EXISTS worker_support_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id uuid NOT NULL REFERENCES worker_incidents(id) ON DELETE CASCADE,
  case_type text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING_HUMAN_REVIEW',
  assigned_admin_user_id uuid REFERENCES users(id),
  resolution_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(incident_id, case_type)
);
CREATE INDEX IF NOT EXISTS idx_worker_support_cases_status ON worker_support_cases(status, created_at DESC);

-- Provider registry starts disabled. An administrator may activate only after
-- recording authority/contract evidence; credentials are configured separately.
CREATE TABLE IF NOT EXISTS travel_partners (
  code text PRIMARY KEY,
  name text NOT NULL,
  travel_mode text NOT NULL CHECK (travel_mode IN ('TRAIN','BUS','FLIGHT')),
  integration_mode text NOT NULL,
  status text NOT NULL DEFAULT 'PARTNER_REQUIRED' CHECK (status IN ('PARTNER_REQUIRED','PENDING_REVIEW','ACTIVE','SUSPENDED')),
  status_note text NOT NULL DEFAULT '',
  last_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS travel_agencies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  agency_name text NOT NULL,
  registration_type text NOT NULL,
  license_reference text NOT NULL,
  verification_status text NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (verification_status IN ('PENDING_REVIEW','VERIFIED','REJECTED','SUSPENDED')),
  verification_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS travel_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_user_id uuid NOT NULL REFERENCES users(id),
  travel_mode text NOT NULL CHECK (travel_mode IN ('TRAIN','BUS','FLIGHT')),
  origin text NOT NULL,
  destination text NOT NULL,
  departure_date date NOT NULL,
  return_date date,
  adults smallint NOT NULL CHECK (adults BETWEEN 1 AND 9),
  children smallint NOT NULL DEFAULT 0 CHECK (children BETWEEN 0 AND 8),
  notes text NOT NULL DEFAULT '',
  share_with_verified_agencies boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'OPEN',
  selected_offer_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_travel_requests_requester ON travel_requests(requester_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_travel_requests_agent_queue ON travel_requests(travel_mode, status, departure_date) WHERE share_with_verified_agencies=true;
CREATE TABLE IF NOT EXISTS travel_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  travel_request_id uuid NOT NULL REFERENCES travel_requests(id) ON DELETE CASCADE,
  agency_id uuid NOT NULL REFERENCES travel_agencies(id),
  partner_code text NOT NULL REFERENCES travel_partners(code),
  summary text NOT NULL,
  fare_paise bigint NOT NULL CHECK (fare_paise > 0),
  taxes_paise bigint NOT NULL DEFAULT 0 CHECK (taxes_paise >= 0),
  service_fee_paise bigint NOT NULL DEFAULT 0 CHECK (service_fee_paise >= 0),
  total_paise bigint NOT NULL CHECK (total_paise > 0),
  currency char(3) NOT NULL DEFAULT 'INR',
  availability_checked_at timestamptz NOT NULL,
  valid_until timestamptz NOT NULL,
  cancellation_summary text NOT NULL,
  status text NOT NULL DEFAULT 'OFFERED',
  booking_reference_masked text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_travel_offers_request ON travel_offers(travel_request_id, status, total_paise);
CREATE TABLE IF NOT EXISTS travel_support_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  travel_request_id uuid NOT NULL REFERENCES travel_requests(id) ON DELETE CASCADE,
  requester_user_id uuid NOT NULL REFERENCES users(id),
  case_type text NOT NULL,
  description text NOT NULL,
  status text NOT NULL DEFAULT 'OPEN',
  resolution_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_travel_support_cases_request ON travel_support_cases(travel_request_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_travel_support_cases_status ON travel_support_cases(status, created_at DESC);

-- Monetization is disabled by default. This is a configuration ledger only;
-- no payment or commission is collected until payment settlement is implemented.
CREATE TABLE IF NOT EXISTS revenue_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  division text NOT NULL UNIQUE CHECK (division IN ('SERVICE','TRAVEL','BUSINESS_SUBSCRIPTION','FEATURED_LISTING')),
  provider_commission_bps integer NOT NULL DEFAULT 0 CHECK (provider_commission_bps BETWEEN 0 AND 3000),
  customer_fee_paise bigint NOT NULL DEFAULT 0 CHECK (customer_fee_paise >= 0),
  collection_mode text NOT NULL CHECK (collection_mode IN ('TRANSACTION_COMMISSION','PARTNER_COMMISSION','SUBSCRIPTION','SPONSORED_LISTING')),
  enabled boolean NOT NULL DEFAULT false,
  disclosure text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
