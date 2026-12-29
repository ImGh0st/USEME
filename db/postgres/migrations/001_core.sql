-- USEME PostgreSQL 16 + PostGIS production schema foundation.
-- Apply with a privileged migration role. Sensitive documents are stored in a private vault;
-- only encrypted references/verification outcomes belong in this database.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email citext NOT NULL UNIQUE,
  phone_e164 text UNIQUE,
  display_name varchar(80) NOT NULL,
  password_hash text NOT NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED','DELETED')),
  active_role text NOT NULL DEFAULT 'customer' CHECK (active_role IN ('customer','worker','business','admin')),
  preferred_language varchar(12) NOT NULL DEFAULT 'en',
  country_code char(2) NOT NULL DEFAULT 'IN',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS user_roles (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('customer','worker','business','admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role)
);
CREATE TABLE IF NOT EXISTS user_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE, expires_at timestamptz NOT NULL, revoked_at timestamptz,
  device_label text, ip_hash bytea, created_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_live ON user_sessions(user_id, expires_at) WHERE revoked_at IS NULL;
CREATE TABLE IF NOT EXISTS businesses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(140) NOT NULL, legal_name varchar(180),
  registration_country char(2) NOT NULL DEFAULT 'IN', registration_number_encrypted bytea,
  email citext, phone_e164 text, status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','VERIFIED','SUSPENDED')),
  verification_status text NOT NULL DEFAULT 'PENDING', created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS business_memberships (
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  membership_role text NOT NULL CHECK (membership_role IN ('OWNER','ADMIN','MANAGER','EMPLOYEE')),
  permissions jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id,user_id)
);
CREATE TABLE IF NOT EXISTS service_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug varchar(90) NOT NULL UNIQUE, name varchar(90) NOT NULL,
  description varchar(500) NOT NULL DEFAULT '', icon varchar(16) NOT NULL DEFAULT '✦', parent_id uuid REFERENCES service_categories(id),
  active boolean NOT NULL DEFAULT true, sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_service_categories_parent ON service_categories(parent_id, active, sort_order);
CREATE TABLE IF NOT EXISTS worker_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, headline varchar(120) NOT NULL DEFAULT '', bio text NOT NULL DEFAULT '',
  experience_years smallint NOT NULL DEFAULT 0 CHECK (experience_years BETWEEN 0 AND 80),
  qualification_level text NOT NULL DEFAULT 'BASIC' CHECK (qualification_level IN ('BASIC','EXPERIENCED','SKILL_ASSESSED','CERTIFIED')),
  verification_status text NOT NULL DEFAULT 'UNVERIFIED' CHECK (verification_status IN ('UNVERIFIED','PENDING','IDENTITY_VERIFIED','VERIFIED')),
  identity_status text NOT NULL DEFAULT 'UNVERIFIED', professional_status text NOT NULL DEFAULT 'UNVERIFIED',
  availability text NOT NULL DEFAULT 'AVAILABLE' CHECK (availability IN ('AVAILABLE','BUSY','OFFLINE')),
  service_radius_km smallint NOT NULL DEFAULT 15, base_price_minor bigint CHECK (base_price_minor IS NULL OR base_price_minor >= 0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS worker_skills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), worker_user_id uuid NOT NULL REFERENCES worker_profiles(user_id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES service_categories(id), skill_name varchar(120), proficiency text,
  UNIQUE(worker_user_id, category_id, skill_name)
);
CREATE INDEX IF NOT EXISTS idx_worker_skills_category ON worker_skills(category_id,worker_user_id);
CREATE TABLE IF NOT EXISTS qualifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), worker_user_id uuid NOT NULL REFERENCES worker_profiles(user_id) ON DELETE CASCADE,
  qualification_type text NOT NULL, title varchar(180) NOT NULL, issuer varchar(180), issued_country char(2),
  expiry_date date, verification_status text NOT NULL DEFAULT 'PENDING', private_vault_reference text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS verification_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id), provider text NOT NULL,
  verification_type text NOT NULL, provider_reference text, status text NOT NULL, consent_at timestamptz NOT NULL,
  verified_at timestamptz, expires_at timestamptz, result_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_verification_user ON verification_records(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS user_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label varchar(80) NOT NULL, address_text varchar(500) NOT NULL, place_id text,
  point geography(Point,4326), is_primary boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_locations_geo ON user_locations USING gist(point);
CREATE TABLE IF NOT EXISTS location_access_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), subject_user_id uuid NOT NULL REFERENCES users(id), viewer_user_id uuid NOT NULL REFERENCES users(id),
  booking_id uuid, purpose text NOT NULL, starts_at timestamptz NOT NULL, expires_at timestamptz NOT NULL,
  revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), CHECK (expires_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_location_grants_live ON location_access_grants(subject_user_id,viewer_user_id,expires_at) WHERE revoked_at IS NULL;
CREATE TABLE IF NOT EXISTS bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_user_id uuid NOT NULL REFERENCES users(id),
  worker_user_id uuid REFERENCES users(id), business_id uuid REFERENCES businesses(id), category_id uuid NOT NULL REFERENCES service_categories(id),
  title varchar(120) NOT NULL, description text NOT NULL DEFAULT '', service_address varchar(500) NOT NULL,
  service_point geography(Point,4326), urgency text NOT NULL DEFAULT 'NORMAL', status text NOT NULL DEFAULT 'REQUESTED',
  agreed_amount_minor bigint CHECK (agreed_amount_minor IS NULL OR agreed_amount_minor >= 0), currency char(3) NOT NULL DEFAULT 'INR',
  scheduled_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_bookings_customer_time ON bookings(customer_user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bookings_worker_state ON bookings(worker_user_id,status,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bookings_point ON bookings USING gist(service_point);
CREATE INDEX IF NOT EXISTS idx_bookings_open_category ON bookings(category_id,created_at DESC) WHERE status IN ('REQUESTED','MATCHING','OFFERS_RECEIVED');
CREATE TABLE IF NOT EXISTS booking_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  worker_user_id uuid NOT NULL REFERENCES users(id), message varchar(1000) NOT NULL DEFAULT '',
  amount_minor bigint NOT NULL CHECK (amount_minor >= 0), currency char(3) NOT NULL DEFAULT 'INR',
  estimated_minutes integer CHECK (estimated_minutes IS NULL OR estimated_minutes BETWEEN 1 AND 10080),
  status text NOT NULL DEFAULT 'PENDING', created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(booking_id,worker_user_id)
);
CREATE INDEX IF NOT EXISTS idx_booking_offers_booking ON booking_offers(booking_id,created_at);
CREATE TABLE IF NOT EXISTS booking_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid NOT NULL REFERENCES bookings(id), actor_user_id uuid REFERENCES users(id),
  event_type text NOT NULL, from_status text, to_status text, note varchar(500) NOT NULL DEFAULT '', metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_booking_events_time ON booking_events(booking_id,created_at);
CREATE TABLE IF NOT EXISTS booking_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  worker_user_id uuid NOT NULL REFERENCES users(id),
  description varchar(1000) NOT NULL,
  additional_amount_minor bigint NOT NULL CHECK (additional_amount_minor > 0),
  resume_status text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  responded_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_change_requests_booking ON booking_change_requests(booking_id,created_at);
CREATE INDEX IF NOT EXISTS idx_change_requests_pending ON booking_change_requests(booking_id,status) WHERE status='PENDING';
CREATE TABLE IF NOT EXISTS job_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid NOT NULL REFERENCES bookings(id), worker_user_id uuid NOT NULL REFERENCES users(id),
  assigned_by uuid REFERENCES users(id), assigned_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz, status text NOT NULL DEFAULT 'ACTIVE'
);
CREATE TABLE IF NOT EXISTS vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_user_id uuid NOT NULL REFERENCES users(id), business_id uuid REFERENCES businesses(id),
  vehicle_type text NOT NULL, make varchar(100), model varchar(100), variant varchar(100), registration_number_encrypted bytea,
  fuel_type text, year smallint, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS vehicle_service_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), vehicle_id uuid NOT NULL REFERENCES vehicles(id), booking_id uuid REFERENCES bookings(id),
  workshop_name varchar(160), odometer_km integer, work_summary text NOT NULL, parts_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  invoice_reference text, warranty_until date, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid NOT NULL REFERENCES bookings(id), payer_user_id uuid NOT NULL REFERENCES users(id),
  provider text NOT NULL, provider_payment_id text, amount_minor bigint NOT NULL CHECK(amount_minor >= 0), currency char(3) NOT NULL,
  status text NOT NULL, idempotency_key text NOT NULL UNIQUE, webhook_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), payment_id uuid NOT NULL REFERENCES payments(id), provider_refund_id text,
  amount_minor bigint NOT NULL CHECK(amount_minor >= 0), reason varchar(500), status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS commission_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid NOT NULL REFERENCES bookings(id), worker_user_id uuid REFERENCES users(id),
  business_id uuid REFERENCES businesses(id), gross_minor bigint NOT NULL, commission_minor bigint NOT NULL,
  currency char(3) NOT NULL, status text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid NOT NULL REFERENCES bookings(id), issuer_user_id uuid NOT NULL REFERENCES users(id),
  customer_user_id uuid NOT NULL REFERENCES users(id), invoice_number varchar(80) NOT NULL UNIQUE, subtotal_minor bigint NOT NULL,
  tax_minor bigint NOT NULL DEFAULT 0, total_minor bigint NOT NULL, currency char(3) NOT NULL,
  line_items jsonb NOT NULL DEFAULT '[]'::jsonb, issued_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid NOT NULL REFERENCES bookings(id), reviewer_user_id uuid NOT NULL REFERENCES users(id),
  reviewee_user_id uuid NOT NULL REFERENCES users(id), overall_rating smallint NOT NULL CHECK(overall_rating BETWEEN 1 AND 5),
  quality_rating smallint, punctuality_rating smallint, communication_rating smallint, value_rating smallint,
  comment varchar(2000) NOT NULL DEFAULT '', moderation_status text NOT NULL DEFAULT 'PUBLISHED', created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(booking_id,reviewer_user_id)
);
CREATE TABLE IF NOT EXISTS review_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), review_id uuid NOT NULL REFERENCES reviews(id), author_user_id uuid NOT NULL REFERENCES users(id),
  response varchar(1500) NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS badges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(80) NOT NULL UNIQUE, name varchar(120) NOT NULL,
  description varchar(400) NOT NULL, criteria_version varchar(40) NOT NULL, active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS user_badges (
  user_id uuid NOT NULL REFERENCES users(id), badge_id uuid NOT NULL REFERENCES badges(id), awarded_at timestamptz NOT NULL DEFAULT now(),
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb, PRIMARY KEY(user_id,badge_id)
);
CREATE TABLE IF NOT EXISTS conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid REFERENCES bookings(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, user_id uuid NOT NULL REFERENCES users(id),
  joined_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(conversation_id,user_id)
);
CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), conversation_id uuid NOT NULL REFERENCES conversations(id), sender_user_id uuid NOT NULL REFERENCES users(id),
  body text NOT NULL, attachment_refs jsonb NOT NULL DEFAULT '[]'::jsonb, sent_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id,sent_at);
CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id), channel text NOT NULL,
  template_key text NOT NULL, payload jsonb NOT NULL DEFAULT '{}'::jsonb, status text NOT NULL DEFAULT 'QUEUED',
  scheduled_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz
);
CREATE TABLE IF NOT EXISTS disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid NOT NULL REFERENCES bookings(id), opened_by uuid NOT NULL REFERENCES users(id),
  reason text NOT NULL, description text NOT NULL, status text NOT NULL DEFAULT 'OPEN', assigned_admin uuid REFERENCES users(id),
  resolution text, created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz
);
CREATE TABLE IF NOT EXISTS gps_tracking_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid NOT NULL REFERENCES bookings(id), worker_user_id uuid NOT NULL REFERENCES users(id),
  purpose text NOT NULL, started_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, ended_at timestamptz
);
CREATE TABLE IF NOT EXISTS gps_location_samples (
  id bigserial PRIMARY KEY, tracking_session_id uuid NOT NULL REFERENCES gps_tracking_sessions(id) ON DELETE CASCADE,
  point geography(Point,4326) NOT NULL, accuracy_m real, heading_deg real, speed_mps real, captured_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gps_samples_geo ON gps_location_samples USING gist(point);
CREATE INDEX IF NOT EXISTS idx_gps_samples_session_time ON gps_location_samples(tracking_session_id,captured_at DESC);
CREATE TABLE IF NOT EXISTS routes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid REFERENCES bookings(id), provider text NOT NULL,
  provider_route_ref text, polyline_encoded text, distance_m integer, duration_seconds integer, confidence text,
  computed_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz
);
CREATE TABLE IF NOT EXISTS deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid NOT NULL REFERENCES bookings(id), reference_code varchar(80),
  pickup_point geography(Point,4326), dropoff_point geography(Point,4326), status text NOT NULL,
  stop_sequence jsonb NOT NULL DEFAULT '[]'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS recurring_service_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_user_id uuid NOT NULL REFERENCES users(id), business_id uuid REFERENCES businesses(id),
  name varchar(140) NOT NULL, cadence text NOT NULL, service_definition jsonb NOT NULL, next_run_at timestamptz,
  status text NOT NULL DEFAULT 'ACTIVE', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES users(id), business_id uuid REFERENCES businesses(id),
  plan_code varchar(80) NOT NULL, provider text, provider_subscription_id text, status text NOT NULL,
  starts_at timestamptz, ends_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ai_recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES users(id), booking_id uuid REFERENCES bookings(id),
  recommendation_type text NOT NULL, candidates jsonb NOT NULL, explanation text NOT NULL, model_version text,
  input_snapshot_hash bytea, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ai_audit_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_user_id uuid REFERENCES users(id), use_case text NOT NULL,
  model_provider text, model_version text, prompt_version text, input_hash bytea, output_hash bytea,
  human_review_status text, decision_metadata jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS osint_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(160) NOT NULL, source_type text NOT NULL,
  source_url text NOT NULL, terms_reference text, refresh_seconds integer, enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS osint_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_id uuid NOT NULL REFERENCES osint_sources(id), external_id text,
  event_type text NOT NULL, headline varchar(300) NOT NULL, summary text NOT NULL, point geography(Point,4326),
  published_at timestamptz, collected_at timestamptz NOT NULL DEFAULT now(), confidence numeric(4,3) CHECK(confidence BETWEEN 0 AND 1),
  source_url text NOT NULL, verification_status text NOT NULL DEFAULT 'UNVERIFIED', content_hash bytea NOT NULL,
  UNIQUE(source_id,external_id)
);
CREATE INDEX IF NOT EXISTS idx_osint_point ON osint_reports USING gist(point);
CREATE INDEX IF NOT EXISTS idx_osint_published ON osint_reports(published_at DESC);
CREATE TABLE IF NOT EXISTS emergency_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid REFERENCES bookings(id), reported_by uuid NOT NULL REFERENCES users(id),
  incident_type text NOT NULL, description text NOT NULL, point geography(Point,4326), trusted_contact_notified_at timestamptz,
  status text NOT NULL DEFAULT 'OPEN', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS matrimony_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id), display_name varchar(100) NOT NULL, bio text NOT NULL DEFAULT '',
  occupation_category text, occupation_description varchar(200), visibility text NOT NULL DEFAULT 'PRIVATE', consent_at timestamptz NOT NULL,
  moderation_status text NOT NULL DEFAULT 'PENDING', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS job_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid REFERENCES businesses(id), posted_by uuid NOT NULL REFERENCES users(id),
  title varchar(180) NOT NULL, description text NOT NULL, employment_type text, location_text varchar(300),
  status text NOT NULL DEFAULT 'DRAFT', published_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS properties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), listed_by uuid NOT NULL REFERENCES users(id), property_type text NOT NULL,
  listing_type text NOT NULL, title varchar(180) NOT NULL, description text NOT NULL, price_minor bigint, currency char(3),
  location geography(Point,4326), address_text varchar(500), status text NOT NULL DEFAULT 'DRAFT', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS marketplace_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), division text NOT NULL, listing_id uuid NOT NULL,
  buyer_user_id uuid NOT NULL REFERENCES users(id), seller_user_id uuid NOT NULL REFERENCES users(id),
  status text NOT NULL, terms jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_user_id uuid REFERENCES users(id), action text NOT NULL,
  resource_type text NOT NULL, resource_id text, metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_hash bytea, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_recent ON admin_audit_logs(created_at DESC);

-- Append-only protection for high-value audit trails.
CREATE OR REPLACE FUNCTION useme_reject_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Audit records are append-only'; END; $$;
DROP TRIGGER IF EXISTS trg_admin_audit_immutable ON admin_audit_logs;
CREATE TRIGGER trg_admin_audit_immutable BEFORE UPDATE OR DELETE ON admin_audit_logs
FOR EACH ROW EXECUTE FUNCTION useme_reject_audit_mutation();
DROP TRIGGER IF EXISTS trg_booking_events_immutable ON booking_events;
CREATE TRIGGER trg_booking_events_immutable BEFORE UPDATE OR DELETE ON booking_events
FOR EACH ROW EXECUTE FUNCTION useme_reject_audit_mutation();

COMMIT;
