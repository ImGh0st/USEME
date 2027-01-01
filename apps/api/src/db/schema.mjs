export const SQLITE_SCHEMA = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone TEXT UNIQUE,
  phone_verified_at TEXT,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED','DELETED')),
  active_role TEXT NOT NULL DEFAULT 'customer' CHECK (active_role IN ('customer','worker','business','admin')),
  preferred_language TEXT NOT NULL DEFAULT 'en',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_roles (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('customer','worker','business','admin')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, role)
);
CREATE TABLE IF NOT EXISTS regional_preferences (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  country_code TEXT NOT NULL DEFAULT 'IN' CHECK (length(country_code) = 2),
  locale TEXT NOT NULL DEFAULT 'en-IN' CHECK (length(locale) BETWEEN 2 AND 64),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (length(currency) = 3),
  time_zone TEXT NOT NULL DEFAULT 'Asia/Kolkata' CHECK (length(time_zone) BETWEEN 1 AND 80),
  language_profile_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  user_agent TEXT,
  ip_hash TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS native_refresh_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  family_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ROTATED','REVOKED')),
  created_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_native_refresh_family ON native_refresh_tokens(family_id, status);
CREATE INDEX IF NOT EXISTS idx_native_refresh_expiry ON native_refresh_tokens(expires_at);
CREATE TABLE IF NOT EXISTS worker_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  headline TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  experience_years INTEGER NOT NULL DEFAULT 0 CHECK (experience_years BETWEEN 0 AND 80),
  qualification_level TEXT NOT NULL DEFAULT 'BASIC' CHECK (qualification_level IN ('BASIC','EXPERIENCED','SKILL_ASSESSED','CERTIFIED')),
  verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK (verification_status IN ('UNVERIFIED','PENDING','IDENTITY_VERIFIED','VERIFIED')),
  service_radius_km INTEGER NOT NULL DEFAULT 15,
  base_price_paise INTEGER NOT NULL DEFAULT 0 CHECK (base_price_paise >= 0),
  availability TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (availability IN ('AVAILABLE','BUSY','OFFLINE')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS businesses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  legal_name TEXT,
  email TEXT,
  phone TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','VERIFIED','SUSPENDED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS business_memberships (
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  membership_role TEXT NOT NULL CHECK (membership_role IN ('OWNER','ADMIN','MANAGER','EMPLOYEE')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (business_id, user_id)
);
CREATE TABLE IF NOT EXISTS service_categories (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '✦',
  parent_id TEXT REFERENCES service_categories(id),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  launch_status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (launch_status IN ('AVAILABLE','VERIFICATION_REQUIRED','LICENSE_REQUIRED','PARTNER_REQUIRED','REGION_REVIEW_REQUIRED','CATEGORY','DISABLED')),
  eligibility_note TEXT NOT NULL DEFAULT '',
  search_keywords TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_categories_parent ON service_categories(parent_id, active, sort_order);
CREATE TABLE IF NOT EXISTS category_interest_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES service_categories(id) ON DELETE CASCADE,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CONTACTED','RESOLVED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, category_id)
);
CREATE INDEX IF NOT EXISTS idx_category_interest_status ON category_interest_requests(status, created_at DESC);
CREATE TABLE IF NOT EXISTS worker_services (
  worker_user_id TEXT NOT NULL REFERENCES worker_profiles(user_id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES service_categories(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (worker_user_id, category_id)
);
CREATE TABLE IF NOT EXISTS worker_locations (
  id TEXT PRIMARY KEY,
  worker_user_id TEXT NOT NULL REFERENCES worker_profiles(user_id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'Service area',
  area TEXT NOT NULL,
  latitude REAL,
  longitude REAL,
  is_primary INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  CHECK ((latitude IS NULL AND longitude IS NULL) OR (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180))
);
CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  customer_user_id TEXT NOT NULL REFERENCES users(id),
  worker_user_id TEXT REFERENCES users(id),
  business_id TEXT REFERENCES businesses(id),
  category_id TEXT NOT NULL REFERENCES service_categories(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  service_address TEXT NOT NULL,
  latitude REAL,
  longitude REAL,
  urgency TEXT NOT NULL DEFAULT 'NORMAL' CHECK (urgency IN ('LOW','NORMAL','HIGH','EMERGENCY')),
  status TEXT NOT NULL DEFAULT 'REQUESTED',
  selected_offer_id TEXT,
  agreed_amount_paise INTEGER CHECK (agreed_amount_paise IS NULL OR agreed_amount_paise >= 0),
  agreed_amount_minor INTEGER CHECK (agreed_amount_minor IS NULL OR agreed_amount_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  scheduled_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((latitude IS NULL AND longitude IS NULL) OR (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180))
);
CREATE INDEX IF NOT EXISTS idx_bookings_customer ON bookings(customer_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bookings_worker ON bookings(worker_user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status, created_at DESC);
CREATE TABLE IF NOT EXISTS booking_offers (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  worker_user_id TEXT NOT NULL REFERENCES users(id),
  message TEXT NOT NULL DEFAULT '',
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (length(currency) = 3),
  estimated_minutes INTEGER CHECK (estimated_minutes IS NULL OR estimated_minutes BETWEEN 1 AND 10080),
  estimated_min_minutes INTEGER CHECK (estimated_min_minutes IS NULL OR estimated_min_minutes BETWEEN 1 AND 10080),
  estimated_max_minutes INTEGER CHECK (estimated_max_minutes IS NULL OR estimated_max_minutes BETWEEN 1 AND 10080),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SELECTED','REJECTED','WITHDRAWN')),
  created_at TEXT NOT NULL,
  UNIQUE (booking_id, worker_user_id)
);
CREATE INDEX IF NOT EXISTS idx_offers_booking ON booking_offers(booking_id, created_at);
CREATE TRIGGER IF NOT EXISTS trg_booking_currency_immutable BEFORE UPDATE OF currency ON bookings
WHEN NEW.currency <> OLD.currency
BEGIN SELECT RAISE(ABORT, 'Booking currency is immutable'); END;
CREATE TRIGGER IF NOT EXISTS trg_booking_offer_currency_matches_booking BEFORE INSERT ON booking_offers
WHEN NOT EXISTS (SELECT 1 FROM bookings WHERE id = NEW.booking_id AND currency = NEW.currency)
BEGIN SELECT RAISE(ABORT, 'Booking offer currency must match parent booking currency'); END;
CREATE TRIGGER IF NOT EXISTS trg_booking_offer_currency_update_matches_booking BEFORE UPDATE OF booking_id, currency ON booking_offers
WHEN NOT EXISTS (SELECT 1 FROM bookings WHERE id = NEW.booking_id AND currency = NEW.currency)
BEGIN SELECT RAISE(ABORT, 'Booking offer currency must match parent booking currency'); END;
CREATE TABLE IF NOT EXISTS booking_offer_line_items (
  id TEXT PRIMARY KEY,
  offer_id TEXT NOT NULL REFERENCES booking_offers(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('INSPECTION','LABOUR','PARTS','TRAVEL','TAX','OTHER')),
  description TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_offer_line_items_offer ON booking_offer_line_items(offer_id, sort_order);
CREATE TRIGGER IF NOT EXISTS trg_offer_line_items_no_update BEFORE UPDATE ON booking_offer_line_items
BEGIN SELECT RAISE(ABORT, 'Quote line items are immutable'); END;
CREATE TRIGGER IF NOT EXISTS trg_offer_line_items_no_delete BEFORE DELETE ON booking_offer_line_items
BEGIN SELECT RAISE(ABORT, 'Quote line items are immutable'); END;
CREATE TABLE IF NOT EXISTS booking_events (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  actor_user_id TEXT REFERENCES users(id),
  event_type TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_booking_events_booking ON booking_events(booking_id, created_at);
CREATE TABLE IF NOT EXISTS booking_change_requests (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  worker_user_id TEXT NOT NULL REFERENCES users(id),
  description TEXT NOT NULL,
  additional_amount_paise INTEGER NOT NULL CHECK (additional_amount_paise >= 0),
  additional_amount_minor INTEGER NOT NULL CHECK (additional_amount_minor > 0),
  resume_status TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  responded_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  responded_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_change_requests_booking ON booking_change_requests(booking_id, created_at);
CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id),
  reviewer_user_id TEXT NOT NULL REFERENCES users(id),
  reviewee_user_id TEXT NOT NULL REFERENCES users(id),
  overall_rating INTEGER NOT NULL CHECK (overall_rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PUBLISHED' CHECK (status IN ('PENDING','PUBLISHED','HIDDEN')),
  created_at TEXT NOT NULL,
  UNIQUE (booking_id, reviewer_user_id)
);
CREATE INDEX IF NOT EXISTS idx_reviews_reviewee ON reviews(reviewee_user_id, status, created_at DESC);
CREATE TABLE IF NOT EXISTS booking_attachments (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  uploader_user_id TEXT NOT NULL REFERENCES users(id),
  original_filename TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  media_type TEXT NOT NULL CHECK (media_type IN ('image/jpeg','image/png','image/webp','video/mp4','video/quicktime')),
  media_kind TEXT NOT NULL CHECK (media_kind IN ('IMAGE','VIDEO')),
  file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 20971520),
  duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds BETWEEN 1 AND 45),
  sha256_hex TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  share_with_providers INTEGER NOT NULL DEFAULT 0 CHECK (share_with_providers IN (0,1)),
  scan_status TEXT NOT NULL DEFAULT 'BASIC_VALIDATED_UNSCANNED' CHECK (scan_status IN ('BASIC_VALIDATED_UNSCANNED','QUARANTINED','SCANNED_CLEAN','REJECTED')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_booking_attachments_booking ON booking_attachments(booking_id, created_at);
CREATE INDEX IF NOT EXISTS idx_booking_attachments_uploader ON booking_attachments(uploader_user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS booking_call_sessions (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  initiator_user_id TEXT NOT NULL REFERENCES users(id),
  recipient_user_id TEXT NOT NULL REFERENCES users(id),
  provider TEXT NOT NULL,
  provider_reference TEXT,
  status TEXT NOT NULL CHECK (status IN ('REQUESTED','INITIATED','RINGING','CONNECTED','COMPLETED','FAILED','CANCELLED','EXPIRED')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  connected_at TEXT,
  ended_at TEXT,
  CHECK (initiator_user_id <> recipient_user_id)
);
CREATE TABLE IF NOT EXISTS phone_verification_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  phone_e164 TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_reference TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING','VERIFIED','FAILED','EXPIRED')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_phone_challenges_user ON phone_verification_challenges(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_phone_challenges_expiry ON phone_verification_challenges(status, expires_at);
CREATE INDEX IF NOT EXISTS idx_booking_calls_booking ON booking_call_sessions(booking_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_booking_calls_expiry ON booking_call_sessions(status, expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_booking_calls_provider_reference ON booking_call_sessions(provider, provider_reference) WHERE provider_reference IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_booking_calls_one_live_pair ON booking_call_sessions(booking_id, min(initiator_user_id, recipient_user_id), max(initiator_user_id, recipient_user_id)) WHERE status IN ('REQUESTED','INITIATED','RINGING','CONNECTED');
CREATE TABLE IF NOT EXISTS booking_call_events (
  id TEXT PRIMARY KEY,
  call_session_id TEXT NOT NULL REFERENCES booking_call_sessions(id) ON DELETE CASCADE,
  actor_user_id TEXT REFERENCES users(id),
  event_type TEXT NOT NULL,
  provider_event_id TEXT UNIQUE,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_booking_call_events_session ON booking_call_events(call_session_id, created_at);
CREATE TRIGGER IF NOT EXISTS trg_booking_call_events_no_update BEFORE UPDATE ON booking_call_events
BEGIN SELECT RAISE(ABORT, 'Call events are append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_booking_call_events_no_delete BEFORE DELETE ON booking_call_events
BEGIN SELECT RAISE(ABORT, 'Call events are append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_booking_attachment_limits
BEFORE INSERT ON booking_attachments
BEGIN
  SELECT CASE WHEN (SELECT COUNT(*) FROM booking_attachments WHERE booking_id = NEW.booking_id) >= 6
    THEN RAISE(ABORT, 'BOOKING_ATTACHMENT_MAX_TOTAL') END;
  SELECT CASE WHEN NEW.media_kind = 'IMAGE' AND (SELECT COUNT(*) FROM booking_attachments WHERE booking_id = NEW.booking_id AND media_kind = 'IMAGE') >= 5
    THEN RAISE(ABORT, 'BOOKING_ATTACHMENT_MAX_IMAGES') END;
  SELECT CASE WHEN NEW.media_kind = 'VIDEO' AND (SELECT COUNT(*) FROM booking_attachments WHERE booking_id = NEW.booking_id AND media_kind = 'VIDEO') >= 1
    THEN RAISE(ABORT, 'BOOKING_ATTACHMENT_MAX_VIDEOS') END;
END;
CREATE TABLE IF NOT EXISTS worker_protection_interests (
  id TEXT PRIMARY KEY,
  worker_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_code TEXT NOT NULL CHECK (product_code IN ('WORK_ACCIDENT','HEALTH_INSURANCE','FAMILY_HEALTH')),
  status TEXT NOT NULL DEFAULT 'WAITLISTED_PARTNER_REQUIRED' CHECK (status IN ('WAITLISTED_PARTNER_REQUIRED','PENDING_PROVIDER','ENROLLED','DECLINED','CANCELLED')),
  consent_version TEXT NOT NULL,
  consent_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(worker_user_id, product_code)
);
CREATE INDEX IF NOT EXISTS idx_worker_protection_interests_worker ON worker_protection_interests(worker_user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS worker_incidents (
  id TEXT PRIMARY KEY,
  worker_user_id TEXT NOT NULL REFERENCES users(id),
  booking_id TEXT REFERENCES bookings(id),
  incident_type TEXT NOT NULL CHECK (incident_type IN ('WORK_INJURY','ROAD_ACCIDENT','MEDICAL_EMERGENCY','NEAR_MISS','HARASSMENT_OR_THREAT','OTHER')),
  occurred_at TEXT NOT NULL,
  description TEXT NOT NULL,
  location_text TEXT NOT NULL DEFAULT '',
  assistance_required INTEGER NOT NULL DEFAULT 0 CHECK (assistance_required IN (0,1)),
  status TEXT NOT NULL DEFAULT 'REPORTED_TO_USEME',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_worker_incidents_worker ON worker_incidents(worker_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_worker_incidents_status ON worker_incidents(status, created_at DESC);
CREATE TABLE IF NOT EXISTS worker_support_cases (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES worker_incidents(id) ON DELETE CASCADE,
  case_type TEXT NOT NULL CHECK (case_type IN ('INSURANCE_GUIDANCE','MEDICAL_EXPENSE_SUPPORT','DOCUMENT_CHECKLIST','APPEAL_GUIDANCE')),
  status TEXT NOT NULL DEFAULT 'PENDING_HUMAN_REVIEW',
  assigned_admin_user_id TEXT REFERENCES users(id),
  resolution_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(incident_id, case_type)
);
CREATE INDEX IF NOT EXISTS idx_worker_support_cases_status ON worker_support_cases(status, created_at DESC);

CREATE TABLE IF NOT EXISTS travel_partners (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  travel_mode TEXT NOT NULL CHECK (travel_mode IN ('TRAIN','BUS','FLIGHT')),
  integration_mode TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PARTNER_REQUIRED' CHECK (status IN ('PARTNER_REQUIRED','PENDING_REVIEW','ACTIVE','SUSPENDED')),
  status_note TEXT NOT NULL DEFAULT '',
  last_checked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS travel_agencies (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  agency_name TEXT NOT NULL,
  registration_type TEXT NOT NULL,
  license_reference TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (verification_status IN ('PENDING_REVIEW','VERIFIED','REJECTED','SUSPENDED')),
  verification_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS travel_requests (
  id TEXT PRIMARY KEY,
  requester_user_id TEXT NOT NULL REFERENCES users(id),
  travel_mode TEXT NOT NULL CHECK (travel_mode IN ('TRAIN','BUS','FLIGHT')),
  origin TEXT NOT NULL,
  destination TEXT NOT NULL,
  departure_date TEXT NOT NULL,
  return_date TEXT,
  adults INTEGER NOT NULL CHECK (adults BETWEEN 1 AND 9),
  children INTEGER NOT NULL DEFAULT 0 CHECK (children BETWEEN 0 AND 8),
  notes TEXT NOT NULL DEFAULT '',
  share_with_verified_agencies INTEGER NOT NULL DEFAULT 0 CHECK (share_with_verified_agencies IN (0,1)),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','QUOTES_AVAILABLE','BOOKING_IN_PROGRESS','BOOKING_REPORTED','BOOKED','CANCELLED','FAILED','REFUND_SUPPORT')),
  selected_offer_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_travel_requests_requester ON travel_requests(requester_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_travel_requests_agent_queue ON travel_requests(travel_mode, status, departure_date);
CREATE TABLE IF NOT EXISTS travel_offers (
  id TEXT PRIMARY KEY,
  travel_request_id TEXT NOT NULL REFERENCES travel_requests(id) ON DELETE CASCADE,
  agency_id TEXT NOT NULL REFERENCES travel_agencies(id),
  partner_code TEXT NOT NULL REFERENCES travel_partners(code),
  summary TEXT NOT NULL,
  fare_paise INTEGER NOT NULL CHECK (fare_paise > 0),
  taxes_paise INTEGER NOT NULL DEFAULT 0 CHECK (taxes_paise >= 0),
  service_fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (service_fee_paise >= 0),
  total_paise INTEGER NOT NULL CHECK (total_paise > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  availability_checked_at TEXT NOT NULL,
  valid_until TEXT NOT NULL,
  cancellation_summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OFFERED' CHECK (status IN ('OFFERED','SELECTED','NOT_SELECTED','AGENT_REPORTED','BOOKED','CANCELLED','EXPIRED')),
  booking_reference_masked TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_travel_offers_request ON travel_offers(travel_request_id, status, total_paise);

CREATE TABLE IF NOT EXISTS travel_support_cases (
  id TEXT PRIMARY KEY,
  travel_request_id TEXT NOT NULL REFERENCES travel_requests(id) ON DELETE CASCADE,
  requester_user_id TEXT NOT NULL REFERENCES users(id),
  case_type TEXT NOT NULL CHECK (case_type IN ('CHANGE','CANCELLATION','REFUND','TICKET_CORRECTION','OTHER')),
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_REVIEW','WAITING_FOR_PARTNER','RESOLVED','REJECTED')),
  resolution_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_travel_support_cases_request ON travel_support_cases(travel_request_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_travel_support_cases_status ON travel_support_cases(status, created_at DESC);
CREATE TABLE IF NOT EXISTS revenue_rules (
  id TEXT PRIMARY KEY,
  division TEXT NOT NULL UNIQUE CHECK (division IN ('SERVICE','TRAVEL','BUSINESS_SUBSCRIPTION','FEATURED_LISTING','POOL_PASSENGER','POOL_GOODS','MEMBERSHIP','PAY_PER_USE')),
  provider_commission_bps INTEGER NOT NULL DEFAULT 0 CHECK (provider_commission_bps BETWEEN 0 AND 3000),
  customer_fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (customer_fee_paise >= 0),
  collection_mode TEXT NOT NULL DEFAULT 'TRANSACTION_COMMISSION' CHECK (collection_mode IN ('TRANSACTION_COMMISSION','PARTNER_COMMISSION','SUBSCRIPTION','SPONSORED_LISTING','POOL_COMMISSION','PAY_PER_USE')),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  disclosure TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES users(id),
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
CREATE TRIGGER IF NOT EXISTS trg_audit_no_update BEFORE UPDATE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'Audit records are append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_audit_no_delete BEFORE DELETE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'Audit records are append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_booking_events_no_update BEFORE UPDATE ON booking_events
BEGIN SELECT RAISE(ABORT, 'Booking events are append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_booking_events_no_delete BEFORE DELETE ON booking_events
BEGIN SELECT RAISE(ABORT, 'Booking events are append-only'); END;

-- USEME Pool: all classes start behind market-specific legal/insurance gates.
CREATE TABLE IF NOT EXISTS pool_market_rules (
  region_code TEXT NOT NULL,
  pool_kind TEXT NOT NULL CHECK (pool_kind IN ('PASSENGER','GOODS')),
  vehicle_class TEXT NOT NULL,
  operating_mode TEXT NOT NULL DEFAULT 'DIRECT_AGGREGATOR' CHECK (operating_mode IN ('DIRECT_AGGREGATOR','INTEROPERABLE_NETWORK')),
  status TEXT NOT NULL DEFAULT 'PENDING_LEGAL_REVIEW' CHECK (status IN ('DISABLED','PENDING_LEGAL_REVIEW','PENDING_AUTHORIZATION','ACTIVE','SUSPENDED')),
  legal_review_reference TEXT NOT NULL DEFAULT '',
  transport_authority_reference TEXT NOT NULL DEFAULT '',
  aggregator_licence_reference TEXT NOT NULL DEFAULT '',
  insurance_review_reference TEXT NOT NULL DEFAULT '',
  review_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(region_code,pool_kind,vehicle_class)
);
CREATE TABLE IF NOT EXISTS pool_vehicles (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id),
  vehicle_class TEXT NOT NULL,
  usage_type TEXT NOT NULL CHECK (usage_type IN ('PRIVATE_NON_TRANSPORT','COMMERCIAL_TRANSPORT','AGRICULTURAL','CONSTRUCTION')),
  registration_encrypted TEXT NOT NULL,
  registration_fingerprint TEXT NOT NULL UNIQUE,
  registration_last4 TEXT NOT NULL,
  seat_capacity INTEGER CHECK (seat_capacity IS NULL OR seat_capacity BETWEEN 1 AND 80),
  payload_capacity_kg INTEGER CHECK (payload_capacity_kg IS NULL OR payload_capacity_kg BETWEEN 1 AND 100000),
  verification_status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (verification_status IN ('PENDING_REVIEW','VERIFIED','REJECTED','SUSPENDED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pool_vehicles_owner ON pool_vehicles(owner_user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS pool_vehicle_documents (
  id TEXT PRIMARY KEY,
  vehicle_id TEXT NOT NULL REFERENCES pool_vehicles(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL CHECK (document_type IN ('DRIVER_LICENCE','REGISTRATION','MOTOR_INSURANCE','PERMIT','FITNESS','PUC','STATE_POOL_AUTHORIZATION','GOODS_CARRIAGE_PERMIT','GOODS_IN_TRANSIT_INSURANCE')),
  status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (status IN ('PENDING_REVIEW','VERIFIED','REJECTED','EXPIRED')),
  provider_reference TEXT NOT NULL,
  review_note TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT REFERENCES users(id),
  expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(vehicle_id,document_type)
);
CREATE INDEX IF NOT EXISTS idx_pool_vehicle_docs_vehicle ON pool_vehicle_documents(vehicle_id,status);
CREATE TABLE IF NOT EXISTS pool_trips (
  id TEXT PRIMARY KEY,
  host_user_id TEXT NOT NULL REFERENCES users(id),
  vehicle_id TEXT NOT NULL REFERENCES pool_vehicles(id),
  region_code TEXT NOT NULL,
  pool_kind TEXT NOT NULL CHECK (pool_kind IN ('PASSENGER','GOODS')),
  vehicle_class TEXT NOT NULL,
  origin_area TEXT NOT NULL,
  destination_area TEXT NOT NULL,
  departure_at TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  contribution_mode TEXT NOT NULL CHECK (contribution_mode IN ('COST_SHARE','REGULATED_FARE','COMMERCIAL_QUOTE')),
  contribution_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (contribution_amount_paise >= 0),
  estimated_trip_cost_paise INTEGER CHECK (estimated_trip_cost_paise IS NULL OR estimated_trip_cost_paise >= 0),
  seats_offered INTEGER CHECK (seats_offered IS NULL OR seats_offered BETWEEN 1 AND 80),
  seats_remaining INTEGER CHECK (seats_remaining IS NULL OR seats_remaining BETWEEN 0 AND 80),
  cargo_capacity_kg INTEGER CHECK (cargo_capacity_kg IS NULL OR cargo_capacity_kg BETWEEN 1 AND 100000),
  cargo_remaining_kg INTEGER CHECK (cargo_remaining_kg IS NULL OR cargo_remaining_kg BETWEEN 0 AND 100000),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PUBLISHED','FULL','CANCELLED','COMPLETED')),
  publication_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pool_trips_match ON pool_trips(region_code,pool_kind,status,departure_at);
CREATE INDEX IF NOT EXISTS idx_pool_trips_host ON pool_trips(host_user_id,departure_at DESC);
CREATE TABLE IF NOT EXISTS pool_join_requests (
  id TEXT PRIMARY KEY,
  pool_trip_id TEXT NOT NULL REFERENCES pool_trips(id) ON DELETE CASCADE,
  requester_user_id TEXT NOT NULL REFERENCES users(id),
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 100000),
  message TEXT NOT NULL DEFAULT '',
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACCEPTED','REJECTED','CANCELLED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(pool_trip_id,requester_user_id)
);
CREATE INDEX IF NOT EXISTS idx_pool_join_trip ON pool_join_requests(pool_trip_id,status,created_at);
CREATE INDEX IF NOT EXISTS idx_pool_join_user ON pool_join_requests(requester_user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS pool_trip_events (
  id TEXT PRIMARY KEY,
  pool_trip_id TEXT NOT NULL REFERENCES pool_trips(id) ON DELETE CASCADE,
  actor_user_id TEXT REFERENCES users(id),
  event_type TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pool_trip_events_trip ON pool_trip_events(pool_trip_id,created_at);
CREATE TRIGGER IF NOT EXISTS trg_pool_trip_events_no_update BEFORE UPDATE ON pool_trip_events
BEGIN SELECT RAISE(ABORT, 'Pool trip events are append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_pool_trip_events_no_delete BEFORE DELETE ON pool_trip_events
BEGIN SELECT RAISE(ABORT, 'Pool trip events are append-only'); END;

-- Partner network and trust/verification workflow. No raw ID documents are stored here.
CREATE TABLE IF NOT EXISTS platform_partners (
  id TEXT PRIMARY KEY,
  applicant_user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  partner_type TEXT NOT NULL CHECK (partner_type IN ('TRAVEL_AGENT','INSURER','HEALTHCARE_PROVIDER','WORKSHOP','SUPPLIER','TRAINING_PROVIDER','RECRUITER','PROPERTY_AGENT','TELEPHONY_PROVIDER','OTHER')),
  display_name TEXT NOT NULL,
  registration_type TEXT NOT NULL DEFAULT '',
  region_code TEXT NOT NULL DEFAULT 'IN',
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (status IN ('PENDING_REVIEW','VERIFIED','ACTIVE','REJECTED','SUSPENDED')),
  authorization_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (authorization_confirmed IN (0,1)),
  review_note TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_platform_partners_status ON platform_partners(status,partner_type,region_code);
CREATE TABLE IF NOT EXISTS platform_partner_services (
  partner_id TEXT NOT NULL REFERENCES platform_partners(id) ON DELETE CASCADE,
  division_code TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(partner_id,division_code)
);
CREATE TABLE IF NOT EXISTS verification_cases (
  id TEXT PRIMARY KEY,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('USER','BUSINESS','PARTNER')),
  subject_id TEXT NOT NULL,
  verification_type TEXT NOT NULL CHECK (verification_type IN ('IDENTITY','SKILL','PROFESSIONAL_LICENSE','BUSINESS_REGISTRATION','BANK_ACCOUNT','VEHICLE_DOCUMENT')),
  status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (status IN ('PENDING_REVIEW','NEEDS_MORE_INFO','VERIFIED','REJECTED','EXPIRED')),
  evidence_reference TEXT,
  review_note TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_verification_subject ON verification_cases(subject_type,subject_id,verification_type,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_verification_queue ON verification_cases(status,created_at);

-- Human grievance and support case system. Free-text content is encrypted by the service layer.
CREATE TABLE IF NOT EXISTS support_cases (
  id TEXT PRIMARY KEY,
  requester_user_id TEXT NOT NULL REFERENCES users(id),
  booking_id TEXT REFERENCES bookings(id),
  division_code TEXT NOT NULL DEFAULT 'GENERAL',
  case_type TEXT NOT NULL,
  subject TEXT NOT NULL,
  description_encrypted TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW','NORMAL','HIGH','URGENT')),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_REVIEW','WAITING_FOR_USER','WAITING_FOR_PARTNER','RESOLVED','CLOSED')),
  assigned_admin_user_id TEXT REFERENCES users(id),
  resolution_summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_support_cases_requester ON support_cases(requester_user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_cases_queue ON support_cases(status,priority,created_at);
CREATE TABLE IF NOT EXISTS support_case_messages (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES support_cases(id) ON DELETE CASCADE,
  author_user_id TEXT NOT NULL REFERENCES users(id),
  body_encrypted TEXT NOT NULL,
  is_internal INTEGER NOT NULL DEFAULT 0 CHECK (is_internal IN (0,1)),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_support_messages_case ON support_case_messages(case_id,created_at);
CREATE TRIGGER IF NOT EXISTS trg_support_messages_no_update BEFORE UPDATE ON support_case_messages
BEGIN SELECT RAISE(ABORT, 'Support messages are append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_support_messages_no_delete BEFORE DELETE ON support_case_messages
BEGIN SELECT RAISE(ABORT, 'Support messages are append-only'); END;

-- Shared safety reporting for customers, workers, travellers and pooling participants.
CREATE TABLE IF NOT EXISTS safety_incidents (
  id TEXT PRIMARY KEY,
  reporter_user_id TEXT NOT NULL REFERENCES users(id),
  booking_id TEXT REFERENCES bookings(id),
  division_code TEXT NOT NULL DEFAULT 'GENERAL',
  incident_type TEXT NOT NULL CHECK (incident_type IN ('INJURY','ROAD_ACCIDENT','HARASSMENT','THREAT','THEFT','PROPERTY_DAMAGE','UNSAFE_WORK','MEDICAL_EMERGENCY','OTHER')),
  severity TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  occurred_at TEXT NOT NULL,
  details_encrypted TEXT NOT NULL,
  location_encrypted TEXT NOT NULL DEFAULT '',
  immediate_assistance_requested INTEGER NOT NULL DEFAULT 0 CHECK (immediate_assistance_requested IN (0,1)),
  status TEXT NOT NULL DEFAULT 'REPORTED' CHECK (status IN ('REPORTED','ACKNOWLEDGED','SAFETY_REVIEW','REFERRED_TO_EMERGENCY_SERVICES','FOLLOW_UP','CLOSED')),
  assigned_admin_user_id TEXT REFERENCES users(id),
  review_note_encrypted TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_safety_reporter ON safety_incidents(reporter_user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_safety_queue ON safety_incidents(status,severity,created_at);

-- Append-only consent history and privacy requests. Deletion requests require human retention review.
CREATE TABLE IF NOT EXISTS privacy_consent_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose_code TEXT NOT NULL,
  granted INTEGER NOT NULL CHECK (granted IN (0,1)),
  notice_version TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_privacy_consent_user ON privacy_consent_events(user_id,purpose_code,created_at DESC);
CREATE TRIGGER IF NOT EXISTS trg_privacy_consent_no_update BEFORE UPDATE ON privacy_consent_events
BEGIN SELECT RAISE(ABORT, 'Consent events are append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_privacy_consent_no_delete BEFORE DELETE ON privacy_consent_events
BEGIN SELECT RAISE(ABORT, 'Consent events are append-only'); END;
CREATE TABLE IF NOT EXISTS privacy_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  request_type TEXT NOT NULL CHECK (request_type IN ('DATA_EXPORT','ACCOUNT_DELETION')),
  reason_encrypted TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (status IN ('PENDING_REVIEW','IN_REVIEW','ON_HOLD_LEGAL_RETENTION','APPROVED_FOR_ERASURE','FULFILLED','REJECTED')),
  resolution_note TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_privacy_requests_user ON privacy_requests(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_privacy_requests_queue ON privacy_requests(status,created_at);

-- Post-service warranty and aftercare; warranty terms are explicit and provider-issued.
CREATE TABLE IF NOT EXISTS service_warranties (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(id),
  customer_user_id TEXT NOT NULL REFERENCES users(id),
  provider_user_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  terms TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','EXPIRED','VOIDED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_warranties_customer ON service_warranties(customer_user_id,expires_at);
CREATE INDEX IF NOT EXISTS idx_warranties_provider ON service_warranties(provider_user_id,expires_at);
CREATE TABLE IF NOT EXISTS warranty_claims (
  id TEXT PRIMARY KEY,
  warranty_id TEXT NOT NULL REFERENCES service_warranties(id),
  requester_user_id TEXT NOT NULL REFERENCES users(id),
  description_encrypted TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_REVIEW','WAITING_FOR_PROVIDER','ACCEPTED','REJECTED','RESOLVED')),
  provider_response_encrypted TEXT NOT NULL DEFAULT '',
  resolution_note TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_warranty_claims_warranty ON warranty_claims(warranty_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_warranty_claims_status ON warranty_claims(status,created_at);

-- Double-entry bookkeeping records. This is not a payment processor, escrow or proof of settlement.
CREATE TABLE IF NOT EXISTS ledger_journals (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  request_hash TEXT NOT NULL,
  authorization_note_encrypted TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL CHECK (source_type IN ('PAYMENT_CAPTURE','REFUND','PAYOUT','FEE','ADJUSTMENT')),
  external_reference TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  description TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ledger_journals_ref ON ledger_journals(external_reference,created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_journals_source_external ON ledger_journals(source_type,external_reference);
CREATE TABLE IF NOT EXISTS ledger_entries (
  id TEXT PRIMARY KEY,
  journal_id TEXT NOT NULL REFERENCES ledger_journals(id),
  account_code TEXT NOT NULL CHECK (account_code IN ('PAYMENT_CLEARING','PROVIDER_PAYABLE','PLATFORM_REVENUE','TAX_PAYABLE','REFUND_PAYABLE','PROCESSING_FEE','CUSTOMER_RECEIVABLE','BANK_SETTLEMENT')),
  user_id TEXT REFERENCES users(id),
  direction TEXT NOT NULL CHECK (direction IN ('DEBIT','CREDIT')),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_user ON ledger_entries(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_journal ON ledger_entries(journal_id);
CREATE TRIGGER IF NOT EXISTS trg_ledger_entries_no_update BEFORE UPDATE ON ledger_entries
BEGIN SELECT RAISE(ABORT, 'Ledger entries are immutable'); END;
CREATE TRIGGER IF NOT EXISTS trg_ledger_entries_no_delete BEFORE DELETE ON ledger_entries
BEGIN SELECT RAISE(ABORT, 'Ledger entries are immutable'); END;
CREATE TRIGGER IF NOT EXISTS trg_ledger_journals_no_update BEFORE UPDATE ON ledger_journals
BEGIN SELECT RAISE(ABORT, 'Ledger journals are immutable'); END;
CREATE TRIGGER IF NOT EXISTS trg_ledger_journals_no_delete BEFORE DELETE ON ledger_journals
BEGIN SELECT RAISE(ABORT, 'Ledger journals are immutable'); END;

-- Intellectual-property reports. Claimant and evidence data are encrypted by the service layer.
CREATE TABLE IF NOT EXISTS content_rights_reports (
  id TEXT PRIMARY KEY,
  reference_code TEXT NOT NULL UNIQUE,
  report_type TEXT NOT NULL CHECK (report_type IN ('COPYRIGHT','TRADEMARK','OTHER_IP')),
  claimant_name_encrypted TEXT NOT NULL,
  claimant_email_encrypted TEXT NOT NULL,
  claimant_phone_encrypted TEXT NOT NULL DEFAULT '',
  work_description_encrypted TEXT NOT NULL,
  reported_content_url_encrypted TEXT NOT NULL,
  original_work_url_encrypted TEXT NOT NULL DEFAULT '',
  rights_basis_encrypted TEXT NOT NULL,
  agent_relationship_encrypted TEXT NOT NULL DEFAULT '',
  reference_evidence_encrypted TEXT NOT NULL DEFAULT '',
  is_authorized_agent INTEGER NOT NULL DEFAULT 0 CHECK (is_authorized_agent IN (0,1)),
  authority_confirmed INTEGER NOT NULL CHECK (authority_confirmed IN (0,1)),
  good_faith_confirmed INTEGER NOT NULL CHECK (good_faith_confirmed IN (0,1)),
  accuracy_confirmed INTEGER NOT NULL CHECK (accuracy_confirmed IN (0,1)),
  status TEXT NOT NULL DEFAULT 'RECEIVED' CHECK (status IN ('RECEIVED','UNDER_REVIEW','INFO_REQUESTED','ACTION_TAKEN','NO_ACTION','WITHDRAWN','CLOSED')),
  action_taken TEXT NOT NULL DEFAULT 'NONE' CHECK (action_taken IN ('NONE','TEMPORARY_RESTRICTION','CONTENT_REMOVED','CONTENT_RESTORED','REQUEST_MORE_INFORMATION','REFERRED_FOR_LEGAL_REVIEW')),
  review_note_encrypted TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TEXT,
  source_ip_hash TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_content_rights_queue ON content_rights_reports(status,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_content_rights_ref ON content_rights_reports(reference_code);

`;
