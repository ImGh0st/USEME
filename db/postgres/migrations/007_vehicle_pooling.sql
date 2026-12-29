BEGIN;

-- Pooling remains non-operational until a market/vehicle-class rule contains
-- legal, transport-authority, licensing and insurance evidence.
CREATE TABLE IF NOT EXISTS pool_market_rules (
  region_code varchar(12) NOT NULL,
  pool_kind varchar(12) NOT NULL CHECK (pool_kind IN ('PASSENGER','GOODS')),
  vehicle_class varchar(32) NOT NULL,
  operating_mode varchar(32) NOT NULL DEFAULT 'DIRECT_AGGREGATOR' CHECK (operating_mode IN ('DIRECT_AGGREGATOR','INTEROPERABLE_NETWORK')),
  status varchar(32) NOT NULL DEFAULT 'PENDING_LEGAL_REVIEW' CHECK (status IN ('DISABLED','PENDING_LEGAL_REVIEW','PENDING_AUTHORIZATION','ACTIVE','SUSPENDED')),
  legal_review_reference varchar(160) NOT NULL DEFAULT '',
  transport_authority_reference varchar(160) NOT NULL DEFAULT '',
  aggregator_licence_reference varchar(160) NOT NULL DEFAULT '',
  insurance_review_reference varchar(160) NOT NULL DEFAULT '',
  review_note varchar(1000) NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(region_code,pool_kind,vehicle_class)
);

CREATE TABLE IF NOT EXISTS pool_vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES users(id),
  vehicle_class varchar(32) NOT NULL,
  usage_type varchar(32) NOT NULL CHECK (usage_type IN ('PRIVATE_NON_TRANSPORT','COMMERCIAL_TRANSPORT','AGRICULTURAL','CONSTRUCTION')),
  registration_encrypted text NOT NULL,
  registration_fingerprint char(64) NOT NULL UNIQUE,
  registration_last4 char(4) NOT NULL,
  seat_capacity smallint CHECK (seat_capacity IS NULL OR seat_capacity BETWEEN 1 AND 80),
  payload_capacity_kg integer CHECK (payload_capacity_kg IS NULL OR payload_capacity_kg BETWEEN 1 AND 100000),
  verification_status varchar(24) NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (verification_status IN ('PENDING_REVIEW','VERIFIED','REJECTED','SUSPENDED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pool_vehicles_owner ON pool_vehicles(owner_user_id,created_at DESC);

CREATE TABLE IF NOT EXISTS pool_vehicle_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL REFERENCES pool_vehicles(id) ON DELETE CASCADE,
  document_type varchar(40) NOT NULL CHECK (document_type IN ('DRIVER_LICENCE','REGISTRATION','MOTOR_INSURANCE','PERMIT','FITNESS','PUC','STATE_POOL_AUTHORIZATION','GOODS_CARRIAGE_PERMIT','GOODS_IN_TRANSIT_INSURANCE')),
  status varchar(24) NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (status IN ('PENDING_REVIEW','VERIFIED','REJECTED','EXPIRED')),
  provider_reference varchar(160) NOT NULL,
  review_note varchar(1000) NOT NULL DEFAULT '',
  reviewed_by uuid REFERENCES users(id),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(vehicle_id,document_type)
);
CREATE INDEX IF NOT EXISTS idx_pool_vehicle_docs_vehicle ON pool_vehicle_documents(vehicle_id,status);

CREATE TABLE IF NOT EXISTS pool_trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host_user_id uuid NOT NULL REFERENCES users(id),
  vehicle_id uuid NOT NULL REFERENCES pool_vehicles(id),
  region_code varchar(12) NOT NULL,
  pool_kind varchar(12) NOT NULL CHECK (pool_kind IN ('PASSENGER','GOODS')),
  vehicle_class varchar(32) NOT NULL,
  origin_area varchar(140) NOT NULL,
  destination_area varchar(140) NOT NULL,
  departure_at timestamptz NOT NULL,
  notes varchar(500) NOT NULL DEFAULT '',
  contribution_mode varchar(24) NOT NULL CHECK (contribution_mode IN ('COST_SHARE','REGULATED_FARE','COMMERCIAL_QUOTE')),
  contribution_amount_paise bigint NOT NULL DEFAULT 0 CHECK (contribution_amount_paise >= 0),
  estimated_trip_cost_paise bigint CHECK (estimated_trip_cost_paise IS NULL OR estimated_trip_cost_paise >= 0),
  seats_offered smallint CHECK (seats_offered IS NULL OR seats_offered BETWEEN 1 AND 80),
  seats_remaining smallint CHECK (seats_remaining IS NULL OR seats_remaining BETWEEN 0 AND 80),
  cargo_capacity_kg integer CHECK (cargo_capacity_kg IS NULL OR cargo_capacity_kg BETWEEN 1 AND 100000),
  cargo_remaining_kg integer CHECK (cargo_remaining_kg IS NULL OR cargo_remaining_kg BETWEEN 0 AND 100000),
  status varchar(16) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PUBLISHED','FULL','CANCELLED','COMPLETED')),
  publication_reason varchar(300) NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pool_trips_match ON pool_trips(region_code,pool_kind,status,departure_at);
CREATE INDEX IF NOT EXISTS idx_pool_trips_host ON pool_trips(host_user_id,departure_at DESC);

CREATE TABLE IF NOT EXISTS pool_join_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_trip_id uuid NOT NULL REFERENCES pool_trips(id) ON DELETE CASCADE,
  requester_user_id uuid NOT NULL REFERENCES users(id),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 100000),
  message varchar(500) NOT NULL DEFAULT '',
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
  status varchar(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACCEPTED','REJECTED','CANCELLED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(pool_trip_id,requester_user_id)
);
CREATE INDEX IF NOT EXISTS idx_pool_join_trip ON pool_join_requests(pool_trip_id,status,created_at);
CREATE INDEX IF NOT EXISTS idx_pool_join_user ON pool_join_requests(requester_user_id,created_at DESC);

CREATE TABLE IF NOT EXISTS pool_trip_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_trip_id uuid NOT NULL REFERENCES pool_trips(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES users(id),
  event_type varchar(40) NOT NULL,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pool_trip_events_trip ON pool_trip_events(pool_trip_id,created_at);

COMMIT;
