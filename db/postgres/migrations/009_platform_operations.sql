BEGIN;

-- USEME platform operations: trust, partner network, support, safety, privacy, warranties and accounting ledger.
-- Apply after migrations 001-008. No payment processing or document-vault integration is enabled by this migration.

CREATE TABLE platform_partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_user_id uuid NOT NULL UNIQUE REFERENCES users(id),
  partner_type varchar(40) NOT NULL CHECK (partner_type IN ('TRAVEL_AGENT','INSURER','HEALTHCARE_PROVIDER','WORKSHOP','SUPPLIER','TRAINING_PROVIDER','RECRUITER','PROPERTY_AGENT','TELEPHONY_PROVIDER','OTHER')),
  display_name varchar(140) NOT NULL,
  registration_type varchar(80) NOT NULL DEFAULT '',
  region_code varchar(12) NOT NULL DEFAULT 'IN',
  description varchar(800) NOT NULL DEFAULT '',
  status varchar(24) NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (status IN ('PENDING_REVIEW','VERIFIED','ACTIVE','REJECTED','SUSPENDED')),
  authorization_confirmed boolean NOT NULL DEFAULT false,
  review_note varchar(1000) NOT NULL DEFAULT '',
  reviewed_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_platform_partners_status ON platform_partners(status,partner_type,region_code);
CREATE TABLE platform_partner_services (
  partner_id uuid NOT NULL REFERENCES platform_partners(id) ON DELETE CASCADE,
  division_code varchar(40) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(partner_id,division_code)
);

CREATE TABLE verification_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_type varchar(20) NOT NULL CHECK (subject_type IN ('USER','BUSINESS','PARTNER')),
  subject_id uuid NOT NULL,
  verification_type varchar(40) NOT NULL CHECK (verification_type IN ('IDENTITY','SKILL','PROFESSIONAL_LICENSE','BUSINESS_REGISTRATION','BANK_ACCOUNT','VEHICLE_DOCUMENT')),
  status varchar(24) NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (status IN ('PENDING_REVIEW','NEEDS_MORE_INFO','VERIFIED','REJECTED','EXPIRED')),
  evidence_reference varchar(220),
  review_note varchar(1000) NOT NULL DEFAULT '',
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_verification_subject ON verification_cases(subject_type,subject_id,verification_type,created_at DESC);
CREATE INDEX idx_verification_queue ON verification_cases(status,created_at);

CREATE TABLE support_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_user_id uuid NOT NULL REFERENCES users(id),
  booking_id uuid REFERENCES bookings(id),
  division_code varchar(40) NOT NULL DEFAULT 'GENERAL',
  case_type varchar(50) NOT NULL,
  subject varchar(140) NOT NULL,
  description_encrypted text NOT NULL,
  priority varchar(12) NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW','NORMAL','HIGH','URGENT')),
  status varchar(24) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_REVIEW','WAITING_FOR_USER','WAITING_FOR_PARTNER','RESOLVED','CLOSED')),
  assigned_admin_user_id uuid REFERENCES users(id),
  resolution_summary varchar(1200) NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_support_cases_requester ON support_cases(requester_user_id,created_at DESC);
CREATE INDEX idx_support_cases_queue ON support_cases(status,priority,created_at);
CREATE TABLE support_case_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES support_cases(id) ON DELETE CASCADE,
  author_user_id uuid NOT NULL REFERENCES users(id),
  body_encrypted text NOT NULL,
  is_internal boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_support_messages_case ON support_case_messages(case_id,created_at);

CREATE TABLE safety_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_user_id uuid NOT NULL REFERENCES users(id),
  booking_id uuid REFERENCES bookings(id),
  division_code varchar(40) NOT NULL DEFAULT 'GENERAL',
  incident_type varchar(32) NOT NULL CHECK (incident_type IN ('INJURY','ROAD_ACCIDENT','HARASSMENT','THREAT','THEFT','PROPERTY_DAMAGE','UNSAFE_WORK','MEDICAL_EMERGENCY','OTHER')),
  severity varchar(12) NOT NULL DEFAULT 'MEDIUM' CHECK (severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  occurred_at timestamptz NOT NULL,
  details_encrypted text NOT NULL,
  location_encrypted text NOT NULL DEFAULT '',
  immediate_assistance_requested boolean NOT NULL DEFAULT false,
  status varchar(32) NOT NULL DEFAULT 'REPORTED' CHECK (status IN ('REPORTED','ACKNOWLEDGED','SAFETY_REVIEW','REFERRED_TO_EMERGENCY_SERVICES','FOLLOW_UP','CLOSED')),
  assigned_admin_user_id uuid REFERENCES users(id),
  review_note_encrypted text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_safety_reporter ON safety_incidents(reporter_user_id,created_at DESC);
CREATE INDEX idx_safety_queue ON safety_incidents(status,severity,created_at);

CREATE TABLE privacy_consent_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose_code varchar(40) NOT NULL,
  granted boolean NOT NULL,
  notice_version varchar(40) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_privacy_consent_user ON privacy_consent_events(user_id,purpose_code,created_at DESC);
CREATE TABLE privacy_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  request_type varchar(24) NOT NULL CHECK (request_type IN ('DATA_EXPORT','ACCOUNT_DELETION')),
  reason_encrypted text NOT NULL DEFAULT '',
  status varchar(32) NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (status IN ('PENDING_REVIEW','IN_REVIEW','ON_HOLD_LEGAL_RETENTION','APPROVED_FOR_ERASURE','FULFILLED','REJECTED')),
  resolution_note text NOT NULL DEFAULT '',
  reviewed_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_privacy_requests_user ON privacy_requests(user_id,created_at DESC);
CREATE INDEX idx_privacy_requests_queue ON privacy_requests(status,created_at);

CREATE TABLE service_warranties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES bookings(id),
  customer_user_id uuid NOT NULL REFERENCES users(id),
  provider_user_id uuid NOT NULL REFERENCES users(id),
  title varchar(140) NOT NULL,
  terms varchar(2000) NOT NULL,
  starts_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','EXPIRED','VOIDED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_warranties_customer ON service_warranties(customer_user_id,expires_at);
CREATE INDEX idx_warranties_provider ON service_warranties(provider_user_id,expires_at);
CREATE TABLE warranty_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  warranty_id uuid NOT NULL REFERENCES service_warranties(id),
  requester_user_id uuid NOT NULL REFERENCES users(id),
  description_encrypted text NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_REVIEW','WAITING_FOR_PROVIDER','ACCEPTED','REJECTED','RESOLVED')),
  provider_response_encrypted text NOT NULL DEFAULT '',
  resolution_note text NOT NULL DEFAULT '',
  reviewed_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_warranty_claims_warranty ON warranty_claims(warranty_id,created_at DESC);
CREATE INDEX idx_warranty_claims_status ON warranty_claims(status,created_at);

CREATE TABLE ledger_journals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key varchar(100) NOT NULL UNIQUE,
  request_hash char(64) NOT NULL,
  authorization_note_encrypted text NOT NULL DEFAULT '',
  source_type varchar(24) NOT NULL CHECK (source_type IN ('PAYMENT_CAPTURE','REFUND','PAYOUT','FEE','ADJUSTMENT')),
  external_reference varchar(160) NOT NULL,
  currency char(3) NOT NULL DEFAULT 'INR',
  description varchar(500) NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_ledger_journals_ref ON ledger_journals(external_reference,created_at DESC);
CREATE UNIQUE INDEX idx_ledger_journals_source_external ON ledger_journals(source_type,external_reference);
CREATE TABLE ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_id uuid NOT NULL REFERENCES ledger_journals(id),
  account_code varchar(32) NOT NULL CHECK (account_code IN ('PAYMENT_CLEARING','PROVIDER_PAYABLE','PLATFORM_REVENUE','TAX_PAYABLE','REFUND_PAYABLE','PROCESSING_FEE','CUSTOMER_RECEIVABLE','BANK_SETTLEMENT')),
  user_id uuid REFERENCES users(id),
  direction varchar(6) NOT NULL CHECK (direction IN ('DEBIT','CREDIT')),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  currency char(3) NOT NULL DEFAULT 'INR',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_ledger_entries_user ON ledger_entries(user_id,created_at DESC);
CREATE INDEX idx_ledger_entries_journal ON ledger_entries(journal_id);

-- Append-only controls for ledger, consent and support-message history.
CREATE OR REPLACE FUNCTION useme_reject_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END; $$;
CREATE TRIGGER trg_ledger_entries_immutable BEFORE UPDATE OR DELETE ON ledger_entries FOR EACH ROW EXECUTE FUNCTION useme_reject_mutation();
CREATE TRIGGER trg_ledger_journals_immutable BEFORE UPDATE OR DELETE ON ledger_journals FOR EACH ROW EXECUTE FUNCTION useme_reject_mutation();
CREATE TRIGGER trg_privacy_consents_immutable BEFORE UPDATE OR DELETE ON privacy_consent_events FOR EACH ROW EXECUTE FUNCTION useme_reject_mutation();
CREATE TRIGGER trg_support_messages_immutable BEFORE UPDATE OR DELETE ON support_case_messages FOR EACH ROW EXECUTE FUNCTION useme_reject_mutation();

COMMIT;
